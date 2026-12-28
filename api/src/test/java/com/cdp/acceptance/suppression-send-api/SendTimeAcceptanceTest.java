package com.cdp.acceptance.suppressionsendapi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import java.time.Duration;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.amqp.rabbit.listener.RabbitListenerEndpointRegistry;
import org.springframework.beans.factory.annotation.Autowired;

import com.cdp.delivery.RabbitTopology;

import tools.jackson.databind.JsonNode;

/** 驗收條件 2、3、5：真正送出前的封鎖檢查，以及停止／中途結束優先。 */
class SendTimeAcceptanceTest extends SendBase {

    @Autowired RabbitTemplate rabbit;
    @Autowired RabbitListenerEndpointRegistry listeners;

    private String journeyWith(Object messageType) throws Exception {
        String ev = "evt_send_" + uniq();
        create(delayedSend(ev, messageType));
        return ev;
    }

    @Test
    void suppressedAfterEnqueue_isNotSent_andTraceIsUnchanged() throws Exception {
        String ev = journeyWith(OMIT);
        String p = customer();
        String id = enqueue(ev, p);
        String traceBefore = detail(id).path("trace").toString();
        String idempotencyKey = outboxKey(id);

        suppress(p);
        relay.runOnce();

        Map<String, Object> task = awaitTask(id, "SKIPPED");
        assertThat(task.get("skip_reason")).isEqualTo("SUPPRESSED");
        assertThat(task.get("message_type")).isEqualTo("MARKETING");
        assertThat(task.get("delivery_id")).isNull();
        assertThat(sentCount(id)).isZero();
        assertThat(deliveries(id)).hasSize(1);
        assertSuppressedDelivery(deliveries(id).get(0), "send_1");
        JsonNode after = detail(id);
        assertThat(after.path("delivery_history")).hasSize(1);
        assertSuppressedDelivery(after.path("delivery_history").get(0), "send_1");
        assertThat(after.path("trace").toString()).as("旅程不回頭，軌跡不改").isEqualTo(traceBefore);
        assertThat(step(after, "send_1").path("out_port").asString()).isEqualTo("sent");

        // 重複投遞不會多一筆，也不會送出
        rabbit.convertAndSend(RabbitTopology.EXCHANGE, RabbitTopology.SEND_MESSAGE_ROUTING_KEY, idempotencyKey);
        Thread.sleep(1500);
        assertThat(sentCount(id)).isZero();
        assertThat(detail(id).path("delivery_history")).hasSize(1);
    }

    @Test
    void transactional_suppressedAfterEnqueue_isStillSent() throws Exception {
        String ev = journeyWith("TRANSACTIONAL");
        String p = customer();
        String id = enqueue(ev, p);

        suppress(p);
        relay.runOnce();

        assertThat(awaitTask(id, "SENT").get("message_type")).isEqualTo("TRANSACTIONAL");
        assertThat(sentCount(id)).isEqualTo(1);
    }

    @Test
    void suppressedThenLiftedBeforeSend_isSent() throws Exception {
        String ev = journeyWith(OMIT);
        String p = customer();
        String id = enqueue(ev, p);

        suppress(p);
        liftAll(p);
        relay.runOnce();

        awaitTask(id, "SENT");
        assertThat(sentCount(id)).isEqualTo(1);
    }

    @Test
    void identifierUploadedFirst_assignedAfterEnqueue_isNotSent() throws Exception {
        String unknown = phone();
        upload("PHONE", unknown);
        String ev = journeyWith(OMIT);
        String p = customer();
        String id = enqueue(ev, p);

        putIdentifiers(p, ident("PHONE", unknown));
        relay.runOnce();

        assertThat(awaitTask(id, "SKIPPED").get("skip_reason")).isEqualTo("SUPPRESSED");
        assertThat(sentCount(id)).isZero();
    }

    /** 升級前排入的訊息：payload 沒有 message_type。 */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void payloadFromBeforeUpgrade_isTreatedAsMarketing(boolean suppressed) throws Exception {
        String ev = journeyWith(OMIT);
        String p = customer();
        String id = enqueue(ev, p);
        jdbc.update("update effect_outbox set payload = payload - 'message_type' where enrollment_id = ?", id);
        assertThat(jdbc.queryForObject(
                        "select jsonb_exists(payload, 'message_type') from effect_outbox where enrollment_id = ?",
                        Boolean.class,
                        id))
                .isFalse();

        if (suppressed) suppress(p);
        relay.runOnce();

        Map<String, Object> task = awaitTask(id, suppressed ? "SKIPPED" : "SENT");
        assertThat(task.get("message_type")).isEqualTo("MARKETING");
        assertThat(sentCount(id)).isEqualTo(suppressed ? 0 : 1);
    }

