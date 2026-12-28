package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.test.context.TestPropertySource;

/** CDP_LOOP_MAX_DRAIN 在批次中也生效，且每輪至少處理一筆（docs/design/audience.md advance-retry-fix (1)、(5)）。 */
@TestPropertySource(properties = "cdp.loop.max-drain=PT0.000001S")
@Timeout(value = 90, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class TinyDrainAcceptanceTest extends EntryEngineBase {

    @Test
    void entryLoop_stopsAtTheTimeLimit_butAlwaysMakesProgress() throws Exception {
        String journey = publishEntry(entryJourney(fieldAudience()));
        List<String> people = members(3);
        clock.advance(ONE_SCAN);

        runOnce();
        assertThat(count(journey)).as("超過時間上限就收手，但至少建一筆").isBetween(1, 2);

        for (int i = 0; i < 6 && count(journey) < 3; i++) runOnce();
        assertEnrolledOnce(journey, people);
    }

    @Test
    void advanceLoop_checksTheTimeLimitInsideABatch() throws Exception {
        String ev = "evt_td_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        String journey = publishEntry(waitJourney(ev, null));
        List<String> ids = new ArrayList<>();
        for (int i = 0; i < 3; i++) {
            String p = outsider();
            ingest(ev, p);
            for (int n = 0; n < 5 && enrollments(journey, p).isEmpty(); n++) dispatcher.runOnce();
            ids.add(onlyEnrollment(journey, p));
        }
        clock.advance(Duration.ofHours(2));

        advanceLoop.tick();
        assertThat(ids.stream().filter(id -> "COMPLETED".equals(status(id))).count())
                .as("一批三筆不可整批做完")
                .isLessThan(3);

        for (int i = 0; i < 6; i++) advanceLoop.tick();
        for (String id : ids) assertThat(status(id)).isEqualTo("COMPLETED");
    }
}
