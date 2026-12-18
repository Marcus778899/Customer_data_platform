package com.cdp.acceptance.landinge2e;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/**
 * landing-e2e 驗收條件 1、3：以 tools/landing 同效果的送件帳號，用 examples/landing/sql 的純 SQL 寫入客戶與事件，
 * batch_summary 完成，客戶 API 與軌跡 API 幾秒內看得到，縮減版場景一被觸發；同一批重送不重複建立。
 */
class SqlExamplesAcceptanceTest extends LandingE2eBase {

    @Test
    void sqlExamples_landCustomerAndEvents_andTriggerScenarioOne() throws Exception {
        String sender = createSender();
        String email = "e2e-" + uniq() + "@example.com";
        String eventName = "order_" + uniq();
        String journeyId = createScenarioOneJourney(eventName);

        List<String> ran = runSqlExamples(sender, email, eventName);
        assertThat(ran).isNotEmpty();

        Map<String, Map<String, Object>> s = awaitComplete(sender, 2);
        assertThat(s.get("PROFILE").get("rejected")).isEqualTo(0L);
        assertThat(s.get("PROFILE").get("conflict")).isEqualTo(0L);
        assertThat(s.get("PROFILE").get("applied")).isEqualTo(s.get("PROFILE").get("total"));
        assertThat(s.get("EVENT").get("rejected")).isEqualTo(0L);
        assertThat(s.get("EVENT").get("conflict")).isEqualTo(0L);
        assertThat(s.get("EVENT").get("applied")).isEqualTo(s.get("EVENT").get("total"));

        // 客戶頁：以 email 找得到恰好一位客戶，且就是結果 view 回報的 profile_id
        List<String> found = searchProfileIds(email);
        assertThat(found).hasSize(1);
        assertThat(resultProfileIds(sender)).containsExactly(found.get(0));
        // profiles.md：EMAIL 識別碼在回應中遮罩（masked=true），不回明文
        var detail = profile(found.get(0));
        assertThat(detail.path("profile_id").asString()).isEqualTo(found.get(0));
        assertThat(detail.path("identifiers")).hasSize(1);
        assertThat(detail.path("identifiers").get(0).path("type").asString()).isEqualTo("EMAIL");
        assertThat(detail.path("identifiers").get(0).path("masked").asBoolean()).isTrue();

        // 事件已落地：兩筆（金額 1580、300），都不是回填
        List<Map<String, Object>> events = coreEvents(sender);
        assertThat(events).hasSize(2);
        assertThat(events).allSatisfy(e -> {
            assertThat(e.get("name")).isEqualTo(eventName);
            assertThat(e.get("backfill")).isEqualTo(false);
        });
        assertThat(events.get(0).get("amount")).isEqualTo(new BigDecimal("300"));
        assertThat(events.get(1).get("amount")).isEqualTo(new BigDecimal("1580"));

        // 軌跡頁：金額 > 500 的事件觸發 1 筆旅程進度，300 的不觸發
        List<String> statuses = awaitEnrollments(found.get(0), journeyId, 1);
        assertThat(statuses).containsExactly("WAITING");
        dispatcher.runOnce();
        assertThat(enrollmentStatuses(found.get(0), journeyId)).containsExactly("WAITING");
    }

    @Test
    void sqlExamples_resendSameBatch_doesNotDuplicate() throws Exception {
        String sender = createSender();
        String email = "e2e-" + uniq() + "@example.com";
        String eventName = "order_" + uniq();
        String journeyId = createScenarioOneJourney(eventName);

        runSqlExamples(sender, email, eventName);
        Map<String, Map<String, Object>> first = awaitComplete(sender, 2);
        String profileId = searchProfileIds(email).get(0);
        awaitEnrollments(profileId, journeyId, 1);
        List<Map<String, Object>> eventsBefore = coreEvents(sender);
        assertThat(eventsBefore).hasSize(2);
        long firstEventRows = (Long) first.get("EVENT").get("total");

        // 同一批原樣再送一次
        runSqlExamples(sender, email, eventName);
        Map<String, Map<String, Object>> second = awaitComplete(sender, firstEventRows * 2);

        assertThat(second.get("EVENT").get("duplicate")).as("重送的事件列都是 DUPLICATE").isEqualTo(firstEventRows);
        assertThat(second.get("EVENT").get("rejected")).isEqualTo(0L);
        assertThat(second.get("PROFILE").get("rejected")).isEqualTo(0L);
        assertThat(second.get("PROFILE").get("conflict")).isEqualTo(0L);

        assertThat(searchProfileIds(email)).as("不建新客戶").containsExactly(profileId);
        assertThat(resultProfileIds(sender)).containsExactly(profileId);
        assertThat(coreEvents(sender)).as("事件不重複").isEqualTo(eventsBefore);
        dispatcher.runOnce();
        assertThat(enrollmentStatuses(profileId, journeyId)).as("旅程進度不重複").hasSize(1);
    }
}
