package com.cdp.acceptance.landingretryapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.junit.jupiter.api.Test;

/**
 * landing-retry-api 驗收：契約 landing.md §3、§4；等客戶（attempts）與處理失敗（failures）分開計。
 * MAX_ATTEMPTS = 3、RETRY_INTERVAL = 0、輪詢 0.2 秒，等幾秒 attempts 就遠超過 3。
 */
class RetryAfterWaitAcceptanceTest extends RetryBase {

    /** 等到事件列的 attempts 已大於上限，仍是 PENDING（等客戶不算失敗）。 */
    private void awaitWaitedBeyondMax(String sender, long seq) throws Exception {
        await("attempts > MAX_ATTEMPTS while waiting", () -> {
            Map<String, Object> r = result(sender, seq);
            return r != null && "PENDING".equals(r.get("status")) && ((Number) r.get("attempts")).intValue() > MAX_ATTEMPTS
                    ? r : null;
        });
    }

    @Test
    void waitedBeyondMax_thenOneTransientError_staysPending_thenApplied() throws Exception {
        String sender = createSender();
        String email = "wait-" + uniq() + "@example.com";
        Fault fault = installFault(sender, 1);

        long seq = sendEvent(sender, "b", "W-1", email);
        awaitWaitedBeyondMax(sender, seq);
        assertThat(failures(seq)).as("等客戶不算失敗").isZero();

        fault.enable();
        createCoreProfile(email);
        Map<String, Object> r = awaitFinal(sender, seq);

        assertThat(r.get("status")).as("等待次數已超過上限，一次暫時錯誤不可放棄").isEqualTo("APPLIED");
        assertThat(r.get("reason")).isNull();
        assertThat(r.get("event_id")).isNotNull();
        assertThat(fault.calls()).as("一次失敗＋一次成功").isEqualTo(2);
        assertThat(coreEventCount(sender)).isEqualTo(1);
        assertThat(((Number) r.get("attempts")).intValue()).as("attempts 照舊含等待與失敗").isGreaterThan(MAX_ATTEMPTS);
    }

    @Test
    void waitedBeyondMax_thenConsecutiveFailuresReachMax_isProcessingFailed() throws Exception {
        String sender = createSender();
        String email = "fail-" + uniq() + "@example.com";
        Fault fault = installFault(sender, 1000);

        long seq = sendEvent(sender, "b", "F-1", email);
        awaitWaitedBeyondMax(sender, seq);

        fault.enable();
        createCoreProfile(email);
        Map<String, Object> r = awaitFinal(sender, seq);

        assertThat(r.get("status")).isEqualTo("REJECTED");
        assertThat(r.get("reason")).isEqualTo("PROCESSING_FAILED");
        assertThat(r.get("event_id")).isNull();
        assertThat(failures(seq)).as("連續失敗恰好 CDP_LANDING_MAX_ATTEMPTS 次").isEqualTo(MAX_ATTEMPTS);
        assertThat(fault.calls()).as("達上限就停，不再多試").isEqualTo(MAX_ATTEMPTS);
        assertThat(coreEventCount(sender)).isZero();
    }

    @Test
    void failuresAreBelowMax_thenSucceeds_applied() throws Exception {
        String sender = createSender();
        String email = "two-" + uniq() + "@example.com";
        Fault fault = installFault(sender, MAX_ATTEMPTS - 1);
        createCoreProfile(email);
        fault.enable();

        long seq = sendEvent(sender, "b", "T-1", email);
        Map<String, Object> r = awaitFinal(sender, seq);

        assertThat(r.get("status")).isEqualTo("APPLIED");
        assertThat(fault.calls()).isEqualTo(MAX_ATTEMPTS);
    }

    @Test
    void legacyPendingRow_withAttemptsAlreadyAboveMax_stillGetsFullRetries() throws Exception {
        // 模擬升級前：等客戶期間 attempts 已累積到 10，failures 沒有值可回填（預設 0）
        String sender = createSender();
        String email = "legacy-" + uniq() + "@example.com";
        Fault fault = installFault(sender, MAX_ATTEMPTS - 1);
        createCoreProfile(email);
        fault.enable();

        jdbc.update(
                "INSERT INTO landing.event_import (batch_id, source_id, external_key, name, occurred_at, identifiers,"
                        + " attempts) VALUES ('b', ?, 'L-1', ?, now() - interval '1 minute', ?::jsonb, 10)",
                sender, "evt_" + uniq(), json(java.util.List.of(ident("EMAIL", email))));
        long seq = jdbc.queryForObject("select max(seq) from landing.event_import where source_id = ?", Long.class, sender);
        assertThat(failures(seq)).as("升級前的列 failures 從 0 起算").isZero();
        assertThat(attempts(seq)).isGreaterThanOrEqualTo(10);

        Map<String, Object> r = awaitFinal(sender, seq);

        assertThat(r.get("status")).as("attempts 已大於上限仍有完整重試次數").isEqualTo("APPLIED");
        assertThat(fault.calls()).isEqualTo(MAX_ATTEMPTS);
    }
}
