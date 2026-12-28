package com.cdp.suppression;

/**
 * 「怎樣算被封鎖」與退訂值比對的 SQL（suppression.md §1、§5；設計做法 #1、#2）。
 *
 * <p>「被封鎖」有三份寫法，改定義要一起改：{@link #suppressedProfileIds}、{@link #suppressedAmong}、
 * view {@code outbound.list_member}（V22__outbound.sql，改要另開 migration）。
 */
public final class SuppressionSql {

    /** 同 Java {@code String.strip()} 會去掉的空白（加上不換行空格）。 */
    private static final String WHITESPACE =
            "E' \\t\\n\\r\\f\\u000B\\u001C\\u001D\\u001E\\u001F\\u1680\\u2000\\u2001\\u2002\\u2003\\u2004\\u2005"
                    + "\\u2006\\u2008\\u2009\\u200A\\u2028\\u2029\\u205F\\u3000\\u00A0'";

    private SuppressionSql() {}

    /**
     * 目前被封鎖的客戶（欄名 profile_id）：可接在 {@code in (…)} 或 {@code not exists} 的子查詢。
     * 另有 {@link #suppressedAmong} 與 view {@code outbound.list_member}，要一起改。
     */
    public static String suppressedProfileIds() {
        return "select s.target_value as profile_id from suppression s"
                + " where s.target_type = 'PROFILE' and s.lifted_at is null"
                + " union select i.profile_id from suppression s join profile_identifier i"
                + " on i.id_type = s.target_type and i.id_value = s.target_value where s.lifted_at is null";
    }

    /**
     * {@code candidates}（有 profile_id 欄的資料表或 CTE）裡目前被封鎖的客戶，判斷同 {@link #suppressedProfileIds}。
     * 從這批客戶往封鎖名單查，成本跟這批的大小走；分頁讀大名單時用，避免每頁都算完整份封鎖名單。
     */
    public static String suppressedAmong(String candidates) {
        return "select c.profile_id from " + candidates + " c join suppression s"
                + " on s.target_type = 'PROFILE' and s.target_value = c.profile_id and s.lifted_at is null"
                + " union select c.profile_id from " + candidates + " c"
                + " join profile_identifier i on i.profile_id = c.profile_id join suppression s"
                + " on s.target_type = i.id_type and s.target_value = i.id_value and s.lifted_at is null";
    }

    /** jsonb 運算式有沒有值（同 {@link #optedOut} 不指定比對值時）。 */
    public static String hasValue(String value) {
        return optedOut(value, "cast(null as jsonb)");
    }

    /**
     * 屬性值是不是代表退訂：value 是 jsonb 運算式，matchValues 是 jsonb 陣列運算式（SQL NULL = 只要有值就算）。
     * 缺值、null、物件、陣列一律 false。
     */
    public static String optedOut(String value, String matchValues) {
        String text = "btrim(" + value + " #>> '{}', " + WHITESPACE + ")";
        return "(coalesce(jsonb_typeof(" + value + ") in ('string', 'number', 'boolean'), false)"
                + " and case when " + matchValues + " is null then " + text + " <> ''"
                + " else lower(" + text + ") in (select lower(m.v) from jsonb_array_elements_text("
                + matchValues + ") as m(v)) end)";
    }
}
