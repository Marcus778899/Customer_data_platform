package com.cdp.journey;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.journey.TransactionalNode.Change;

class TransactionalNodesTest {

    private static JourneyNodeDefinition send(String id, String template, String type) {
        Map<String, Object> config = new HashMap<>(Map.of("template_id", template, "channel_id", "ch"));
        config.put("message_type", type);
        return new JourneyNodeDefinition(id, "SendMessageNode", null, config, Map.of());
    }

    private static JourneyDefinition base(JourneyNodeDefinition... nodes) {
        return new JourneyDefinition(
                "j", 1, "n", null, JourneyStatus.ACTIVE, Map.of(), "start", List.of(nodes), null, null);
    }

    @Test
    void comparesEachTransactionalNodeWithTheSameIdInTheBaseVersion() {
        JourneyDefinition base = base(
                send("same", "t1", "TRANSACTIONAL"),
                send("changed", "t2", "TRANSACTIONAL"),
                send("was_marketing", "t3", null));

        List<TransactionalNode> out = TransactionalNodes.list(
                List.of(
                        send("same", " t1 ", "TRANSACTIONAL"),
                        send("changed", "t2b", "TRANSACTIONAL"),
                        send("was_marketing", "t3", "TRANSACTIONAL"),
                        send("added", "t4", "TRANSACTIONAL"),
                        send("marketing", "t5", "MARKETING")),
                base);

        assertThat(out)
                .extracting(n -> n.nodeId() + ":" + n.change())
                .containsExactly("same:UNCHANGED", "changed:CHANGED", "was_marketing:NEW", "added:NEW");
    }

    @Test
    void brokenDraftStillListsWhatItCan() {
        Map<String, Object> draft = Map.of("nodes", List.of(
                "not a node",
                Map.of("id", "x", "type", "SendMessageNode"),
                Map.of("id", "t", "type", "SendMessageNode", "name", 5,
                        "config", Map.of("message_type", "TRANSACTIONAL", "template_id", 1))));

        assertThat(TransactionalNodes.list(draft, null))
                .containsExactly(new TransactionalNode("t", null, "", "", Change.NEW));
        assertThat(TransactionalNodes.list(Map.of(), null)).isEmpty();
    }
}
