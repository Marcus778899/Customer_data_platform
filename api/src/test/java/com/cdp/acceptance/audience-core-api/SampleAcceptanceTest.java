package com.cdp.acceptance.audiencecoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp;

import tools.jackson.databind.JsonNode;

/** audience.md §2 樣本；fields.md §3 敏感等級；journey-engine.md §4.4 遮罩樣子。 */
class SampleAcceptanceTest extends AudienceBase {

    private static Map<String, JsonNode> columnsByPath(JsonNode sample) {
        Map<String, JsonNode> out = new HashMap<>();
        for (JsonNode c : sample.path("columns")) {
            assertThat(out.put(c.path("path").asString(), c)).as("duplicate path").isNull();
        }
        return out;
    }

    private static JsonNode cell(JsonNode sample, JsonNode row, String path) {
        JsonNode column = columnsByPath(sample).get(path);
        assertThat(column).as("column %s in %s", path, sample.path("columns")).isNotNull();
        JsonNode cell = row.path("values").path(column.path("key").asString());
        assertThat(cell.has("value") && cell.has("masked")).as("cell %s: %s", path, row).isTrue();
        return cell;
    }

    private static void assertColumn(JsonNode sample, String path, String kind, String label, String type) {
        JsonNode c = columnsByPath(sample).get(path);
        assertThat(c).as("column %s in %s", path, sample.path("columns")).isNotNull();
        assertThat(c.path("kind").asString()).isEqualTo(kind);
        assertThat(c.path("label").asString()).isEqualTo(label);
        assertThat(c.path("data_type").asString()).isEqualTo(type);
    }

    private static void assertCell(JsonNode cell, Object value, boolean masked) {
        assertThat(cell.path("masked").asBoolean()).as(cell.toString()).isEqualTo(masked);
        if (value == null) {
            assertThat(cell.path("value").isNull()).as(cell.toString()).isTrue();
        } else if (value instanceof Number n) {
            assertThat(cell.path("value").isNumber()).as(cell.toString()).isTrue();
            assertThat(cell.path("value").asDouble()).isEqualTo(n.doubleValue());
        } else if (value instanceof Boolean b) {
            assertThat(cell.path("value").asBoolean()).as(cell.toString()).isEqualTo(b);
        } else {
            assertThat(cell.path("value").asString()).as(cell.toString()).isEqualTo(value);
        }
    }

    @Test
    void columnsExplainWhyAndPiiIsMaskedRegardlessOfPlainKeys() throws Exception {
        String a = person("name", "王小明", "tier", "GOLD", "city", "台北", "phone_no", "0912345678",
                "nickname", "小明", "vip", true);
        addEmail(a, "alice@example.com");
        event(a, "order_completed", daysAgo(10), "amount", 100, "coupon", "C1", "card_fee", 3, "category", "A");
        event(a, "order_completed", daysAgo(5), "amount", 250, "coupon", "C2", "card_fee", 4, "category", "A");

        Object tree = and(
                attr("tier", "EQ", "GOLD"),                                   // 0
                attr("phone_no", "IS_NOT_NULL"),                              // 1
                aggregate("SUM", "amount", "GT", 1),                          // 2
                behavior("order_completed", "COUNT", "operator", "GT", "value", 0,
                        "event_filter", attr("properties.category", "EQ", "A")), // 3
                behavior("order_completed", "LAST_OCCURRED", "operator", "WITHIN_LAST", "value", "P30D"), // 4
                behavior("order_completed", "FIRST_OCCURRED", "operator", "WITHIN_LAST", "value", "P30D"), // 5
                aggregate("DISTINCT_COUNT", "coupon", "GT", 0),               // 6
                aggregate("SUM", "card_fee", "GT", 0),                        // 7
                behavior("order_completed", "ANY"),                           // 8
                behavior("complaint_filed", "NEVER"),                         // 9
                attr("tier", "IN", List.of("GOLD")),                          // 10 同欄位只列第一次
                or(attr("nickname", "EQ", "小明"), attr("vip", "EQ", true))); // 11

        JsonNode s = sample(def(tree));
        String p = "definition.tree.children";
        List<String> paths = new ArrayList<>();
        for (JsonNode c : s.path("columns")) paths.add(c.path("path").asString());
        assertThat(paths).containsExactly(p + "[0]", p + "[1]", p + "[2]", p + "[3]", p + "[4]", p + "[5]",
                p + "[6]", p + "[7]", p + "[11].children[0]", p + "[11].children[1]");

        assertColumn(s, p + "[0]", "ATTRIBUTE", "會員等級", "ENUM");
        assertColumn(s, p + "[1]", "ATTRIBUTE", "聯絡電話", "STRING");
        assertColumn(s, p + "[2]", "BEHAVIOR", "完成訂單", "NUMBER");
        assertColumn(s, p + "[3]", "BEHAVIOR", "完成訂單", "NUMBER");
        assertColumn(s, p + "[4]", "BEHAVIOR", "完成訂單", "DATETIME");
        assertColumn(s, p + "[11].children[1]", "ATTRIBUTE", "貴賓", "BOOLEAN");

        assertThat(Instant.parse(s.path("as_of").asString())).isEqualTo(NOW);
        assertThat(s.path("items").size()).isEqualTo(1);
        JsonNode row = s.path("items").get(0);
        assertThat(row.path("profile_id").asString()).isEqualTo(a);
        assertThat(row.path("profile_name").asString()).isEqualTo("王小明");
        assertThat(row.path("profile_identifier").path("type").asString()).isEqualTo("EMAIL");
        assertThat(row.path("profile_identifier").path("value").asString()).isEqualTo("a***@example.com");
        assertThat(row.path("profile_identifier").path("masked").asBoolean()).isTrue();
        assertThat(row.path("values").size()).isEqualTo(paths.size());

        assertCell(cell(s, row, p + "[0]"), "GOLD", false);
        assertCell(cell(s, row, p + "[1]"), "***", true);
        assertCell(cell(s, row, p + "[2]"), 350, false);
        assertCell(cell(s, row, p + "[3]"), 2, false);
        assertThat(Instant.parse(cell(s, row, p + "[4]").path("value").asString())).isEqualTo(daysAgo(5));
        assertThat(Instant.parse(cell(s, row, p + "[5]").path("value").asString())).isEqualTo(daysAgo(10));
        assertCell(cell(s, row, p + "[6]"), "***", true);
        assertCell(cell(s, row, p + "[7]"), "***", true);
        assertCell(cell(s, row, p + "[11].children[0]"), "小明", false);
        assertCell(cell(s, row, p + "[11].children[1]"), true, false);
        assertThat(s.toString()).doesNotContain("0912345678");
    }

