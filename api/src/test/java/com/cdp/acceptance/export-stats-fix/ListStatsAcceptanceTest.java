package com.cdp.acceptance.exportstatsfix;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.ConfigurableApplicationContext;

/** 驗收 1、5：做好就更新統計；製作失敗不更新；兩個執行個體同時製作不互等。 */
@ExtendWith(OutputCaptureExtension.class)
class ListStatsAcceptanceTest extends StatsBase {

    @Test
    void readyList_hasUpToDateStatistics_withoutWaitingForAutoAnalyze() throws Exception {
        assertThat(estimatedMemberRows()).as("清空後還沒有任何統計").isNotPositive();
        assertReadyListUpdatesStats(200);
        // 第二份做好後，統計涵蓋兩份
        assertReadyListUpdatesStats(300);
        assertThat(estimatedMemberRows()).isEqualTo(500);
    }

    @Test
    void failedProduction_doesNotUpdateStatistics() throws Exception {
        long before = analyzeCount();

        // 永久性錯誤：立刻 FAILED
        String permanent = pendingList(3);
        injectFault("audience_export_member", "insert", "23514");
        runLoop();
        assertThat(status(permanent)).isEqualTo("FAILED");
        dropInjectedTriggers();

        // 暫時性錯誤：三次都沒成功
        String temporary = pendingList(3);
        injectFault("audience_export_member", "insert", "40001");
        for (int i = 0; i < 3; i++) runLoop();
        assertThat(status(temporary)).isEqualTo("FAILED");
        assertThat(attempts(temporary)).isEqualTo(3);
        dropInjectedTriggers();

        // 次數用完、上次做到一半服務停掉
        String stopped = pendingList(3);
        jdbc.update("update audience_export set attempts = 3 where export_id = ?", stopped);
        runLoop();
        assertThat(status(stopped)).isEqualTo("FAILED");

        assertThat(analyzeCount()).as("製作失敗不更新統計").isEqualTo(before);
        assertReadyListUpdatesStats(3);
    }

    @Test
    void twoInstances_producingAtTheSameTime_doNotWaitForEachOther(CapturedOutput output) throws Exception {
        try (ConfigurableApplicationContext other = secondInstance()) {
            String first = pendingList(2_000);
            String second = pendingList(3_000);
            long before = analyzeCount();
            CompletableFuture<Void> here;
            CompletableFuture<Void> there;
            try (Held held = blockProduction()) {
                here = background(this::runLoop);
                there = background(() -> runLoopOn(other));
                await("both instances producing", () -> count(
                        "select count(*) from pg_stat_activity where datname = current_database()"
                                + " and wait_event_type = 'Lock'") >= 2);
            }
            here.get(40, TimeUnit.SECONDS);
            there.get(40, TimeUnit.SECONDS);
            for (String id : new String[] {first, second}) {
                assertThat(status(id)).isEqualTo("READY");
                assertThat(attempts(id)).isEqualTo(1);
                assertThat(warnLines(output.getAll(), id)).isEmpty();
            }
            await("audience_export_member analyzed", () -> analyzeCount() > before);
            await("statistics cover both lists", () -> estimatedMemberRows() == 5_000);
        }
    }
}
