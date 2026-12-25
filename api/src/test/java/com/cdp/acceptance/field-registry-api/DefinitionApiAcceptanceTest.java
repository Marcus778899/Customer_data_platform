package com.cdp.acceptance.fieldregistryapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** fields.md §1、§2、§4：新增、查詢、修改、停用、再啟用與錯誤碼。FIELD_IN_USE 要有受眾，留給 audience-core-api。 */
class DefinitionApiAcceptanceTest extends FieldBase {

    private static final String NO_ID = "01JF0NOSUCHF1E1D0000000000";

    // ---------- 新增 ----------

    @Test
    void createdDefinitions_areActive_andCarryTheModel() throws Exception {
        String name = "evt_" + uniq();
        String display = "加入購物車" + uniq();
        JsonNode e = ok(key("POST", "/api/v1/event-definitions",
                obj("event_name", name, "display_name", display, "description", "說明")), 201);
        assertThat(e.path("event_name").asString()).isEqualTo(name);
        assertThat(e.path("display_name").asString()).isEqualTo(display);
        assertThat(e.path("description").asString()).isEqualTo("說明");
        assertThat(e.path("status").asString()).isEqualTo("ACTIVE");
        assertThat(e.path("needs_review").asBoolean()).isFalse();
        assertThat(e.path("property_count").asInt()).isZero();
        assertThat(e.path("recent_count").asInt()).isZero();
        assertThat(e.path("used_by_count").path("audiences").asInt()).isZero();
        assertThat(e.path("used_by_count").path("journeys").asInt()).isZero();
        assertThat(e.path("first_seen_at").isNull()).isTrue();
        assertThat(e.path("last_seen_at").isNull()).isTrue();
        assertThat(e.path("updated_by").isNull()).as("管理金鑰 = null").isTrue();
        assertThat(e.path("updated_at").asString()).isNotBlank();

        JsonNode f = createField(name, "amount", "金額", "NUMBER", "INTERNAL");
        assertThat(f.path("field_id").asString()).matches("[0-9A-HJKMNP-TV-Z]{26}");
        assertThat(f.path("status").asString()).isEqualTo("ACTIVE");
        assertThat(f.path("ref").asString()).isEqualTo("properties.amount");
        assertThat(f.path("event_name").asString()).isEqualTo(name);
        assertThat(f.path("needs_review").asBoolean()).isFalse();
        assertThat(f.path("first_seen_at").isNull()).isTrue();
        assertThat(findEvent(name).path("property_count").asInt()).isEqualTo(1);

        assertThat(column(items("/api/v1/event-definitions"), "event_name")).contains(name);
        assertThat(column(items("/api/v1/fields?scope=EVENT&event_name=" + name), "key")).containsExactly("amount");
    }

    @Test
    void operators_followTheDataTypeTable_inOrder() throws Exception {
        String[][] table = {
            {"STRING", "EQ,NEQ,CONTAINS,NOT_CONTAINS,STARTS_WITH,ENDS_WITH,IN,NOT_IN", "EQ,NEQ,CONTAINS,IN,NOT_IN"},
            {"NUMBER", "EQ,NEQ,GT,GTE,LT,LTE,BETWEEN", "EQ,NEQ,GT,GTE,LT,LTE"},
            {"BOOLEAN", "EQ", "EQ"},
            {"DATE", "BEFORE,AFTER,BETWEEN,WITHIN_LAST,MORE_THAN_AGO,WITHIN_NEXT,ANNIVERSARY_WITHIN_NEXT", ""},
            {"DATETIME", "BEFORE,AFTER,BETWEEN,WITHIN_LAST,MORE_THAN_AGO,WITHIN_NEXT", ""},
            {"ENUM", "EQ,NEQ,IN,NOT_IN", "EQ,NEQ,IN,NOT_IN"},
            {"ARRAY", "CONTAINS_ANY,CONTAINS_ALL,NOT_CONTAINS,IS_EMPTY", "CONTAINS"}
        };
        for (String[] row : table) {
            JsonNode f = createField(null, "op_" + uniq(), "運算子" + uniq(), row[0], "PUBLIC");
            assertThat(strings(f.path("operators"))).as(row[0]).containsExactlyElementsOf(withNulls(row[1]));
            assertThat(strings(f.path("journey_operators"))).as(row[0]).containsExactlyElementsOf(withNulls(row[2]));
        }
    }

