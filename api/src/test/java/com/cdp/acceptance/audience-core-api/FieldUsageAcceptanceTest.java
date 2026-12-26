package com.cdp.acceptance.audiencecoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** fields.md §1 used_by_count.audiences、§4 FIELD_IN_USE。 */
class FieldUsageAcceptanceTest extends AudienceBase {

    private int fieldUse(String key) throws Exception {
        return findField(key).path("used_by_count").path("audiences").asInt();
    }

    private int eventUse(String eventName) throws Exception {
        for (JsonNode n : ok(key("GET", "/api/v1/event-definitions", null), 200).path("items")) {
            if (eventName.equals(n.path("event_name").asString())) {
                return n.path("used_by_count").path("audiences").asInt();
            }
        }
        throw new AssertionError("no event " + eventName);
    }

    private JsonNode eventWithProperty(String event, String property, String type) throws Exception {
        ok(key("POST", "/api/v1/event-definitions", obj("event_name", event, "display_name", "事件" + uniq())), 201);
        return createField(event, property, "屬性" + uniq(), type, "PUBLIC", null);
    }

    @Test
    void countsEveryKindOfReference_oncePerAudience() throws Exception {
        String attribute = newField("STRING", "PUBLIC").path("key").asString();
        String anchor = newField("DATE", "PUBLIC").path("key").asString();
        String event = "use_" + uniq();
        String amount = "amt_" + uniq();
        String category = "cat_" + uniq();
        eventWithProperty(event, amount, "NUMBER");
        createField(event, category, "類別" + uniq(), "STRING", "PUBLIC", null);

        String id = createId(def(and(
                attr(attribute, "EQ", "a"),
                attr(attribute, "NEQ", "b"),
                behavior(event, "AGGREGATE",
                        "aggregation", obj("function", "SUM", "field", "properties." + amount),
                        "operator", "GT", "value", 1,
                        "event_filter", attr("properties." + category, "EQ", "x"),
                        "time_window", obj("kind", "PROFILE_RELATIVE", "anchor_field", anchor,
                                "offset", "P1D", "direction", "AFTER")),
                behavior(event, "ANY"))));

        assertThat(fieldUse(attribute, null)).isEqualTo(1);
        assertThat(fieldUse(anchor, null)).isEqualTo(1);
        assertThat(fieldUse(amount, event)).isEqualTo(1);
        assertThat(fieldUse(category, event)).isEqualTo(1);
        assertThat(eventUse(event)).isEqualTo(1);

        createId(def(attr(attribute, "IS_NULL")));
        assertThat(fieldUse(attribute, null)).isEqualTo(2);
        // 引用受眾的受眾不算直接用到欄位
        createId(def(segment(id, true)));
        assertThat(fieldUse(anchor, null)).isEqualTo(1);

        redefine(id, def(attr(attribute, "EQ", "a")));
        assertThat(fieldUse(anchor, null)).isZero();
        assertThat(fieldUse(amount, event)).isZero();
        assertThat(eventUse(event)).isZero();
    }

    private int fieldUse(String fieldKey, String event) throws Exception {
        String query = event == null ? "" : "?scope=EVENT&event_name=" + event;
        for (JsonNode n : ok(key("GET", "/api/v1/fields" + query, null), 200).path("items")) {
            if (fieldKey.equals(n.path("key").asString())) {
                return n.path("used_by_count").path("audiences").asInt();
            }
        }
        throw new AssertionError("no field " + fieldKey);
    }

    @Test
    void cannotChangeTypeWhileInUse() throws Exception {
        JsonNode field = newField("STRING", "PUBLIC");
        String k = field.path("key").asString();
        String first = create("甲-" + uniq(), def(attr(k, "EQ", "a"))).path("segment_id").asString();
        String firstName = get(first).path("name").asString();
        String second = create("乙-" + uniq(), def(attr("city", "IS_NULL"))).path("segment_id").asString();
        redefine(second, def(attr(k, "IS_NULL")));
        String secondName = get(second).path("name").asString();

        Resp r = patchField(field, obj("data_type", "NUMBER"));
        assertProblem(r, 409, "FIELD_IN_USE");
        assertThat(r.json().path("detail").asString()).contains(firstName, secondName);
        assertThat(findField(k).path("data_type").asString()).isEqualTo("STRING");
        assertThat(fieldUse(k)).isEqualTo(2);

        // 其他修改不受限
        ok(patchField(field, obj("sensitivity", "INTERNAL", "data_type", "STRING")), 200);
        ok(patchField(field, obj("status", "DISABLED")), 200);
        assertThat(fieldUse(k)).isEqualTo(2);
        assertProblem(patchField(field, obj("data_type", "NUMBER")), 409, "FIELD_IN_USE");

        redefine(first, def(attr("city", "IS_NULL")));
        assertThat(key("DELETE", "/api/v1/audiences/" + second, null).status()).isEqualTo(204);
        assertThat(fieldUse(k)).isZero();
        assertThat(ok(patchField(field, obj("data_type", "NUMBER")), 200).path("data_type").asString())
                .isEqualTo("NUMBER");
    }

    @Test
    void eventPropertyTypeAlsoLocked_andDetailListsAtMostFive() throws Exception {
        String event = "lock_" + uniq();
        String prop = "p_" + uniq();
        JsonNode field = eventWithProperty(event, prop, "STRING");
        for (int i = 0; i < 7; i++) {
            create("名單" + i + "號", def(behavior(event, "ANY",
                    "event_filter", attr("properties." + prop, "EQ", "a"))));
        }
        Resp r = patchField(field, obj("data_type", "NUMBER"));
        assertProblem(r, 409, "FIELD_IN_USE");
        String detail = r.json().path("detail").asString();
        long listed = java.util.stream.IntStream.range(0, 7).filter(i -> detail.contains("名單" + i + "號")).count();
        assertThat(listed).as(detail).isEqualTo(5);
    }

    @Test
    void typeChangeAndAudienceSaveCannotBothSucceed() throws Exception {
        for (int round = 0; round < 15; round++) {
            JsonNode field = newField("STRING", "PUBLIC");
            String k = field.path("key").asString();
            // CONTAINS 只有 STRING 能用：型別一改，這個條件就不合法
            Map<String, Object> d = def(attr(k, "CONTAINS", "a"));
            List<Resp> results = race(
                    () -> patchField(field, obj("data_type", "NUMBER")),
                    () -> key("POST", "/api/v1/audiences", audienceBody(audienceName(), d)));

            int patched = results.get(0).status();
            int saved = results.get(1).status();
            assertThat(List.of(patched, saved)).as("round %s: patch=%s save=%s", round, patched, saved)
                    .isIn(List.of(200, 400), List.of(409, 201));
        }
    }
}
