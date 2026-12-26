package com.cdp.audience;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.convert.DurationStyle;

/** cdp.audience.* 中「進入受眾就觸發」的設定。空字串視為未設定（同 {@link AudienceProperties}）。 */
@ConfigurationProperties("cdp.audience")
public record AudienceEntryProperties(String scanInterval, String scanTimeout, String entryHoldThreshold) {

    private static final Duration DEFAULT_INTERVAL = Duration.ofMinutes(5);
    private static final Duration DEFAULT_TIMEOUT = Duration.ofSeconds(60);
    private static final int DEFAULT_THRESHOLD = 1000;

    public AudienceEntryProperties {
        duration(scanInterval, DEFAULT_INTERVAL, "CDP_AUDIENCE_SCAN_INTERVAL");
        duration(scanTimeout, DEFAULT_TIMEOUT, "CDP_AUDIENCE_SCAN_TIMEOUT");
        positive(entryHoldThreshold);
    }

    /** 每個入口多久重算一次，預設 PT5M。 */
    public Duration interval() {
        return duration(scanInterval, DEFAULT_INTERVAL, "CDP_AUDIENCE_SCAN_INTERVAL");
    }

    /** 重算與記「已在內」的查詢逾時，預設 PT60S。 */
    public Duration timeout() {
        return duration(scanTimeout, DEFAULT_TIMEOUT, "CDP_AUDIENCE_SCAN_TIMEOUT");
    }

    /** 單次重算新進超過這個人數就暫停（D-108），預設 1000。 */
    public int threshold() {
        return positive(entryHoldThreshold);
    }

    private static Duration duration(String raw, Duration fallback, String variable) {
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        Duration value;
        try {
            value = DurationStyle.detectAndParse(raw.trim());
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException(variable + " is not a duration");
        }
        // statement_timeout 以毫秒計，0 代表不限時
        if (value.toMillis() < 1 || value.toMillis() > Integer.MAX_VALUE) {
            throw new IllegalArgumentException(variable + " is out of range");
        }
        return value;
    }

    private static int positive(String raw) {
        if (raw == null || raw.isBlank()) {
            return DEFAULT_THRESHOLD;
        }
        int value;
        try {
            value = Integer.parseInt(raw.trim());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("CDP_AUDIENCE_ENTRY_HOLD_THRESHOLD is not an integer");
        }
        if (value < 1) {
            throw new IllegalArgumentException("CDP_AUDIENCE_ENTRY_HOLD_THRESHOLD must be positive");
        }
        return value;
    }
}