    @Test
    void retryAfterFailedSend_checksSuppressionAgain() throws Exception {
        String ev = journeyWith(OMIT);
        String p = customer();
        String id = enqueue(ev, p);
        jdbc.execute("create sequence if not exists qa_send_hits");
        jdbc.execute("create or replace function qa_send_fail() returns trigger language plpgsql as $f$ begin"
                + " perform nextval('qa_send_hits');"
                + " raise exception using errcode = '40001', message = 'qa injected'; end $f$");
        jdbc.execute("create trigger qa_send_fail before insert on mock_channel_message for each row"
                + " when (new.enrollment_id = '" + id + "') execute function qa_send_fail()");
        try {
            relay.runOnce();
            await().atMost(WAIT).until(() -> jdbc.queryForObject(
                    "select case when is_called then last_value else 0 end from qa_send_hits", Long.class) >= 2);
            assertThat(tasks(id)).extracting(t -> t.get("status")).doesNotContain("SENT", "SKIPPED");

            suppress(p);

            assertThat(awaitTask(id, "SKIPPED").get("skip_reason")).isEqualTo("SUPPRESSED");
            assertThat(sentCount(id)).isZero();
        } finally {
            jdbc.execute("drop trigger if exists qa_send_fail on mock_channel_message");
        }
    }

    // ---------- 停止、中途結束優先於封鎖 ----------

    /** 訊息已推送到佇列、consumer 還沒處理時停止：紀錄是已取消。 */
    @ParameterizedTest
    @ValueSource(strings = {"MARKETING", "TRANSACTIONAL"})
    void stoppedAfterPublish_suppressed_isCancelledNotSkipped(String type) throws Exception {
        String ev = "evt_stop_" + uniq();
        String journey = create(delayedSend(ev, type));
        String p = customer();
        String id = enqueue(ev, p);
        listeners.getListenerContainers().forEach(container -> container.stop());
        try {
            relay.runOnce();
            assertThat(outboxStatuses(id)).containsExactly("PUBLISHED");
            suppress(p);
            stopJourney(journey);
            assertThat(tasks(id)).isEmpty();
        } finally {
            listeners.getListenerContainers().forEach(container -> container.start());
        }

        Map<String, Object> task = awaitTask(id, "CANCELLED");
        assertThat(task.get("cancel_reason")).isEqualTo("JOURNEY_STOPPED");
        assertThat(task.get("skip_reason")).isNull();
        assertThat(task.get("message_type")).isEqualTo(type);
        assertThat(sentCount(id)).isZero();
    }

    /** 停止當下還在 outbox 的訊息：取消紀錄也帶類型。 */
    @ParameterizedTest
    @ValueSource(strings = {"MARKETING", "TRANSACTIONAL"})
    void stoppedBeforePublish_suppressed_isCancelledWithMessageType(String type) throws Exception {
        String ev = "evt_stop2_" + uniq();
        String journey = create(delayedSend(ev, type));
        String p = customer();
        String id = enqueue(ev, p);

        suppress(p);
        stopJourney(journey);
        relay.runOnce();
        Thread.sleep(1000);

        JsonNode items = deliveries(id);
        assertThat(items).hasSize(1);
        assertThat(items.get(0).path("status").asString()).isEqualTo("CANCELLED");
        assertThat(items.get(0).path("cancel_reason").asString()).isEqualTo("JOURNEY_STOPPED");
        assertThat(items.get(0).path("skip_reason").isNull()).isTrue();
        assertThat(items.get(0).path("message_type").asString()).isEqualTo(type);
        assertThat(sentCount(id)).isZero();
    }

    @Test
    void enrollmentEnded_suppressed_isCancelledNotSkipped() throws Exception {
        String ev = "evt_exit_in_" + uniq();
        String bye = "evt_exit_bye_" + uniq();
        Map<String, Object> settings = obj("global_exit", obj(
                "conditions", List.of(obj("type", "event", "event", bye, "since", "ENROLLMENT")),
                "on_match", "EXITED"));
        create(def(settings, start(), src(ev, "send_1"),
                send("send_1", OMIT, obj("sent", "wait_1")),
                waitDelay("wait_1", "P1D", "end_1"), end("end_1")));
        String p = customer();
        fire(ev, p);
        String id = enrollmentOf(p);
        assertThat(outboxStatuses(id)).containsExactly("PENDING");

        suppress(p);
        clock.advance(Duration.ofMinutes(1));
        fire(bye, p);
        assertThat(status(id)).isEqualTo("EXITED");
        relay.runOnce();
        Thread.sleep(1000);

        JsonNode items = deliveries(id);
        assertThat(items).hasSize(1);
        assertThat(items.get(0).path("status").asString()).isEqualTo("CANCELLED");
        assertThat(items.get(0).path("cancel_reason").asString()).isEqualTo("ENROLLMENT_ENDED");
        assertThat(items.get(0).path("skip_reason").isNull()).isTrue();
        assertThat(items.get(0).path("message_type").asString()).isEqualTo("MARKETING");
        assertThat(sentCount(id)).isZero();
    }
}
