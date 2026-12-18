package com.cdp.acceptance.landingretryapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** landing-retry-api 驗收：等滿 CDP_LANDING_PROFILE_WAIT 仍認不到客戶 → REJECTED / PROFILE_NOT_FOUND（等待次數不影響）。 */
@TestPropertySource(properties = "cdp.landing.profile-wait=PT15S")
class RetryWaitExpiryAcceptanceTest extends RetryBase {

    @Test
    void waitingBeyondMaxAttempts_endsAsProfileNotFound_notProcessingFailed() throws Exception {
        String sender = createSender();
        long seq = sendEvent(sender, "b", "E-1", "ghost-" + uniq() + "@example.com");

        // 先等到等待次數已超過上限且仍在等（狀態條件，不是固定秒數）；15 秒的等待期給慢速 CI 留餘裕
        await("attempts > MAX_ATTEMPTS while waiting", () -> {
            Map<String, Object> p = result(sender, seq);
            return p != null && "PENDING".equals(p.get("status")) && ((Number) p.get("attempts")).intValue() > MAX_ATTEMPTS
                    ? p : null;
        });
        Map<String, Object> r = awaitFinal(sender, seq);

        assertThat(r.get("status")).isEqualTo("REJECTED");
        assertThat(r.get("reason")).isEqualTo("PROFILE_NOT_FOUND");
        assertThat(r.get("event_id")).isNull();
        assertThat(((Number) r.get("attempts")).intValue()).as("等待期間 attempts 超過上限").isGreaterThan(MAX_ATTEMPTS);
        assertThat(failures(seq)).as("等客戶不算失敗").isZero();
        assertThat(coreEventCount(sender)).isZero();
    }
}