    @Test
    void emailShapedPiiKeepsDomain_missingValuesAreNull_identifierMayBeAbsent() throws Exception {
        String email = person("phone_no", "bob@example.org", "city", "a");
        String none = person("city", "a");

        JsonNode s = sample(def(or(attr("phone_no", "IS_NOT_NULL"), attr("city", "EQ", "a"))));
        assertThat(sampleIds(s)).containsExactlyInAnyOrder(email, none);
        for (JsonNode row : s.path("items")) {
            assertThat(row.path("profile_name").isNull()).isTrue();
            assertThat(row.path("profile_identifier").isNull()).isTrue();
            JsonNode phone = cell(s, row, "definition.tree.children[0]");
            if (row.path("profile_id").asString().equals(email)) {
                assertCell(phone, "b***@example.org", true);
            } else {
                assertCell(phone, null, false);
            }
        }
    }

    @Test
    void restrictedColumnsAreNeverListed_evenForAdmin() throws Exception {
        String a = person("income", 1234567, "city", "a");
        event(a, "order_completed", daysAgo(1), "amount", 1, "risk_score", 7654321);
        String admin = AuthHttp.loginNewUser(port, "ADMIN");
        Map<String, Object> d = def(and(
                attr("income", "GT", 0),
                aggregate("SUM", "risk_score", "GT", 0),
                attr("city", "EQ", "a")));

        JsonNode s = ok(as(admin, "POST", "/api/v1/audiences/sample", obj("definition", d)), 200);
        assertThat(columnsByPath(s).keySet()).containsExactly("definition.tree.children[2]");
        assertThat(s.path("items").size()).isEqualTo(1);
        assertThat(s.path("items").get(0).path("values").size()).isEqualTo(1);
        assertThat(s.toString()).doesNotContain("1234567").doesNotContain("7654321");
    }

    @Test
    void singleLeafPath_andSegmentLeavesAreNotColumns() throws Exception {
        person("city", "a");
        JsonNode single = sample(def(attr("city", "EQ", "a")));
        assertThat(columnsByPath(single).keySet()).containsExactly("definition.tree");

        String base = createId(def(attr("city", "EQ", "a")));
        JsonNode viaSegment = sample(def(segment(base, true)));
        assertThat(viaSegment.path("columns").size()).isZero();
        assertThat(viaSegment.path("items").size()).isEqualTo(1);
        assertThat(viaSegment.path("items").get(0).path("values").size()).isZero();
    }

    @Test
    void raisingSensitivityMasksSavedAudiencesImmediately() throws Exception {
        JsonNode field = newField("STRING", "PUBLIC");
        String k = field.path("key").asString();
        person(k, "plain-value");
        String id = createId(def(attr(k, "IS_NOT_NULL")));
        JsonNode before = savedSample(id);
        assertCell(cell(before, before.path("items").get(0), "definition.tree"), "plain-value", false);

        ok(patchField(field, obj("sensitivity", "PII")), 200);
        JsonNode masked = savedSample(id);
        assertCell(cell(masked, masked.path("items").get(0), "definition.tree"), "***", true);

        ok(patchField(field, obj("sensitivity", "RESTRICTED")), 200);
        JsonNode hidden = savedSample(id);
        assertThat(hidden.path("columns").size()).isZero();
        assertThat(hidden.toString()).doesNotContain("plain-value");
    }

    @Test
    void atMostTwentyRandomDistinctRows() throws Exception {
        Set<String> all = new HashSet<>();
        for (int i = 0; i < 25; i++) all.add(person("city", "a"));
        person("city", "b");
        Map<String, Object> d = def(attr("city", "EQ", "a"));

        Set<String> seen = new HashSet<>();
        for (int i = 0; i < 10; i++) {
            Set<String> ids = sampleIds(sample(d));
            assertThat(ids).hasSize(20);
            assertThat(all).containsAll(ids);
            seen.addAll(ids);
        }
        assertThat(seen.size()).as("每次重新隨機挑").isGreaterThan(20);
        assertThat(estimate(d).path("count").asInt()).isEqualTo(25);
    }
}
