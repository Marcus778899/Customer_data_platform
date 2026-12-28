// 目錄是 advance-retry-fix，package 沿用 journeyaudienceapi：要重用的 AudienceJourneyBase、EntryEngineBase 是 package-private。
package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.test.context.TestPropertySource;

/** #408：受眾查詢一直逾時的進度多於批次上限時，不可擋住同時到期的其他進度（驗收條件 1）。批次上限設 3。 */
@TestPropertySource(properties = "cdp.engine.batch-size=3")
@Timeout(value = 120, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class StuckAdvanceAcceptanceTest extends AudienceJourneyBase {

    private static final int STUCK = 5;
    private static final int NORMAL = 4;
    private static final int MAX_ROUNDS = 8;

    @AfterEach
    void endLeftovers() {
        jdbc.update("update enrollment_record set status = 'FAILED', next_wake_at = null, terminated_at = now()"
                + " where status = 'WAITING'");
    }

    private String start(String event, String journey, String profileId) throws Exception {
        ingest(event, profileId);
        for (int i = 0; i < 5 && enrollments(journey, profileId).isEmpty(); i++) dispatcher.runOnce();
        return onlyEnrollment(journey, profileId);
    }

    private long completed(List<String> ids) {
        return ids.stream().filter(id -> "COMPLETED".equals(status(id))).count();
    }

    @Test
    void stuckOnesDoNotBlockTheRest_andFinishOnceTheQueryWorksAgain() throws Exception {
        String field = newProfileField("STRING");
        String seg = audience(audienceDef(attr(field, "EQ", "in")));
        String slow = "evt_slow_" + uniq();
        String plain = "evt_plain_" + uniq();
        DictionarySetup.enableEvent(port, slow);
        DictionarySetup.enableEvent(port, plain);
        String judged = publish(def(obj(), start("src_1"), source(slow, "wait_1"),
                node("wait_1", "WaitDelayNode", obj("duration", "PT1H"), obj("next", "cond_1")),
                node("cond_1", "ConditionNode", obj("condition", segment(seg, true)),
                        obj("yes", "send_1", "no", "end_no")),
                node("send_1", "SendMessageNode", obj("template_id", "tpl_a", "channel_id", "ch_a"),
                        obj("sent", "end_yes")),
                end("end_yes"), end("end_no")));
        String unrelated = publish(waitJourney(plain, null));

        List<String> stuck = new ArrayList<>();
        for (int i = 0; i < STUCK; i++) stuck.add(start(slow, judged, person(field, "in")));
        clock.advance(Duration.ofSeconds(1)); // 卡住的到期時間較早，排在前面
        List<String> normal = new ArrayList<>();
        for (int i = 0; i < NORMAL; i++) normal.add(start(plain, unrelated, person(field, "out")));
        clock.advance(Duration.ofHours(2));

        AutoCloseable lock = lockProfiles();
        try {
            for (int round = 0; round < MAX_ROUNDS && completed(normal) < NORMAL; round++) {
                advanceLoop.runOnce();
            }
            assertThat(completed(normal)).as(MAX_ROUNDS + " 輪內正常進度應全部走完").isEqualTo(NORMAL);
            for (String id : stuck) {
                assertThat(status(id)).as("逾時不可讓進度失敗").isEqualTo("WAITING");
                assertThat(currentNode(id)).isEqualTo("wait_1");
            }
        } finally {
            lock.close();
        }

        for (int round = 0; round < MAX_ROUNDS && completed(stuck) < STUCK; round++) {
            advanceLoop.runOnce();
        }
        advanceLoop.runOnce(); // 多跑一輪：不可重複發送
        for (String id : stuck) {
            assertThat(status(id)).isEqualTo("COMPLETED");
            assertThat(currentNode(id)).isEqualTo("end_yes");
            assertThat(jdbc.queryForObject(
                            "select count(*) from effect_outbox where enrollment_id = ?", Integer.class, id))
                    .as("恰好一則發送")
                    .isEqualTo(1);
        }
    }
}
