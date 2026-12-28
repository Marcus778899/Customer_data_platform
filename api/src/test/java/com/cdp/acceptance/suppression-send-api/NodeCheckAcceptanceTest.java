package com.cdp.acceptance.suppressionsendapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import com.cdp.acceptance.engine.EngineTestSupport;

import tools.jackson.databind.JsonNode;

/** 驗收條件 1、3：走到發送節點時的封鎖判斷（journeys.md §4.4、suppression.md §1）。 */
class NodeCheckAcceptanceTest extends SendBase {

    /** 事件 → send_1 → sent：end_sent；skipped：end_skip。 */
    private static Map<String, Object> branching(String event, Object messageType) {
        return def(obj(), start(), src(event, "send_1"),
                send("send_1", messageType, obj("sent", "end_sent", "skipped", "end_skip")),
                end("end_sent"), end("end_skip"));
    }

    private void assertSkippedAtNode(String enrollment) throws Exception {
        JsonNode d = detail(enrollment);
        JsonNode step = step(d, "send_1");
        assertThat(step.path("out_port").asString()).isEqualTo("skipped");
        assertThat(step.path("decision_reason").asString()).contains("封鎖");
        assertThat(step.path("evaluated").path("message_type").asString()).isEqualTo("MARKETING");
        assertThat(step.path("evaluated").path("skip_reason").asString()).isEqualTo("SUPPRESSED");
        assertThat(d.path("masked_paths").toString()).doesNotContain("message_type").doesNotContain("skip_reason");

        assertThat(outboxStatuses(enrollment)).as("不排入發送").isEmpty();
        JsonNode items = deliveries(enrollment);
        assertThat(items).hasSize(1);
        assertSuppressedDelivery(items.get(0), "send_1");
        assertThat(items.get(0).path("trace_seq").asInt()).isEqualTo(step.path("seq").asInt());
        assertThat(d.path("delivery_history")).hasSize(1);
        assertSuppressedDelivery(d.path("delivery_history").get(0), "send_1");
    }

    @ParameterizedTest
    @ValueSource(strings = {"OMIT", "NULL", "MARKETING"})
    void suppressed_marketing_takesSkippedBranch_andRecordsWhy(String type) throws Exception {
        Object messageType = "OMIT".equals(type) ? OMIT : "NULL".equals(type) ? null : type;
        String ev = "evt_skip_" + uniq();
        create(branching(ev, messageType));
        String p = customer();
        suppress(p);

        fire(ev, p);
        String id = enrollmentOf(p);

        assertThat(status(id)).isEqualTo("COMPLETED");
        assertThat(currentNode(id)).isEqualTo("end_skip");
        assertSkippedAtNode(id);
        assertThat(Instant.parse(deliveries(id).get(0).path("attempted_at").asString()))
                .as("判斷不發的時間")
                .isEqualTo(clock.instant());
        relay.runOnce();
        Thread.sleep(1000);
        assertThat(sentCount(id)).isZero();
        assertThat(deliveries(id)).hasSize(1);
    }

    @Test
    void suppressed_marketing_withoutSkippedWire_followsSent_butOutPortStaysSkipped() throws Exception {
        String ev = "evt_nowire_" + uniq();
        String journey = create(def(obj(), start(), src(ev, "send_1"),
                send("send_1", OMIT, obj("sent", "wait_1")),
                waitDelay("wait_1", "P1D", "end_1"), end("end_1")));
        String p = customer();
        suppress(p);

        fire(ev, p);
        String id = enrollmentOf(p);

        assertThat(status(id)).isEqualTo("WAITING");
        assertThat(currentNode(id)).isEqualTo("wait_1");
        assertSkippedAtNode(id);
        JsonNode stats = ok(key("GET", "/api/v1/journeys/" + journey + "/versions/1/node-stats", null), 200);
        for (JsonNode n : stats.path("items")) {
            if ("send_1".equals(n.path("node_id").asString())) {
                assertThat(n.path("out_ports").path("skipped").asInt()).isEqualTo(1);
                assertThat(n.path("out_ports").has("sent")).isFalse();
                return;
            }
        }
        throw new AssertionError(stats.toString());
    }

    @Test
    void suppressed_transactional_isSent() throws Exception {
        String ev = "evt_tx_" + uniq();
        create(branching(ev, "TRANSACTIONAL"));
        String p = customer();
        suppress(p);

        fire(ev, p);
        String id = enrollmentOf(p);
        assertThat(currentNode(id)).isEqualTo("end_sent");
        relay.runOnce();

        Map<String, Object> task = awaitTask(id, "SENT");
        assertThat(task.get("message_type")).isEqualTo("TRANSACTIONAL");
        assertThat(task.get("skip_reason")).isNull();
        assertThat(sentCount(id)).isEqualTo(1);
        assertThat(deliveries(id).get(0).path("message_type").asString()).isEqualTo("TRANSACTIONAL");
        assertThat(detail(id).path("delivery_history").get(0).path("message_type").asString())
                .isEqualTo("TRANSACTIONAL");
    }

    @ParameterizedTest
    @ValueSource(strings = {"OMIT", "NULL", "MARKETING"})
    void notSuppressed_marketing_isSent_andTypedMarketing(String type) throws Exception {
        Object messageType = "OMIT".equals(type) ? OMIT : "NULL".equals(type) ? null : type;
        String ev = "evt_ok_" + uniq();
        create(branching(ev, messageType));
        String p = customer();

        fire(ev, p);
        String id = enrollmentOf(p);
        assertThat(currentNode(id)).isEqualTo("end_sent");
        relay.runOnce();

        assertThat(awaitTask(id, "SENT").get("message_type")).isEqualTo("MARKETING");
        assertThat(deliveries(id).get(0).path("message_type").asString()).isEqualTo("MARKETING");
    }

    @Test
    void identifierUploadedFirst_thenAssignedToCustomer_isBlocked() throws Exception {
        String unknown = email();
        upload("EMAIL", unknown);
        String ev = "evt_late_" + uniq();
        create(branching(ev, OMIT));
        String p = EngineTestSupport.ulid();
        putIdentifiers(p, ident("EMAIL", unknown));

        fire(ev, p);
        String id = enrollmentOf(p);

        assertThat(currentNode(id)).isEqualTo("end_skip");
        assertSkippedAtNode(id);
    }

    @Test
    void afterLift_laterNodesSend_andTheSkippedOneIsNotResent() throws Exception {
        String ev = "evt_lift_" + uniq();
        create(def(obj(), start(), src(ev, "send_1"),
                send("send_1", OMIT, obj("sent", "wait_1")),
                waitDelay("wait_1", "P1D", "send_2"),
                send("send_2", OMIT, obj("sent", "end_1")), end("end_1")));
        String p = customer();
        suppress(p);
        fire(ev, p);
        String id = enrollmentOf(p);
        assertThat(currentNode(id)).isEqualTo("wait_1");

        liftAll(p);
        relay.runOnce();
        Thread.sleep(1000);
        assertThat(sentCount(id)).as("之前擋下的不補送").isZero();

        advance(Duration.ofDays(1).plusSeconds(1));
        relay.runOnce();

        org.awaitility.Awaitility.await().atMost(WAIT).until(() -> sentCount(id) == 1);
        org.awaitility.Awaitility.await().atMost(WAIT).untilAsserted(() -> assertThat(tasks(id))
                .extracting(t -> t.get("node_id") + ":" + t.get("status"))
                .containsExactly("send_1:SKIPPED", "send_2:SENT"));
    }
}
