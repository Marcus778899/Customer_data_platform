package com.cdp.acceptance.exportstatsfix;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.test.context.TestPropertySource;

/** 驗收 5：人數超過上限（1,000,000）時不更新統計。 */
@TestPropertySource(properties = "cdp.export.timeout=PT20M")
class OverLimitStatsAcceptanceTest extends StatsBase {

    @Test
    @Timeout(value = 20, unit = TimeUnit.MINUTES, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
    void tooManyRows_doesNotUpdateStatistics() throws Exception {
        String id = pendingList(1_000_001);
        long before = analyzeCount();

        runLoop();

        assertThat(export(id).path("failure").asString()).isEqualTo("TOO_MANY_ROWS");
        assertThat(analyzeCount()).as("超過上限不更新統計").isEqualTo(before);
        jdbc.execute("truncate table profile_identifier, profile cascade");
        assertReadyListUpdatesStats(3);
    }
}
