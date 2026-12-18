package com.cdp.acceptance.landinge2e;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/**
 * landing-e2e 驗收條件 2、3：同一個送件帳號用 examples/landing/dbt 專案（固定版本 dbt-postgres 容器）寫入，
 * 結果同純 SQL；再跑一次不重複建立。dbt 只有欄位級 INSERT 時能否寫入是需調查 2 的實測：
 * 失敗時由 worker 改兩段式（不放寬送件帳號權限），本測試的斷言不變。
 */
class DbtExampleAcceptanceTest extends LandingE2eBase {

    @Test
    void dbtProject_landsCustomerAndEvents_triggersScenarioOne_andResendDoesNotDuplicate() throws Exception {
        String sender = createSender();
        String email = "e2e-" + uniq() + "@example.com";
        String eventName = "order_" + uniq();
        String journeyId = createScenarioOneJourney(eventName);

        runDbt(sender, email, eventName);

        Map<String, Map<String, Object>> s = awaitComplete(sender, 2);
        assertThat(s.get("PROFILE").get("rejected")).isEqualTo(0L);
        assertThat(s.get("PROFILE").get("conflict")).isEqualTo(0L);
        assertThat(s.get("EVENT").get("rejected")).isEqualTo(0L);
        assertThat(s.get("EVENT").get("conflict")).isEqualTo(0L);
        assertThat(s.get("EVENT").get("applied")).isEqualTo(s.get("EVENT").get("total"));

        List<String> found = searchProfileIds(email);
        assertThat(found).hasSize(1);
        String profileId = found.get(0);
        assertThat(resultProfileIds(sender)).containsExactly(profileId);

        List<Map<String, Object>> events = coreEvents(sender);
        assertThat(events).hasSize(2);
        assertThat(events).allSatisfy(e -> {
            assertThat(e.get("name")).isEqualTo(eventName);
            assertThat(e.get("backfill")).isEqualTo(false);
        });
        assertThat(events.get(0).get("amount")).isEqualTo(new BigDecimal("300"));
        assertThat(events.get(1).get("amount")).isEqualTo(new BigDecimal("1580"));

        assertThat(awaitEnrollments(profileId, journeyId, 1)).containsExactly("WAITING");

        // 同一批重送（再跑一次 dbt）
        runDbt(sender, email, eventName);
        awaitComplete(sender, 2);
        Map<String, Map<String, Object>> after = summary(sender);
        assertThat(after.get("EVENT").get("rejected")).isEqualTo(0L);
        assertThat(after.get("PROFILE").get("rejected")).isEqualTo(0L);
        assertThat(after.get("PROFILE").get("conflict")).isEqualTo(0L);

        assertThat(searchProfileIds(email)).containsExactly(profileId);
        assertThat(resultProfileIds(sender)).containsExactly(profileId);
        assertThat(coreEvents(sender)).as("事件不重複").isEqualTo(events);
        dispatcher.runOnce();
        assertThat(enrollmentStatuses(profileId, journeyId)).as("旅程進度不重複").hasSize(1);
    }
}