    private static List<String> withNulls(String csv) {
        List<String> out = new ArrayList<>(csv.isEmpty() ? List.of() : List.of(csv.split(",")));
        out.add("IS_NULL");
        out.add("IS_NOT_NULL");
        return out;
    }

    @Test
    void invalidFieldRequests_are400() throws Exception {
        String d = "欄位" + uniq();
        List<Map<String, Object>> bad = new ArrayList<>();
        for (String k : List.of("Upper", "1abc", "has-dash", "a".repeat(101))) {
            bad.add(fieldBody(null, k, d, "STRING", "PUBLIC"));
        }
        bad.add(fieldBody(null, "k_" + uniq(), "", "STRING", "PUBLIC"));
        bad.add(fieldBody(null, "k_" + uniq(), "字".repeat(51), "STRING", "PUBLIC"));
        bad.add(fieldBody(null, "k_" + uniq(), d, "TEXT", "PUBLIC"));
        bad.add(fieldBody(null, "k_" + uniq(), d, "STRING", "SECRET"));
        for (String required : List.of("scope", "key", "display_name", "data_type", "sensitivity")) {
            Map<String, Object> m = fieldBody(null, "k_" + uniq(), d, "STRING", "PUBLIC");
            m.remove(required);
            bad.add(m);
        }
        Map<String, Object> noEvent = fieldBody(null, "k_" + uniq(), d, "STRING", "PUBLIC");
        noEvent.put("scope", "EVENT");
        bad.add(noEvent);
        List<List<String>> badValues = new ArrayList<>();
        badValues.add(List.of());
        badValues.add(List.of("a", "a"));
        badValues.add(List.of(""));
        badValues.add(List.of("v".repeat(201)));
        badValues.add(IntStream.range(0, 101).mapToObj(i -> "v" + i).toList());
        for (List<String> values : badValues) {
            Map<String, Object> m = fieldBody(null, "k_" + uniq(), d, "ENUM", "PUBLIC");
            m.put("allowed_values", values);
            bad.add(m);
        }
        Map<String, Object> noValues = fieldBody(null, "k_" + uniq(), d, "ENUM", "PUBLIC");
        noValues.remove("allowed_values");
        bad.add(noValues);
        Map<String, Object> extraValues = fieldBody(null, "k_" + uniq(), d, "STRING", "PUBLIC");
        extraValues.put("allowed_values", List.of("a"));
        bad.add(extraValues);
        Map<String, Object> longDescription = fieldBody(null, "k_" + uniq(), d, "STRING", "PUBLIC");
        longDescription.put("description", "字".repeat(201));
        bad.add(longDescription);

        for (Map<String, Object> body : bad) {
            Resp r = key("POST", "/api/v1/fields", body);
            assertThat(r.status()).as("%s -> %s", js(body), r.body()).isEqualTo(400);
            assertThat(r.code()).isEqualTo("VALIDATION_FAILED");
        }
    }

    @Test
    void boundaryValues_areAccepted() throws Exception {
        Map<String, Object> m = fieldBody(null, "a" + uniq() + "b".repeat(100 - 13), "字".repeat(50), "ENUM", "PUBLIC");
        assertThat((String) m.get("key")).hasSize(100);
        List<String> values = new ArrayList<>(IntStream.range(0, 99).mapToObj(i -> "v" + i).toList());
        values.add("v".repeat(200));
        m.put("allowed_values", values);
        m.put("description", "字".repeat(200));
        JsonNode f = ok(key("POST", "/api/v1/fields", m), 201);
        assertThat(strings(f.path("allowed_values"))).containsExactlyElementsOf(values);
    }

    @Test
    void invalidEventRequests_are400() throws Exception {
        for (Map<String, Object> body : List.of(
                obj("event_name", "Bad-Name", "display_name", "x"),
                obj("event_name", "a".repeat(101), "display_name", "x"),
                obj("event_name", "evt_" + uniq()),
                obj("display_name", "x" + uniq()),
                obj("event_name", "evt_" + uniq(), "display_name", "字".repeat(51)),
                obj("event_name", "evt_" + uniq(), "display_name", "d" + uniq(), "description", "字".repeat(201)))) {
            assertProblem(key("POST", "/api/v1/event-definitions", body), 400, "VALIDATION_FAILED");
        }
    }

