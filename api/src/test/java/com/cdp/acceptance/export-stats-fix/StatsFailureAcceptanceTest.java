package com.cdp.acceptance.exportstatsfix;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.util.List;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.test.context.TestPropertySource;

/**
 * 驗收 2、5：更新統計失敗或逾時，名單仍是 READY、照常可用，一筆不含個資的警告。
 *
 * <p>兩種故障都在資料庫層造：逾時＝別的連線拿住跟 ANALYZE 互斥（跟寫入、讀取不互斥）的表鎖；
 * 失敗＝只有 ANALYZE 會計算的擴充統計，運算時丟錯（訊息帶會員編號，用來檢查 log 不外洩）。
 */
@TestPropertySource(properties = "cdp.export.timeout=PT5S")
@ExtendWith(OutputCaptureExtension.class)
@Timeout(value = 180, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class StatsFailureAcceptanceTest extends StatsBase {

    @AfterEach
    void dropBrokenStatistics() {
        jdbc.execute("drop statistics if exists qa_analyze_fault");
    }

    private record Pending(String id, String member, String profile) {}

    private Pending pending() throws Exception {
        String g = "g" + uniq();
        String member = "secret-member-" + uniq();
        String profile = person(g, obj(), ident("MEMBER_ID", member));
        return new Pending(create(audienceOf(g), List.of("MEMBER_ID"), List.of()), member, profile);
    }

    /** 名單照樣可以下載、放到出件區；每份一筆警告，log 沒有名單內容。 */
    private void assertUsableAndWarnedOnce(CapturedOutput output, Pending... lists) throws Exception {
        String reader = createReader();
        for (Pending list : lists) {
            assertThat(status(list.id())).isEqualTo("READY");
            assertThat(export(list.id()).path("failure").isNull()).isTrue();
            assertThat(attempts(list.id())).isEqualTo(1);
            assertThat(members(list.id())).isEqualTo(1);
        }
        for (Pending list : lists) {
            assertThat(warnLines(output.getAll(), list.id())).as("警告：" + list.id()).hasSize(1);
            assertThat(output.getAll()).doesNotContain(list.member(), list.profile());
        }
        for (Pending list : lists) {
            assertThat(csv(list.id())).contains(list.member());
            share(list.id(), reader);
            try (Connection c = connect(reader)) {
                assertThat(readIds(c, "list_id = '" + list.id() + "'")).containsExactly(list.member());
            }
        }
    }

    @Test
    void statisticsUpdateTimesOut_listsAreStillReady(CapturedOutput output) throws Exception {
        Pending first = pending();
        Pending second = pending();
        long before = analyzeCount();
        try (AutoCloseable held = blockStatisticsUpdate()) {
            // 鎖一直不放：能跑完代表更新統計有時間上限，而且第二份照常製作
            background(this::runLoop).get(75, TimeUnit.SECONDS);
            assertThat(analyzeCount()).as("情境：統計沒更新成功").isEqualTo(before);
            assertUsableAndWarnedOnce(output, first, second);
        }
        // 鎖放掉後照常
        assertReadyListUpdatesStats(3);
    }

    @Test
    void statisticsUpdateFails_listsAreStillReady(CapturedOutput output) throws Exception {
        jdbc.execute("create or replace function qa_analyze_boom(v jsonb) returns int language plpgsql immutable"
                + " as $$ begin raise exception using errcode = '22012',"
                + " message = 'qa analyze fault ' || v::text; end $$");
        jdbc.execute("create statistics qa_analyze_fault on (qa_analyze_boom(identifiers))"
                + " from audience_export_member");
        Pending first = pending();
        Pending second = pending();
        long before = analyzeCount();

        runLoop();

        assertThatThrownBy(() -> jdbc.execute("analyze audience_export_member"))
                .as("情境：有資料時 ANALYZE 會失敗").hasStackTraceContaining("qa analyze fault");
        assertThat(analyzeCount()).isEqualTo(before);
        assertUsableAndWarnedOnce(output, first, second);
    }

    @Test
    void productionTimesOut_doesNotUpdateStatistics() throws Exception {
        String id = pendingList(3);
        long before = analyzeCount();
        try (Held held = blockProduction()) {
            background(this::runLoop).get(40, TimeUnit.SECONDS);
        }
        assertThat(status(id)).isEqualTo("FAILED");
        assertThat(analyzeCount()).as("製作逾時不更新統計").isEqualTo(before);
        assertReadyListUpdatesStats(3);
    }
}
