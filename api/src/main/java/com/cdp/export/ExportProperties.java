package com.cdp.export;

import java.time.Duration;
import java.util.regex.Pattern;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.convert.DurationStyle;

/** cdp.export.*（export.md §5）。空字串視為未設定；超出範圍拒絕啟動，訊息帶變數名稱。期限只能比 D-104 短。 */
@ConfigurationProperties("cdp.export")
public record ExportProperties(String csvRetention, String retention, String timeout) {

    private static final String CSV = "CDP_EXPORT_CSV_RETENTION";
    private static final String KEEP = "CDP_EXPORT_RETENTION";
    private static final String TIMEOUT = "CDP_EXPORT_TIMEOUT";

    private static final Duration MAX_CSV = Duration.ofDays(7);
    private static final Duration MAX_KEEP = Duration.ofDays(180);
    private static final Duration MARGIN = Duration.ofDays(1);
    private static final Duration DEFAULT_TIMEOUT = Duration.ofMinutes(5);
    private static final Duration MAX_TIMEOUT = Duration.ofHours(1);
    private static final Duration MIN = Duration.ofSeconds(1);
    private static final Pattern BARE_NUMBER = Pattern.compile("[+-]?[0-9]+");

    public ExportProperties {
        Duration csv = within(csvRetention, MAX_CSV, MIN, MAX_CSV, CSV);
        within(retention, MAX_KEEP, csv.plus(MARGIN), MAX_KEEP, KEEP);
        within(timeout, DEFAULT_TIMEOUT, MIN, MAX_TIMEOUT, TIMEOUT);
    }

    /** CSV 可下載多久，預設 P7D。 */
    public Duration csvKeep() {
        return within(csvRetention, MAX_CSV, MIN, MAX_CSV, CSV);
    }

    /** 名單快照保留多久，預設 P180D。 */
    public Duration keep() {
        return within(retention, MAX_KEEP, MIN, MAX_KEEP, KEEP);
    }

    /** 一份名單最多算多久，預設 PT5M。 */
    public Duration productionTimeout() {
        return within(timeout, DEFAULT_TIMEOUT, MIN, MAX_TIMEOUT, TIMEOUT);
    }

    private static Duration within(String raw, Duration fallback, Duration min, Duration max, String variable) {
        Duration value = fallback;
        if (raw != null && !raw.isBlank()) {
            // Spring 會把沒帶單位的數字當毫秒：604800 會靜默變成 10 分鐘
            if (BARE_NUMBER.matcher(raw.trim()).matches()) {
                throw new IllegalArgumentException(variable + " is not a duration (a unit is required)");
            }
            try {
                value = DurationStyle.detectAndParse(raw.trim());
            } catch (IllegalArgumentException e) {
                throw new IllegalArgumentException(variable + " is not a duration");
            }
        }
        if (value.compareTo(min) < 0 || value.compareTo(max) > 0) {
            throw new IllegalArgumentException(variable + " is out of range (" + min + " to " + max + ")");
        }
        return value;
    }
}