    @Test
    void duplicatesAndMissingEvent_useTheirOwnCodes() throws Exception {
        String name = "evt_" + uniq();
        String eventDisplay = "事件" + uniq();
        createEvent(name, eventDisplay);
        assertProblem(key("POST", "/api/v1/event-definitions", obj("event_name", name, "display_name", "別名" + uniq())),
                409, "DEFINITION_EXISTS");
        assertProblem(key("POST", "/api/v1/event-definitions",
                        obj("event_name", "evt_" + uniq(), "display_name", "  " + eventDisplay + "  ")),
                409, "DISPLAY_NAME_TAKEN");

        createField(name, "amount", "金額", "NUMBER", "PUBLIC");
        assertProblem(key("POST", "/api/v1/fields", fieldBody(name, "amount", "別名", "NUMBER", "PUBLIC")),
                409, "DEFINITION_EXISTS");
        assertProblem(key("POST", "/api/v1/fields", fieldBody(name, "total", " 金額 ", "NUMBER", "PUBLIC")),
                409, "DISPLAY_NAME_TAKEN");
        // 唯一範圍是 scope＋event_name
        String other = "evt_" + uniq();
        createEvent(other, "事件" + uniq());
        createField(other, "amount", "金額", "NUMBER", "PUBLIC");

        assertProblem(key("POST", "/api/v1/fields",
                        fieldBody("nope_" + uniq(), "amount", "金額", "NUMBER", "PUBLIC")),
                404, "EVENT_DEFINITION_NOT_FOUND");

        // 任何狀態已有同鍵：待確認
        String pending = "p_" + uniq();
        putProfile(obj(pending, 1));
        awaitField(null, pending);
        assertProblem(key("POST", "/api/v1/fields", fieldBody(null, pending, "名" + uniq(), "NUMBER", "PUBLIC")),
                409, "DEFINITION_EXISTS");
        // 停用
        JsonNode f = createField(null, "d_" + uniq(), "名" + uniq(), "STRING", "PUBLIC");
        ok(patchField(f, obj("status", "DISABLED")), 200);
        assertProblem(key("POST", "/api/v1/fields",
                        fieldBody(null, f.path("key").asString(), "名" + uniq(), "STRING", "PUBLIC")),
                409, "DEFINITION_EXISTS");
    }

    @Test
    void unknownIds_are404() throws Exception {
        assertProblem(key("PATCH", "/api/v1/fields/" + NO_ID, obj("description", "x")), 404, "FIELD_NOT_FOUND");
        assertProblem(key("GET", "/api/v1/fields/" + NO_ID + "/values", null), 404, "FIELD_NOT_FOUND");
        assertProblem(patchEvent("nope_" + uniq(), obj("description", "x")), 404, "EVENT_DEFINITION_NOT_FOUND");
    }

    @Test
    void invalidFilters_are400() throws Exception {
        assertProblem(key("GET", "/api/v1/fields?status=NOPE", null), 400, "VALIDATION_FAILED");
        assertProblem(key("GET", "/api/v1/fields?scope=NOPE", null), 400, "VALIDATION_FAILED");
        assertProblem(key("GET", "/api/v1/event-definitions?status=NOPE", null), 400, "VALIDATION_FAILED");
    }

    @Test
    void lists_defaultToActive_andSortByDisplayNameOrKey() throws Exception {
        String name = "evt_" + uniq();
        createEvent(name, "事件" + uniq());
        createField(name, "zzz", "bbb", "STRING", "PUBLIC");
        createField(name, "yyy", "ddd", "STRING", "PUBLIC");
        ingest(name, obj("aaa", "1", "ccc", "1"));
        awaitField(name, "aaa");
        awaitField(name, "ccc");

        String base = "/api/v1/fields?scope=EVENT&event_name=" + name;
        assertThat(column(items(base), "key")).containsExactly("zzz", "yyy");
        assertThat(column(items(base + "&status=PENDING"), "key")).containsExactly("aaa", "ccc");
        assertThat(column(items(base + "&status=PENDING,ACTIVE"), "key")).containsExactly("aaa", "zzz", "ccc", "yyy");

        String p = "zz_sort_" + uniq();
        createEvent(p + "_1", p + "_B");
        createEvent(p + "_2", p + "_A");
        assertThat(column(items("/api/v1/event-definitions"), "event_name").stream().filter(n -> n.startsWith(p)))
                .containsExactly(p + "_2", p + "_1");
    }

