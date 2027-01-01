// 目錄是 audience-count-timeout-fix，package 沿用 exportcoreapi，重用 ExportBase。
package com.cdp.acceptance.exportcoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

/**
 * 匯出預覽改成只數人數後，每個數字仍要跟做出來的名單 counts 相同（判定第 6 題「預覽的 SQL」、contract review
 * 第 5 節第 5 點）。這些在改寫前就該通過，是改寫的防護網。
 */
class PreviewCountsAcceptanceTest extends ExportBase {

    private static final List<String> TYPES = List.of("EMAIL", "PHONE", "MEMBER_ID", "LINE_USER_ID", "DEVICE_ID");

    private static Map<String, Object> email() {
        return ident("EMAIL", "e" + uniq() + "@example.com");
    }

    private static Map<String, Object> phone() {
        return ident("PHONE", "+8869" + String.format("%08d", ThreadLocalRandom.current().nextInt(100_000_000)));
    }

    private static Map<String, Object> memberId() {
        return ident("MEMBER_ID", "m" + uniq());
    }

    private static Map<String, Object> line() {
        return ident("LINE_USER_ID", "U" + UUID.randomUUID().toString().replace("-", ""));
    }

    private static Map<String, Object> device() {
        return ident("DEVICE_ID", "d" + uniq());
    }

    /** 預覽與做出來的名單逐欄相同，回傳預覽的 counts。 */
    private JsonNode assertPreviewEqualsExport(String segment, List<String> identifiers) throws Exception {
        JsonNode counts = preview(segment, identifiers).path("counts");
        JsonNode made = ready(create(segment, identifiers, List.of())).path("counts");
        assertThat(counts).as("identifiers %s", identifiers).isEqualTo(made);
        return counts;
    }

    private static void assertCounts(
            JsonNode c, int members, int suppressed, int noIdentifier, int exported, int unknown) {
        assertThat(c.path("members").asInt()).as("members %s", c).isEqualTo(members);
        assertThat(c.path("suppressed").asInt()).as("suppressed %s", c).isEqualTo(suppressed);
        assertThat(c.path("no_identifier").asInt()).as("no_identifier %s", c).isEqualTo(noIdentifier);
        assertThat(c.path("exported").asInt()).as("exported %s", c).isEqualTo(exported);
        assertThat(c.path("consent_unknown").asInt()).as("consent_unknown %s", c).isEqualTo(unknown);
    }

    private static void assertIdentifiers(JsonNode counts, int[] people, int[] multiple) {
        JsonNode ids = counts.path("identifiers");
        assertThat(ids.size()).as("五種各一筆 %s", counts).isEqualTo(5);
        for (int i = 0; i < 5; i++) {
            assertThat(ids.get(i).path("type").asString()).isEqualTo(TYPES.get(i));
            assertThat(ids.get(i).path("people").asInt()).as("people %s", TYPES.get(i)).isEqualTo(people[i]);
            assertThat(ids.get(i).path("multiple").asInt()).as("multiple %s", TYPES.get(i)).isEqualTo(multiple[i]);
        }
    }

    private record OptOut(String fieldKey, String ruleId) {}

    private OptOut optOutRule(String fieldKey, String fieldId) throws Exception {
        ok(key("POST", "/api/v1/suppression-rules", obj("field_id", fieldId, "values", List.of("yes"))), 201);
        String ruleId = jdbc.queryForObject(
                "select rule_id from suppression_rule where field_key = ? and status = 'ACTIVE'",
                String.class, fieldKey);
        return new OptOut(fieldKey, ruleId);
    }

    private record Mixed(String segment, OptOut rule, String markedProfile) {}

    /** 7 位成員：4 位活著（其中 1 位沒有任何聯絡方式），3 位分別因退訂欄位、封鎖本人、封鎖某個 email 被扣。 */
    private Mixed mixed() throws Exception {
        String g = "g" + uniq();
        String field = "optout_" + uniq();
        String fieldId = ensureField(field, "退訂" + uniq(), "STRING", "PUBLIC");
        person(g, obj(field, "no"), email(), email(), phone(), memberId(), line(), device());
        person(g, obj(), email(), memberId(), memberId());
        String blank = person(g, obj(), memberId());
        person(g, obj());
        person(g, obj(field, "yes"), email());
        String marked = person(g, obj(), email());
        Map<String, Object> blocked = email();
        person(g, obj(), blocked);
        jdbc.update("update profile set attributes = attributes || jsonb_build_object(?::text, '  ')"
                + " where profile_id = ?", field, blank);
        OptOut rule = optOutRule(field, fieldId);
        ok(key("POST", "/api/v1/suppressions", obj("profile_id", marked, "note", null)), 201);
        ok(key("POST", "/api/v1/suppression-imports",
                obj("type", "EMAIL", "values", List.of(blocked.get("value")))), 201);
        return new Mixed(audienceOf(g), rule, marked);
    }

