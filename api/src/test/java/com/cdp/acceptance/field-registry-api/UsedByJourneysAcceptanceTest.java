package com.cdp.acceptance.fieldregistryapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp;

import tools.jackson.databind.JsonNode;

/** fields.md §1 used_by_count.journeys：ACTIVE 旅程（最新版本）引用數；§4：使用中也可停用。 */
class UsedByJourneysAcceptanceTest extends FieldBase {

    private static Map<String, Object> node(String id, String type, Map<String, Object> config, Map<String, Object> outs) {
        return obj("id", id, "type", type, "name", null, "config", config, "outputs", outs);
    }

    private static Map<String, Object> leaf(String field, String operator, Object value) {
        return obj("type", "attribute", "field", field, "operator", operator, "value", value);
    }

    private static Map<String, Object> def(String name, List<Map<String, Object>> nodes) {
        return obj("name", name, "description", null, "settings", Map.of(), "entry_node", "start", "nodes", nodes);
    }

    private void publish(String editor, String admin, String id, int revision, Map<String, Object> definition)
            throws Exception {
        int rev = ok(as(editor, "PUT", "/api/v1/journeys/" + id + "/draft",
                obj("revision", revision, "definition", definition, "layout", null)), 200).path("revision").asInt();
        String review = ok(as(editor, "POST", "/api/v1/journeys/" + id + "/draft/submit", obj("revision", rev)), 201)
                .path("review_id").asString();
        ok(as(admin, "POST", "/api/v1/journeys/" + id + "/reviews/" + review + "/approve", obj()), 200);
    }

    private static int journeys(JsonNode definition) {
        return definition.path("used_by_count").path("journeys").asInt();
    }

    @Test
    void countsOnlyLatestVersionOfActiveJourneys() throws Exception {
        String event = "evt_" + uniq();
        String tier = "tier_" + uniq();
        createEvent(event, "事件" + uniq());
        createField(event, "amount", "金額", "NUMBER", "PUBLIC");
        createField(null, tier, "名" + uniq(), "STRING", "PUBLIC");

        String editor = AuthHttp.loginNewUser(port, "EDITOR");
        String admin = AuthHttp.loginNewUser(port, "ADMIN");
        String name = "j_" + uniq();
        String id = ok(as(editor, "POST", "/api/v1/journeys/drafts", obj("name", name)), 201)
                .path("journey_id").asString();
        publish(editor, admin, id, 1, def(name, List.of(
                node("start", "StartNode", Map.of(), Map.of("next", "src_1")),
                node("src_1", "EventSourceNode",
                        obj("event_name", event, "event_filter", leaf("properties.amount", "GT", 5)),
                        Map.of("next", "if_1")),
                node("if_1", "ConditionNode", obj("condition", leaf(tier, "EQ", "gold")),
                        Map.of("yes", "end_1", "no", "end_2")),
                node("end_1", "EndNode", Map.of(), Map.of()),
                node("end_2", "EndNode", Map.of(), Map.of()))));

        assertThat(journeys(findEvent(event))).isEqualTo(1);
        assertThat(journeys(findField(event, "amount"))).isEqualTo(1);
        JsonNode tierField = findField(null, tier);
        assertThat(journeys(tierField)).isEqualTo(1);

        // 使用中也可停用
        assertThat(ok(patchField(tierField, obj("status", "DISABLED")), 200).path("status").asString())
                .isEqualTo("DISABLED");
        ok(patchField(tierField, obj("status", "ACTIVE")), 200);

        // 新版不再引用篩選屬性與客戶屬性
        publish(editor, admin, id, 0, def(name, List.of(
                node("start", "StartNode", Map.of(), Map.of("next", "src_1")),
                node("src_1", "EventSourceNode", obj("event_name", event), Map.of("next", "end_1")),
                node("end_1", "EndNode", Map.of(), Map.of()))));
        assertThat(journeys(findEvent(event))).isEqualTo(1);
        assertThat(journeys(findField(event, "amount"))).isZero();
        assertThat(journeys(findField(null, tier))).isZero();

        ok(as(editor, "POST", "/api/v1/journeys/" + id + "/stop", obj("reason", "結束")), 200);
        assertThat(journeys(findEvent(event))).isZero();
    }
}