    // ---------- 修改 ----------

    @Test
    void activatingPending_needsDisplayName_dataType_andSensitivity() throws Exception {
        String k = "member_" + uniq();
        putProfile(obj(k, "GOLD"));
        JsonNode f = awaitField(null, k);
        String display = "會員等級" + uniq();

        Map<String, Object> full = obj("status", "ACTIVE", "display_name", display, "data_type", "ENUM",
                "sensitivity", "PUBLIC", "allowed_values", List.of("GOLD", "SILVER"));
        for (String missing : List.of("display_name", "data_type", "sensitivity")) {
            Map<String, Object> m = obj("status", "ACTIVE", "display_name", display, "data_type", "STRING",
                    "sensitivity", "PUBLIC");
            m.remove(missing);
            assertProblem(patchField(f, m), 400, "VALIDATION_FAILED");
        }
        assertThat(findField(null, k).path("status").asString()).isEqualTo("PENDING");

        String admin = AuthHttp.loginNewUser(port, "ADMIN");
        JsonNode r = ok(as(admin, "PATCH", "/api/v1/fields/" + f.path("field_id").asString(), full), 200);
        assertThat(r.path("status").asString()).isEqualTo("ACTIVE");
        assertThat(r.path("display_name").asString()).isEqualTo(display);
        assertThat(r.path("data_type").asString()).isEqualTo("ENUM");
        assertThat(r.path("sensitivity").asString()).isEqualTo("PUBLIC");
        assertThat(strings(r.path("allowed_values"))).containsExactly("GOLD", "SILVER");
        assertThat(r.path("updated_by").path("display_name").asString()).isEqualTo("QA ADMIN");
        assertThat(r.path("updated_by").path("user_id").asString()).isNotBlank();

        // 不能改回 PENDING
        assertProblem(patchField(f, obj("status", "PENDING")), 400, "VALIDATION_FAILED");
    }

    @Test
    void pendingDisabledDirectly_stillNeedsConfirmationToActivate() throws Exception {
        String k = "unused_" + uniq();
        putProfile(obj(k, 1));
        JsonNode f = awaitField(null, k);

        JsonNode off = ok(patchField(f, obj("status", "DISABLED")), 200);
        assertThat(off.path("status").asString()).isEqualTo("DISABLED");
        assertThat(off.path("display_name").isNull()).isTrue();
        String display = "名" + uniq();
        assertProblem(patchField(f, obj("status", "ACTIVE", "display_name", display)), 400, "VALIDATION_FAILED");
        ok(patchField(f, obj("status", "ACTIVE", "display_name", display, "data_type", "NUMBER",
                "sensitivity", "INTERNAL")), 200);
    }

    @Test
    void disableAndReEnable_keepsSettings_andRechecksName() throws Exception {
        String display = "名" + uniq();
        JsonNode f = createField(null, "a_" + uniq(), display, "NUMBER", "PUBLIC");
        ok(patchField(f, obj("status", "DISABLED")), 200);
        assertThat(column(items("/api/v1/fields"), "key")).doesNotContain(f.path("key").asString());

        // 停用中的名稱可被別人使用；再啟用時撞名
        JsonNode g = createField(null, "b_" + uniq(), display, "NUMBER", "PUBLIC");
        assertProblem(patchField(f, obj("status", "ACTIVE")), 409, "DISPLAY_NAME_TAKEN");
        ok(patchField(g, obj("display_name", "名" + uniq())), 200);
        // 原本有名稱且不是 PENDING：不必重填型別與敏感等級
        JsonNode on = ok(patchField(f, obj("status", "ACTIVE")), 200);
        assertThat(on.path("status").asString()).isEqualTo("ACTIVE");
        assertThat(on.path("data_type").asString()).isEqualTo("NUMBER");
        assertThat(on.path("sensitivity").asString()).isEqualTo("PUBLIC");
        assertThat(on.path("display_name").asString()).isEqualTo(display);
    }