    private static final int[] PEOPLE = {2, 1, 3, 1, 1};
    private static final int[] MULTIPLE = {1, 0, 1, 0, 0};

    @Test
    void multipleMissingSuppressedAndOptOut_oneKind_fiveKinds_andNone() throws Exception {
        Mixed m = mixed();

        JsonNode one = assertPreviewEqualsExport(m.segment(), List.of("EMAIL"));
        assertCounts(one, 7, 3, 2, 2, 1);
        assertIdentifiers(one, PEOPLE, MULTIPLE);

        JsonNode five = assertPreviewEqualsExport(m.segment(), TYPES);
        assertCounts(five, 7, 3, 1, 3, 2);
        assertIdentifiers(five, PEOPLE, MULTIPLE);

        // 建立匯出至少要勾一種，沒有名單可比：預覽匯出 0 人，五種人數照給
        JsonNode none = preview(m.segment(), List.of()).path("counts");
        assertCounts(none, 7, 3, 4, 0, 0);
        assertIdentifiers(none, PEOPLE, MULTIPLE);
    }

    @Test
    void liftedSuppression_countsAgain() throws Exception {
        Mixed m = mixed();
        JsonNode seen = ok(key("GET", "/api/v1/profiles/" + m.markedProfile() + "/suppression", null), 200);
        String id = seen.path("active").get(0).path("suppression_id").asString();
        ok(key("POST", "/api/v1/suppressions/" + id + "/lift", obj(
                "active_count", seen.path("active_count").asInt(),
                "as_of", seen.path("as_of").asString(),
                "reason", "客戶要求恢復")), 200);

        assertCounts(assertPreviewEqualsExport(m.segment(), List.of("EMAIL")), 7, 2, 2, 3, 2);
    }

    @Test
    void removedOptOutField_noLongerCountsAsKnown() throws Exception {
        Mixed m = mixed();
        ok(key("POST", "/api/v1/suppression-rules/" + m.rule().ruleId() + "/remove", null), 200);

        JsonNode counts = assertPreviewEqualsExport(m.segment(), TYPES);

        // 沒有任何使用中的退訂欄位：匯出的每個人都是狀態未知
        assertThat(counts.path("consent_unknown").asInt()).isEqualTo(counts.path("exported").asInt());
        assertThat(counts.path("exported").asInt()).isPositive();
    }

    @Test
    void nobodyMatches_allFiveKindsAreZero() throws Exception {
        String segment = audienceOf("g" + uniq());
        for (List<String> types : List.of(List.of("EMAIL"), TYPES)) {
            JsonNode counts = assertPreviewEqualsExport(segment, types);
            assertCounts(counts, 0, 0, 0, 0, 0);
            assertIdentifiers(counts, new int[5], new int[5]);
        }
    }

    @Test
    void everyoneSuppressed_byPersonAndByIdentifier() throws Exception {
        String g = "g" + uniq();
        String marked = person(g, obj(), email(), phone());
        Map<String, Object> blocked = memberId();
        person(g, obj(), blocked, email());
        ok(key("POST", "/api/v1/suppressions", obj("profile_id", marked, "note", null)), 201);
        ok(key("POST", "/api/v1/suppression-imports",
                obj("type", "MEMBER_ID", "values", List.of(blocked.get("value")))), 201);

        JsonNode counts = assertPreviewEqualsExport(audienceOf(g), TYPES);

        assertCounts(counts, 2, 2, 0, 0, 0);
        assertIdentifiers(counts, new int[5], new int[5]);
    }

    @Test
    void checkedKindNobodyHas_andExclusionList() throws Exception {
        String g = "g" + uniq();
        String out = "x" + uniq();
        String field = "flag_" + uniq();
        ensureField(field, "旗標" + uniq(), "STRING", "PUBLIC");
        person(g, obj(), email());
        person(g, obj());
        person(g, obj(field, out), email());
        String excluded = audience("排除" + uniq(), obj(
                "tree", obj("type", "attribute", "field", field, "operator", "EQ", "value", out),
                "exclusions", List.of()));
        List<Object> exclusions = new ArrayList<>();
        exclusions.add(obj("type", "segment", "segment_id", excluded));
        String segment = audience("受眾" + uniq(), obj("tree", groupIs(g).get("tree"), "exclusions", exclusions));

        JsonNode counts = assertPreviewEqualsExport(segment, List.of("DEVICE_ID"));

        assertThat(counts.path("members").asInt()).isEqualTo(2);
        assertThat(counts.path("no_identifier").asInt()).isEqualTo(2);
        assertThat(counts.path("exported").asInt()).isZero();
        assertIdentifiers(counts, new int[] {1, 0, 0, 0, 0}, new int[5]);
    }
}
