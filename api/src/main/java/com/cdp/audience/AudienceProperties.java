package com.cdp.audience;

import java.time.Duration;
import java.util.regex.Pattern;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.convert.DurationStyle;

/**
 * cdp.audience.* 的試算設定。空字串視為未設定（Makefile 會把沒寫在 .env 的變數 export 成空字串）。
 */
@ConfigurationProperties("cdp.audience")
public record AudienceProperties(String queryTimeout, String queryConcurrency, String estimateTimeout) {

    private static final Duration DEFAULT_TIMEOUT = Duration.ofSeconds(10);
    private static final Duration DEFAULT_ESTIMATE_TIMEOUT = Duration.ofSeconds(45);
    private static final int DEFAULT_CONCURRENCY = 4;
    private static final Pattern BARE_NUMBER = Pattern.compile("[+-]?[0-9]+");

    public AudienceProperties {
        parseTimeout(queryTimeout);
        parseConcurrency(queryConcurrency);
        parseEstimateTimeout(estimateTimeout);
    }

    /** CDP_AUDIENCE_QUERY_TIMEOUT，預設 PT10S。 */
    public Duration timeout() {
        return parseTimeout(queryTimeout);
    }

    /** CDP_AUDIENCE_ESTIMATE_TIMEOUT，預設 PT45S；只給唯讀試算的單次查詢。不跟 {@link #timeout()} 比大小。 */
    public Duration estimate() {
        return parseEstimateTimeout(estimateTimeout);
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

    private static Duration parseEstimateTimeout(String raw) {
        if (raw == null || raw.isBlank()) {
            return DEFAULT_ESTIMATE_TIMEOUT;
        }
        // 沒帶單位的數字會被當成毫秒：45 會靜默變成 45 毫秒
        if (BARE_NUMBER.matcher(raw.trim()).matches()) {
            throw new IllegalArgumentException(
                    "CDP_AUDIENCE_ESTIMATE_TIMEOUT is not a duration (a unit is required)");
        }
        Duration value;
        try {
            value = DurationStyle.detectAndParse(raw.trim());
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("CDP_AUDIENCE_ESTIMATE_TIMEOUT is not a duration");
        }
        if (value.compareTo(Duration.ofMillis(1)) < 0
                || value.compareTo(Duration.ofMillis(Integer.MAX_VALUE)) > 0) {
            throw new IllegalArgumentException("CDP_AUDIENCE_ESTIMATE_TIMEOUT is out of range");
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