    @Test
    void patchingAnActiveField_changesTypeAndSensitivity_andValidates() throws Exception {
        String display = "名" + uniq();
        JsonNode f = createField(null, "c_" + uniq(), display, "STRING", "PUBLIC");
        JsonNode other = createField(null, "c2_" + uniq(), "名" + uniq(), "STRING", "PUBLIC");

        assertProblem(patchField(other, obj("display_name", " " + display + " ")), 409, "DISPLAY_NAME_TAKEN");
        assertProblem(patchField(f, obj("data_type", "ENUM")), 400, "VALIDATION_FAILED");
        assertProblem(patchField(f, obj("allowed_values", List.of("x"))), 400, "VALIDATION_FAILED");
        assertProblem(patchField(f, obj("display_name", "")), 400, "VALIDATION_FAILED");
        assertProblem(patchField(f, obj("display_name", "字".repeat(51))), 400, "VALIDATION_FAILED");
        assertProblem(patchField(f, obj("description", "字".repeat(201))), 400, "VALIDATION_FAILED");
        assertProblem(patchField(f, obj("data_type", "TEXT")), 400, "VALIDATION_FAILED");

        // 沒有受眾引用：型別可改
        JsonNode r = ok(patchField(f, obj("data_type", "NUMBER", "sensitivity", "RESTRICTED", "description", "d")), 200);
        assertThat(r.path("data_type").asString()).isEqualTo("NUMBER");
        assertThat(r.path("sensitivity").asString()).isEqualTo("RESTRICTED");
        assertThat(r.path("description").asString()).isEqualTo("d");
        assertThat(r.path("display_name").asString()).isEqualTo(display);
        assertThat(r.path("status").asString()).isEqualTo("ACTIVE");
    }

    @Test
    void eventLifecycle_doesNotTouchPropertyStatus() throws Exception {
        String name = "evt_" + uniq();
        ingest(name, obj("amount", 1, "sku", "a"));
        awaitEvent(name);
        JsonNode amount = awaitField(name, "amount");
        awaitField(name, "sku");

        assertProblem(patchEvent(name, obj("status", "ACTIVE")), 400, "VALIDATION_FAILED");
        String display = "事件" + uniq();
        assertThat(ok(patchEvent(name, obj("status", "ACTIVE", "display_name", display)), 200)
                        .path("status").asString())
                .isEqualTo("ACTIVE");
        ok(patchField(amount, obj("status", "ACTIVE", "display_name", "金額", "data_type", "NUMBER",
                "sensitivity", "PUBLIC")), 200);
        assertThat(findEvent(name).path("property_count").asInt()).isEqualTo(1);

        JsonNode off = ok(patchEvent(name, obj("status", "DISABLED")), 200);
        assertThat(off.path("status").asString()).isEqualTo("DISABLED");
        assertThat(findField(name, "amount").path("status").asString()).isEqualTo("ACTIVE");
        assertThat(findField(name, "sku").path("status").asString()).isEqualTo("PENDING");

        JsonNode on = ok(patchEvent(name, obj("status", "ACTIVE")), 200);
        assertThat(on.path("display_name").asString()).isEqualTo(display);
        assertThat(findField(name, "amount").path("status").asString()).isEqualTo("ACTIVE");
        assertThat(findField(name, "sku").path("status").asString()).isEqualTo("PENDING");

        String other = "evt_" + uniq();
        createEvent(other, "事件" + uniq());
        assertProblem(patchEvent(other, obj("display_name", display)), 409, "DISPLAY_NAME_TAKEN");
    }

    @Test
    void recentCount_coversThirtyDaysByOccurredAt() throws Exception {
        String name = "evt_" + uniq();
        createEvent(name, "事件" + uniq());
        ingest(name, obj("a", 1), minutesAgo(1));
        ingest(name, obj("a", 1), minutesAgo(60 * 24 * 29));
        ingest(name, obj("a", 1), minutesAgo(60 * 24 * 31));
        assertThat(findEvent(name).path("recent_count").asInt()).isEqualTo(2);
    }

    @Test
    void valuesShape_isAlwaysAnArray() throws Exception {
        JsonNode f = createField(null, "n_" + uniq(), "名" + uniq(), "STRING", "PUBLIC");
        assertThat(values(f)).isEqualTo(Collections.emptyList());
    }
}
