package com.cdp.field;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.field.JourneyReferences.Ref;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

class JourneyReferencesTest {

    private static final JsonMapper JSON = new JsonMapper();

    @Test
    void findsEveryPlaceAJourneyNamesEventsAndFields() {
        List<Map<String, Object>> nodes = JSON.readValue(
                """
                [{"id":"src","type":"EventSourceNode","config":{"event_name":"cart_add","event_filter":
                    {"op":"AND","children":[{"type":"attribute","field":"properties.amount"},
                                            {"type":"attribute","field":"vip_not_allowed_here"}]}}},
                 {"id":"w","type":"WaitForEventNode","config":{"event_name":"paid",
                    "event_filter":{"type":"attribute","field":"properties.method"}}},
                 {"id":"c","type":"ConditionNode","config":{"condition":{"op":"OR","children":[
                    {"type":"attribute","field":"tier"},
                    {"type":"attribute","field":"trigger.properties.cart_id"}]}}},
                 {"id":"e","type":"EndNode","config":{}}]
                """,
                new TypeReference<>() {});
        Map<String, Object> settings = JSON.readValue(
                """
                {"goal":{"condition":{"type":"event","event":"goal_evt"}},
                 "global_exit":{"conditions":[{"type":"event","event":"bye"},
                                              {"type":"attribute","field":"blocked"}]},
                 "reentry":{"mode":"DEDUP_KEY","dedup_key_path":"$.trigger.properties.order_id"}}
                """,
                new TypeReference<>() {});

        assertThat(JourneyReferences.of(settings, nodes))
                .containsExactlyInAnyOrder(
                        new Ref("cart_add", ""),
                        new Ref("cart_add", "amount"),
                        new Ref("paid", ""),
                        new Ref("paid", "method"),
                        new Ref("goal_evt", ""),
                        new Ref("bye", ""),
                        new Ref("", "tier"),
                        new Ref("", "blocked"),
                        new Ref("cart_add", "cart_id"),
                        new Ref("cart_add", "order_id"));
    }

    @Test
    void emptyOrMalformedDefinitions_referenceNothing() {
        assertThat(JourneyReferences.of(null, null)).isEmpty();
        assertThat(JourneyReferences.of(Map.of("goal", "x"), List.of(Map.of("type", "EventSourceNode"))))
                .isEmpty();
    }
}
