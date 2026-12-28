package com.cdp.acceptance.journeyaudienceapi;

import static com.cdp.acceptance.security.AuthHttp.INGEST_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.test.context.TestPropertySource;

import com.cdp.acceptance.engine.EngineTestSupport;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

/**
 * 「等事件」逾時後判斷受眾一直失敗、進度在退避期間（驗收條件 2）。退避設 10 分鐘（沿用 ENGINE_DISPATCH_BACKOFF_*，
 * 時間取 Clock）。
 */
@TestPropertySource(properties = {
    "cdp.engine.dispatch.backoff-initial=PT10M",
    "cdp.engine.dispatch.backoff-max=PT10M"
})
@Timeout(value = 90, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class EventWaitBackoffAcceptanceTest extends AudienceJourneyBase {

    private record Waiting(String profileId, String enrollmentId, String awaited, Instant enteredAt) {}

    /** 等事件（1 小時）：等到 → 再等 1 分鐘 → end_occurred；逾時 → 判斷受眾 → end_timeout。回傳時逾時推進已失敗一次。 */
    private Waiting failedOnTimeout() throws Exception {
        String field = newProfileField("STRING");
        String seg = audience(audienceDef(attr(field, "EQ", "in")));
        String trigger = "evt_start_" + uniq();
        String awaited = "evt_await_" + uniq();
        DictionarySetup.enableEvent(port, trigger);
        DictionarySetup.enableEvent(port, awaited);
        String journey = publish(def(obj(), start("src_1"), source(trigger, "wfe_1"),
                node("wfe_1", "WaitForEventNode", obj("event_name", awaited, "timeout", "PT1H"),
                        obj("occurred", "wait_2", "timeout", "cond_1")),
                node("wait_2", "WaitDelayNode", obj("duration", "PT1M"), obj("next", "end_occurred")),
                node("cond_1", "ConditionNode", obj("condition", segment(seg, true)),
                        obj("yes", "end_timeout", "no", "end_no")),
                end("end_occurred"), end("end_timeout"), end("end_no")));
        String p = person(field, "in");
        Instant enteredAt = clock.instant();
        send(trigger, p);
        String id = onlyEnrollment(journey, p);
        assertThat(currentNode(id)).isEqualTo("wfe_1");

        clock.advance(Duration.ofMinutes(61));
        try (AutoCloseable lock = lockProfiles()) {
            returnsInTime(advanceLoop::runOnce, "旅程推進");
        }
        assertThat(status(id)).isEqualTo("WAITING");
        assertThat(currentNode(id)).isEqualTo("wfe_1");
        return new Waiting(p, id, awaited, enteredAt);
    }

    private void occurred(Waiting w, Instant at) throws Exception {
        Resp r = AuthHttp.bearer(port, "POST", "/api/v1/events", INGEST_KEY, JSON.writeValueAsString(obj(
                "event_id", EngineTestSupport.ulid(),
                "source_type", "CUSTOMER_BEHAVIOR",
                "source_id", "web-sdk@2.1.0",
                "name", w.awaited(),
                "occurred_at", at.toString(),
                "identity", obj("profile_id", w.profileId()),
                "properties", obj())));
        assertThat(r.status()).as(r.body()).isEqualTo(202);
        dispatcher.runOnce();
    }

    @Test
    void eventAfterTheDeadline_duringBackoff_doesNotCount() throws Exception {
        Waiting w = failedOnTimeout();

        advanceLoop.runOnce();
        assertThat(currentNode(w.enrollmentId())).as("退避期間不重試").isEqualTo("wfe_1");

        occurred(w, clock.instant());
        assertThat(status(w.enrollmentId())).isEqualTo("WAITING");
        assertThat(currentNode(w.enrollmentId())).as("逾時後的事件不算等到").isEqualTo("wfe_1");

        clock.advance(Duration.ofMinutes(11));
        advanceLoop.runOnce();
        assertThat(status(w.enrollmentId())).isEqualTo("COMPLETED");
        assertThat(currentNode(w.enrollmentId())).isEqualTo("end_timeout");
    }

    @Test
    void eventBeforeTheDeadline_duringBackoff_counts_andTheOldBackoffIsForgotten() throws Exception {
        Waiting w = failedOnTimeout();

        occurred(w, w.enteredAt().plus(Duration.ofMinutes(30)));
        assertThat(currentNode(w.enrollmentId())).as("期限前的事件照算").isEqualTo("wait_2");

        clock.advance(Duration.ofMinutes(2)); // 下一段等待到期，但還在舊的 10 分鐘退避內
        advanceLoop.runOnce();
        assertThat(status(w.enrollmentId())).as("離開原本的等待後不再受退避限制").isEqualTo("COMPLETED");
        assertThat(currentNode(w.enrollmentId())).isEqualTo("end_occurred");
    }
}
