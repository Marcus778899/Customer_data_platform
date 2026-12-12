package com.cdp.landing;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * cdp.landing.*：收件區取件與保留（docs/design/landing.md「設定」）。啟動驗證在建構子做：訊息只寫設定名稱、不帶值。
 *
 * @param pollInterval 取件間隔（CDP_LANDING_POLL_INTERVAL）
 * @param batchSize 每輪續做前的列數（CDP_LANDING_BATCH_SIZE）
 * @param retryInterval 事件列等客戶的再認間隔、處理錯誤的重試間隔（CDP_LANDING_RETRY_INTERVAL）
 * @param profileWait 事件列等客戶的總時間（CDP_LANDING_PROFILE_WAIT）
 * @param maxAttempts 處理錯誤的總嘗試次數（CDP_LANDING_MAX_ATTEMPTS）
 * @param retention APPLIED、DUPLICATE 列的保留期（CDP_LANDING_RETENTION）
 * @param failedRetention REJECTED、CONFLICT 列的保留期（CDP_LANDING_FAILED_RETENTION）
 */
@ConfigurationProperties("cdp.landing")
public record LandingProperties(
        Duration pollInterval,
        int batchSize,
        Duration retryInterval,
        Duration profileWait,
        int maxAttempts,
        Duration retention,
        Duration failedRetention) {

    public LandingProperties {
        positive(pollInterval, "poll-interval");
        positive(profileWait, "profile-wait");
        positive(retention, "retention");
        positive(failedRetention, "failed-retention");
        if (retryInterval == null || retryInterval.isNegative()) {
            throw new IllegalArgumentException("cdp.landing.retry-interval must be set and not negative");
        }
        if (batchSize < 1) {
            throw new IllegalArgumentException("cdp.landing.batch-size must be at least 1");
        }
        if (maxAttempts < 1) {
            throw new IllegalArgumentException("cdp.landing.max-attempts must be at least 1");
        }
    }

    private static void positive(Duration value, String name) {
        if (value == null || value.isZero() || value.isNegative()) {
            throw new IllegalArgumentException("cdp.landing." + name + " must be set and positive");
        }
    }
}
