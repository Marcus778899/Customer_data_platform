// 目錄是 audience-integration，package 沿用 journeyaudienceapi：重用 package-private 的驗收共用（重算由 runOnce() 驅動、時鐘可調）。
package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import com.cdp.acceptance.engine.EngineTestSupport;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

/** audience-integration 共用：以訂單事件組出行為受眾。受眾入口暫停門檻 = 3（EntryEngineBase）。 */
abstract class AudienceIntegrationBase extends EntryEngineBase {

    /** 啟用一個新的訂單事件與數字屬性 amount，回傳事件代碼。 */
    protected String newPurchaseEvent() throws Exception {
        String event = "buy_" + uniq();
        DictionarySetup.enableField(port, event, "amount", "NUMBER", "PUBLIC");
        return event;
    }

    protected void purchase(String event, String profileId, int amount, Instant at) throws Exception {
        Map<String, Object> e = obj(
                "event_id", EngineTestSupport.ulid(),
                "source_type", "CUSTOMER_BEHAVIOR",
                "source_id", "web-sdk@2.1.0",
                "name", event,
                "occurred_at", at.toString(),
                "identity", obj("profile_id", profileId),
                "properties", obj("amount", amount));
        Resp r = AuthHttp.bearer(
                port, "POST", "/api/v1/events", AuthHttp.INGEST_KEY, JSON.writeValueAsString(e));
        assertThat(r.status()).as(r.body()).isEqualTo(202);
    }

    /** 派發到沒有待處理的事件，再推進一輪。 */
    protected void dispatchAll() {
        int rounds = 0;
        while (dispatcher.runOnce() > 0 && ++rounds < 100) {
            // 繼續
        }
        advanceLoop.runOnce();
    }

    protected static Map<String, Object> totalAtLeast(String event, int amount) {
        return obj(
                "type", "behavior", "event", event, "occurrence", "AGGREGATE",
                "aggregation", obj("function", "SUM", "field", "properties.amount"),
                "operator", "GTE", "value", amount,
                "time_window", obj("kind", "RELATIVE", "last", "P365D"));
    }

    protected List<String> enrolled(String journeyId) {
        return jdbc.queryForList(
                "select profile_id from enrollment_record where journey_id = ?", String.class, journeyId);
    }
}
