package com.cdp.field;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.convert.DurationStyle;

/** cdp.field.*。空字串視為未設定（Makefile 會把沒寫在 .env 的變數 export 成空字串）。 */
@ConfigurationProperties("cdp.field")
public record FieldProperties(String flushInterval) {

    private static final Duration DEFAULT = Duration.ofSeconds(5);

    public FieldProperties {
        interval(flushInterval);
    }

    /** 自動登記的寫入間隔（CDP_FIELD_FLUSH_INTERVAL，預設 PT5S）。 */
    public Duration interval() {
        return interval(flushInterval);
    }

    private static Duration interval(String raw) {
        if (raw == null || raw.isBlank()) {
            return DEFAULT;
        }
        Duration value;
        try {
            value = DurationStyle.detectAndParse(raw.trim());
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("cdp.field.flush-interval (CDP_FIELD_FLUSH_INTERVAL) is not a duration");
        }
        if (value.isZero() || value.isNegative()) {
            throw new IllegalArgumentException("cdp.field.flush-interval (CDP_FIELD_FLUSH_INTERVAL) must be positive");
        }
        return value;
    }
}
