package com.cdp.audience;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.convert.DurationStyle;

/**
 * cdp.audience.* 的試算設定。空字串視為未設定（Makefile 會把沒寫在 .env 的變數 export 成空字串）。
 */
@ConfigurationProperties("cdp.audience")
public record AudienceProperties(String queryTimeout, String queryConcurrency) {

    private static final Duration DEFAULT_TIMEOUT = Duration.ofSeconds(10);
    private static final int DEFAULT_CONCURRENCY = 4;

    public AudienceProperties {
        parseTimeout(queryTimeout);
        parseConcurrency(queryConcurrency);
    }

    /** CDP_AUDIENCE_QUERY_TIMEOUT，預設 PT10S。 */
    public Duration timeout() {
        return parseTimeout(queryTimeout);
    }

    /** CDP_AUDIENCE_QUERY_CONCURRENCY，預設 4。 */
    public int concurrency() {
        return parseConcurrency(queryConcurrency);
    }

    private static Duration parseTimeout(String raw) {
        if (raw == null || raw.isBlank()) {
            return DEFAULT_TIMEOUT;
        }
        Duration value;
        try {
            value = DurationStyle.detectAndParse(raw.trim());
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException(
                    "cdp.audience.query-timeout (CDP_AUDIENCE_QUERY_TIMEOUT) is not a duration");
        }
        // statement_timeout 以毫秒計，0 代表不限時
        if (value.toMillis() < 1 || value.toMillis() > Integer.MAX_VALUE) {
            throw new IllegalArgumentException(
                    "cdp.audience.query-timeout (CDP_AUDIENCE_QUERY_TIMEOUT) is out of range");
        }
        return value;
    }

    private static int parseConcurrency(String raw) {
        if (raw == null || raw.isBlank()) {
            return DEFAULT_CONCURRENCY;
        }
        int value;
        try {
            value = Integer.parseInt(raw.trim());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(
                    "cdp.audience.query-concurrency (CDP_AUDIENCE_QUERY_CONCURRENCY) is not an integer");
        }
        if (value < 1) {
            throw new IllegalArgumentException(
                    "cdp.audience.query-concurrency (CDP_AUDIENCE_QUERY_CONCURRENCY) must be positive");
        }
        return value;
    }
}
