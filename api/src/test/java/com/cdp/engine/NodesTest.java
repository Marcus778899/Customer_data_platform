package com.cdp.engine;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.engine.model.MessageType;
import com.cdp.engine.model.SkipReason;
import com.cdp.engine.model.TriggerSnapshot;
import com.cdp.engine.model.WakeCondition;
import com.cdp.engine.model.WakeSignal;
import com.cdp.engine.node.Effect;
import com.cdp.engine.node.NodeConfig;
import com.cdp.engine.node.NodeContext;
import com.cdp.engine.node.NodeResult;
import com.cdp.engine.node.ResultStatus;
import com.cdp.engine.node.builtin.SendMessageNode;
import com.cdp.engine.node.builtin.WaitDelayNode;
import com.cdp.engine.runtime.IdempotencyKeys;

class NodesTest {

    private static final Instant NOW = Instant.parse("2026-10-18T02:00:00Z");

    private static NodeContext ctx(String nodeId, Map<String, Object> config, WakeSignal signal) {
        TriggerSnapshot trigger =
                new TriggerSnapshot(
                        "e1",
                        "cart_added",
                        NOW,
                        "CUSTOMER_BEHAVIOR",
                        Map.of("email", "x@y.z"),
                        Map.of());
        return new NodeContext(
                "enr",
                "p",
                nodeId,
                new NodeConfig(config),
                Map.of(),
                Map.of(),
                Map.of(),
                List.of(),
                trigger,
                Map.of(),
                NOW,
                signal,
                NOW);
    }

    @Test
    void waitDelay_waitsThenAdvancesOnTimerFired() {
        WaitDelayNode node = new WaitDelayNode();
        NodeResult first = node.execute(ctx("w", Map.of("duration", "PT1H"), null));
        assertThat(first.status()).isEqualTo(ResultStatus.WAIT);
        assertThat(first.wakeCondition())
                .isEqualTo(new WakeCondition.Timer(NOW.plusSeconds(3600)));
        assertThat(first.decisionReason()).contains("PT1H");

        NodeResult second =
                node.execute(ctx("w", Map.of("duration", "PT1H"), new WakeSignal.TimerFired(NOW)));
        assertThat(second.status()).isEqualTo(ResultStatus.ADVANCE);
        assertThat(second.outPort()).isEqualTo("next");
    }

    @Test
    void waitDelay_validatesDuration() {
        WaitDelayNode node = new WaitDelayNode();
        assertThat(node.validate(new NodeConfig(Map.of("duration", "PT1H")), null).errors())
                .isEmpty();
        assertThat(node.validate(new NodeConfig(Map.of("duration", "PT0S")), null).errors())
                .isNotEmpty();
        assertThat(node.validate(new NodeConfig(Map.of("duration", "x")), null).errors())
                .isNotEmpty();
        assertThat(node.validate(new NodeConfig(Map.of()), null).errors()).isNotEmpty();
    }

    @Test
    void sendMessage_returnsUnstampedEffect_andReasonHasNoPropertyValues() {
        NodeResult r =
                new SendMessageNode()
                        .execute(ctx("s", Map.of("template_id", "tpl", "channel_id", "ch"), null));
        assertThat(r.outPort()).isEqualTo("sent");
        assertThat(r.effects()).hasSize(1);
        assertThat(r.effects().get(0)).isInstanceOf(Effect.SendMessage.class);
        assertThat(r.effects().get(0).idempotencyKey()).isNull();
        assertThat(r.decisionReason()).doesNotContain("x@y.z");
    }

    private static NodeContext suppressed(Map<String, Object> config) {
        NodeContext c = ctx("s", config, null);
        return new NodeContext(
                c.enrollmentId(), c.profileId(), c.nodeId(), c.config(), c.profileFields(), c.segmentMemberships(),
                c.behaviorResults(), c.deliveryHistory(), c.trigger(), c.variables(), c.enrolledAt(), c.wakeSignal(),
                c.now(), c.journeyId(), c.audienceVersions(), true);
    }

    private static Map<String, Object> sendConfig(Object messageType) {
        Map<String, Object> config = new java.util.HashMap<>(Map.of("template_id", "tpl", "channel_id", "ch"));
        config.put("message_type", messageType);
        return config;
    }

    @Test
    void sendMessage_marketingToSuppressed_isSkippedWithReason() {
        for (Object type : new Object[] {null, "MARKETING"}) {
            NodeResult r = new SendMessageNode().execute(suppressed(sendConfig(type)));
            assertThat(r.outPort()).isEqualTo("skipped");
            assertThat(r.effects())
                    .containsExactly(new Effect.RecordSkippedMessage(
                            null, "tpl", "ch", MessageType.MARKETING, SkipReason.SUPPRESSED));
            assertThat(r.decisionReason()).contains("封鎖");
            assertThat(r.evaluated())
                    .containsEntry("message_type", "MARKETING")
                    .containsEntry("skip_reason", "SUPPRESSED");
        }
    }

    @Test
    void sendMessage_transactional_ignoresSuppression() {
        SendMessageNode node = new SendMessageNode();
        NodeResult r = node.execute(suppressed(sendConfig("TRANSACTIONAL")));
        assertThat(r.outPort()).isEqualTo("sent");
        assertThat(((Effect.SendMessage) r.effects().get(0)).messageType()).isEqualTo(MessageType.TRANSACTIONAL);
        assertThat(node.requirements(new NodeConfig(sendConfig("TRANSACTIONAL"))).needsSuppression()).isFalse();
        assertThat(node.requirements(new NodeConfig(sendConfig(null))).needsSuppression()).isTrue();
    }

    @Test
    void sendMessage_validatesMessageType() {
        SendMessageNode node = new SendMessageNode();
        for (Object ok : new Object[] {null, "MARKETING", "TRANSACTIONAL"}) {
            assertThat(node.validate(new NodeConfig(sendConfig(ok)), null).errors()).isEmpty();
        }
        for (Object bad : new Object[] {"", "marketing", "PROMOTION", 1, true}) {
            assertThat(node.validate(new NodeConfig(sendConfig(bad)), null).errors()).hasSize(1);
        }
    }

    @Test
    void idempotencyKey_format() {
        assertThat(IdempotencyKeys.of("enr", "send_1", 3, 0)).isEqualTo("enr:send_1:3:0");
    }
}
