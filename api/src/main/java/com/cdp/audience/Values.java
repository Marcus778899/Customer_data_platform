package com.cdp.audience;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import tools.jackson.databind.JsonNode;

/** 條件值的解析（audience.md §3、§3.1）；不合格式一律回 null。 */
final class Values {

    static final int MAX_STRING = 200;
    private static final int MAX_DIGITS = 1000;
    private static final Pattern DATE = Pattern.compile("\\d{4}-\\d{2}-\\d{2}");
    private static final Pattern DATETIME =
            Pattern.compile("\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(:\\d{2}(\\.\\d{1,9})?)?(Z|[+-]\\d{2}:\\d{2})");
    private static final Pattern DURATION = Pattern.compile("P(\\d{1,4})D|PT(\\d{1,4})H");
    private static final Pattern NUMBER = Pattern.compile("-?\\d+(\\.\\d+)?([eE][+-]?\\d{1,4})?");

    private Values() {}

    /** 1–200 字、不含 NUL 與落單的代理字元（jsonb 存不下）。 */
    static String text(JsonNode v) {
        if (v == null || !v.isString()) {
            return null;
        }
        String s = v.asString();
        return !s.isEmpty() && s.codePointCount(0, s.length()) <= MAX_STRING && storable(s) ? s : null;
    }

    static boolean storable(String s) {
        return s.codePoints().noneMatch(c -> c == 0 || (c >= Character.MIN_SURROGATE && c <= Character.MAX_SURROGATE));
    }

    static BigDecimal number(JsonNode v) {
        if (v == null || !v.isNumber() || (v.isDouble() && !Double.isFinite(v.doubleValue()))) {
            return null;
        }
        return bounded(v.decimalValue());
    }

    /** ARRAY 元素比對用：value 是數字寫法才回數字。 */
    static BigDecimal numeric(String s) {
        return s.length() <= MAX_STRING && NUMBER.matcher(s).matches() ? bounded(new BigDecimal(s)) : null;
    }

    private static BigDecimal bounded(BigDecimal n) {
        return n.precision() <= MAX_DIGITS && Math.abs((long) n.scale()) <= MAX_DIGITS ? n : null;
    }

    static LocalDate date(JsonNode v) {
        String s = text(v);
        if (s == null || !DATE.matcher(s).matches()) {
            return null;
        }
        try {
            LocalDate d = LocalDate.parse(s);
            return d.getYear() >= 1 ? d : null;
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    static OffsetDateTime dateTime(JsonNode v) {
        String s = text(v);
        return s == null ? null : dateTime(s);
    }

    static OffsetDateTime dateTime(String s) {
        if (s.length() > 40 || !DATETIME.matcher(s).matches()) {
            return null;
        }
        try {
            OffsetDateTime t = OffsetDateTime.parse(s);
            return t.getYear() >= 1 ? t : null;
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    /** P&lt;n&gt;D（1–3650）；allowHours 時另收 PT&lt;n&gt;H（1–8760）。一天固定 24 小時。 */
    static Duration duration(String s, boolean allowHours) {
        if (s == null) {
            return null;
        }
        Matcher m = DURATION.matcher(s);
        if (!m.matches()) {
            return null;
        }
        boolean days = m.group(1) != null;
        int n = Integer.parseInt(days ? m.group(1) : m.group(2));
        if (n < 1 || n > (days ? 3650 : 8760) || (!days && !allowHours)) {
            return null;
        }
        return days ? Duration.ofDays(n) : Duration.ofHours(n);
    }

    static Duration duration(JsonNode v, boolean allowHours) {
        return duration(text(v), allowHours);
    }
}
