package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.Statement;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.test.context.TestPropertySource;

/** 一批建立都逾時，建立要在 CDP_LOOP_MAX_DRAIN（設 3 秒）左右收手，其他入口照樣重算（驗收條件 7）。 */
@TestPropertySource(properties = "cdp.loop.max-drain=PT3S")
@Timeout(value = 120, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class SlowCreationAcceptanceTest extends EntryEngineBase {

    /** 鎖 event 表：只有看行為的受眾會逾時，看屬性的入口重算不受影響。 */
    private AutoCloseable lockEvents() throws Exception {
        Connection c = jdbc.getDataSource().getConnection();
        c.setAutoCommit(false);
        try (Statement st = c.createStatement()) {
            st.execute("set local lock_timeout = '10s'");
            st.execute("lock table event in access exclusive mode");
        }
        return () -> {
            try {
                c.rollback();
                c.setAutoCommit(true);
            } finally {
                c.close();
            }
        };
    }

    @Test
    void aBatchOfTimingOutCreations_doesNotHoldUpOtherEntries() throws Exception {
        String bought = "evt_beh_" + uniq();
        DictionarySetup.enableEvent(port, bought);
        String slow = audience(audienceDef(
                obj("type", "behavior", "event", bought, "occurrence", "COUNT", "operator", "GTE", "value", 1)));
        String entrySegment = fieldAudience();
        String slowJourney = publishEntry(def(obj(), start("asrc_1"), entry("asrc_1", entrySegment, "cond_1"),
                node("cond_1", "ConditionNode", obj("condition", segment(slow, true)),
                        obj("yes", "end_1", "no", "end_2")),
                end("end_1"), end("end_2")));
        String otherField = newProfileField("STRING");
        String otherJourney = publishEntry(entryJourney(audience(audienceDef(attr(otherField, "EQ", "y")))));
        List<String> people = members(10);
        scan();
        release(actor("ADMIN"), onlyHold(slowJourney).path("hold_id").asString(), 10);
        String other = person(otherField, "y");

        try (AutoCloseable lock = lockEvents()) {
            long started = System.nanoTime();
            CompletableFuture.runAsync(this::runOnce).get(60, TimeUnit.SECONDS);
            assertThat(Duration.ofNanos(System.nanoTime() - started))
                    .as("10 筆各逾時 2 秒，不可整批做完才返回")
                    .isLessThan(Duration.ofSeconds(14));

            clock.advance(ONE_SCAN);
            CompletableFuture.runAsync(this::runOnce).get(60, TimeUnit.SECONDS);
            assertThat(jdbc.queryForObject(
                            "select count(*) from audience_watch_member where journey_id = ? and profile_id = ?"
                                    + " and is_member",
                            Integer.class,
                            otherJourney,
                            other))
                    .as("其他入口仍會重算")
                    .isEqualTo(1);
            assertThat(count(slowJourney)).isZero();
        }

        for (int i = 0; i < 20 && (count(slowJourney) < 10 || count(otherJourney) < 1); i++) {
            clock.advance(Duration.ofDays(1));
            settle();
        }
        assertEnrolledOnce(slowJourney, people);
        assertEnrolledOnce(otherJourney, List.of(other));
        assertThat(jdbc.queryForObject(
                        "select count(*) from enrollment_record where journey_id = ? and status = 'FAILED'",
                        Integer.class,
                        slowJourney))
                .as("逾時是暫時的")
                .isZero();
    }
}
