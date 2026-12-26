package com.cdp.audience;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.Year;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;

import org.springframework.stereotype.Component;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.common.web.PlatformProperties;
import com.cdp.field.DataType;
import com.cdp.field.FieldDefinition;
import com.cdp.field.FieldScope;
import com.cdp.field.FieldStore;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 條件樹 → 參數化 SQL（docs/design/audience.md 做法 #1、#2）。人數、樣本、單人判斷共用同一套述詞：
 * 以 {@code profile p} 為外層，每個述詞只會是 true／false（不會是 NULL），NOT 才能照契約翻轉。
 */
@Component
public class AudienceSqlCompiler {

    private static final String DATE_SHAPE = "'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'";
    private static final String DATETIME_SHAPE =
            "'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}([.][0-9]{1,9})?)?(Z|[+-][0-9]{2}:[0-9]{2})$'";
    private static final Map<String, String> COMPARISONS =
            Map.of("EQ", "=", "NEQ", "<>", "GT", ">", "GTE", ">=", "LT", "<", "LTE", "<=");

    private final AudienceStore store;
    private final FieldStore fields;
    private final ZoneId zone;
    private final JsonMapper json;

    public AudienceSqlCompiler(AudienceStore store, FieldStore fields, PlatformProperties platform, JsonMapper json) {
        this.store = store;
        this.fields = fields;
        this.zone = platform.zone();
        this.json = json;
    }

    /** 成員的 {@code profile_id} 集合。pins 指定引用受眾的版本，沒指定的用最新。 */
    public SqlFragment memberSql(Definition definition, Map<String, Integer> pins, Instant now) {
        return memberSql(compilation(pins, now), definition);
    }

    /** 同 {@link #memberSql}，但引用的受眾一定要在 pins 裡，缺了丟 {@link MissingAudienceVersionException}。 */
    SqlFragment pinnedMemberSql(Definition definition, Map<String, Integer> pins, Instant now) {
        Compilation c = compilation(pins, now);
        c.strict = true;
        return memberSql(c, definition);
    }

    private static SqlFragment memberSql(Compilation c, Definition definition) {
        String where = c.member(definition);
        return new SqlFragment("select p.profile_id from profile p where " + where, c.params);
    }

    Compilation compilation(Map<String, Integer> pins, Instant now) {
        return new Compilation(pins, now);
    }

    /** 一次查詢的編譯狀態：參數、引用受眾與欄位定義的快取。 */
    final class Compilation {

        final Map<String, Object> params = new LinkedHashMap<>();
        private final Map<String, Integer> pins;
        private final Instant now;
        private boolean strict;
        private final Map<String, Definition> referenced = new HashMap<>();
        private final Map<List<String>, Optional<FieldDefinition>> definitions = new HashMap<>();

        private Compilation(Map<String, Integer> pins, Instant now) {
            this.pins = pins;
            this.now = now;
        }

        String member(Definition d) {
            return "(" + tree(d) + " and not " + excluded(d) + ")";
        }

        String tree(Definition d) {
            return node(d.tree(), null);
        }

        String excluded(Definition d) {
            if (d.exclusions().isEmpty()) {
                return "false";
            }
            return d.exclusions().stream()
                    .map(id -> member(referenced(id)))
                    .collect(Collectors.joining(" or ", "(", ")"));
        }

        private Definition referenced(String segmentId) {
            Definition known = referenced.get(segmentId);
            if (known == null) {
                if (strict && !pins.containsKey(segmentId)) {
                    throw new MissingAudienceVersionException(segmentId);
                }
                String stored = store.definition(segmentId, pins.get(segmentId))
                        .orElseThrow(() -> new ApiException(ErrorCode.AUDIENCE_NOT_FOUND, "找不到引用的受眾。"));
                known = DefinitionParser.parse(json.readTree(stored)).definition();
                referenced.put(segmentId, known);
            }
            return known;
        }

        Optional<FieldDefinition> field(String event, String key) {
            return definitions.computeIfAbsent(
                    List.of(event == null ? "" : event, key),
                    k -> fields.findByKey(event == null ? FieldScope.PROFILE : FieldScope.EVENT, event, key));
        }

        private String param(Object value) {
            String name = "a" + params.size();
            params.put(name, value);
            return ":" + name;
        }

        private String time(Instant at) {
            return param(OffsetDateTime.ofInstant(at, ZoneOffset.UTC));
        }

        /** filterEvent 非 null = 該事件的 event_filter，屬性來自事件列 e。 */
        private String node(Definition.Node node, String filterEvent) {
            if (node instanceof Definition.Group g) {
                List<String> parts = g.children().stream().map(x -> node(x, filterEvent)).toList();
                return switch (g.op()) {
                    case "NOT" -> "(not " + parts.get(0) + ")";
                    case "OR" -> "(" + String.join(" or ", parts) + ")";
                    default -> "(" + String.join(" and ", parts) + ")";
                };
            }
            if (node instanceof Definition.Segment s) {
                String member = member(referenced(s.segmentId()));
                return s.isMember() ? member : "(not " + member + ")";
            }
            if (node instanceof Definition.Attribute a) {
                return attribute(a, filterEvent);
            }
            return behavior((Definition.Behavior) node);
        }

        private String attribute(Definition.Attribute a, String filterEvent) {
            String key = filterEvent == null ? a.field() : a.field().substring("properties.".length());
            Optional<FieldDefinition> field = field(filterEvent, key);
            // 固定版本的舊條件在欄位改型別後，運算子或值可能不再適用：當作不成立
            if (field.isEmpty()
                    || !field.get().dataType().operators().contains(a.operator())
                    || !DefinitionValidator.fits(field.get(), a.operator(), a.value())) {
                return "false";
            }
            String v = "(" + (filterEvent == null ? "p.attributes" : "e.properties") + " -> cast(" + param(key)
                    + " as text))";
            String op = a.operator();
            if (op.equals("IS_NULL")) {
                return "(coalesce(jsonb_typeof(" + v + "), 'null') = 'null')";
            }
            if (op.equals("IS_NOT_NULL")) {
                return "(coalesce(jsonb_typeof(" + v + "), 'null') <> 'null')";
            }
            if (op.equals("IS_EMPTY")) {
                return "(coalesce(jsonb_typeof(" + v + "), 'null') = 'null' or coalesce(" + v
                        + " = '[]'::jsonb, false))";
            }
            DataType type = field.get().dataType();
            return switch (type) {
                case STRING, ENUM -> typed(v, "string", string(v, op, a.value()));
                case NUMBER -> typed(v, "number", number("cast(" + v + " #>> '{}' as numeric)", op, a.value()));
                case BOOLEAN -> typed(v, "boolean",
                        v + " = to_jsonb(cast(" + param(a.value().asBoolean()) + " as boolean))");
                case ARRAY -> typed(v, "array", array(v, op, a.value()));
                case DATE -> typed(v, "string", dated(v, DATE_SHAPE, "date", date(v, op, a.value())));
                case DATETIME -> typed(
                        v, "string", dated(v, DATETIME_SHAPE, "timestamptz", dateTime(v, op, a.value())));
            };
        }

        /** 缺值與型別不符一律不成立（含 NEQ、NOT_IN、NOT_CONTAINS，audience.md §3）；要改這條規則只改這裡。 */
        private String typed(String v, String jsonType, String condition) {
            return "(case when jsonb_typeof(" + v + ") = '" + jsonType + "' then " + condition + " else false end)";
        }

        private String string(String v, String op, JsonNode value) {
            String s = "(" + v + " #>> '{}')";
            if (op.equals("IN") || op.equals("NOT_IN")) {
                List<String> list = new ArrayList<>();
                value.forEach(x -> list.add(x.asString()));
                return s + (op.equals("IN") ? " in (" : " not in (") + param(list) + ")";
            }
            String x = "cast(" + param(value.asString()) + " as text)";
            return switch (op) {
                case "EQ" -> s + " = " + x;
                case "NEQ" -> s + " <> " + x;
                case "CONTAINS" -> "strpos(" + s + ", " + x + ") > 0";
                case "NOT_CONTAINS" -> "strpos(" + s + ", " + x + ") = 0";
                case "STARTS_WITH" -> "starts_with(" + s + ", " + x + ")";
                default -> "right(" + s + ", char_length(" + x + ")) = " + x;
            };
        }

        private String number(String n, String op, JsonNode value) {
            if (op.equals("BETWEEN")) {
                return n + " between " + param(Values.number(value.get(0))) + " and "
                        + param(Values.number(value.get(1)));
            }
            return n + " " + COMPARISONS.get(op) + " " + param(Values.number(value));
        }

        /**
         * 值一律合成一個 JSON 參數：佔位符數不隨值的個數增加，展開引用受眾後才不會超過協定上限。字串元素要完全相同；number 元素在 value
         * 是數字寫法時比數值（jsonb 的包含判斷對數字比的是數值）。
         */
        private String array(String v, String op, JsonNode value) {
            if (op.equals("CONTAINS_ALL")) {
                // 每個值是 {"s": 字串, "n": 數值}；不是數字寫法就沒有 n，number 元素比不到
                List<Map<String, Object>> wanted = new ArrayList<>();
                value.forEach(x -> wanted.add(wanted(x.asString())));
                return "not exists (select 1 from jsonb_array_elements(" + jsonParam(wanted)
                        + ") as want(w) where not exists (select 1 from jsonb_array_elements(" + v
                        + ") as el(x) where case jsonb_typeof(el.x) when 'string' then el.x = want.w -> 's' "
                        + "when 'number' then el.x = want.w -> 'n' else false end))";
            }
            List<Object> candidates = new ArrayList<>();
            if (value.isArray()) {
                value.forEach(x -> candidates.addAll(wanted(x.asString()).values()));
            } else {
                candidates.addAll(wanted(value.asString()).values());
            }
            String any = "exists (select 1 from jsonb_array_elements(" + v
                    + ") as el(x) where case when jsonb_typeof(el.x) in ('string', 'number') then " + jsonParam(candidates)
                    + " @> el.x else false end)";
            return op.equals("NOT_CONTAINS") ? "not " + any : "(" + any + ")";
        }

        private Map<String, Object> wanted(String value) {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("s", value);
            BigDecimal n = Values.numeric(value);
            if (n != null) {
                out.put("n", n);
            }
            return out;
        }

        private String jsonParam(Object value) {
            return "cast(" + param(json.writeValueAsString(value)) + " as jsonb)";
        }

        /** 字串不是合法日期（時間）就不成立，不讓轉型錯誤弄壞整個查詢。 */
        private String dated(String v, String shape, String sqlType, String condition) {
            String s = "(" + v + " #>> '{}')";
            return "case when " + s + " ~ " + shape + " and pg_input_is_valid(" + s + ", '" + sqlType
                    + "') then " + condition + " else false end";
        }

        private String date(String v, String op, JsonNode value) {
            String s = "(" + v + " #>> '{}')";
            String d = "cast(" + s + " as date)";
            LocalDate today = LocalDate.ofInstant(now, zone);
            return switch (op) {
                case "BEFORE" -> d + " < " + param(Values.date(value));
                case "AFTER" -> d + " > " + param(Values.date(value));
                case "BETWEEN" -> d + " between " + param(Values.date(value.get(0))) + " and "
                        + param(Values.date(value.get(1)));
                case "WITHIN_LAST" -> d + " between " + param(today.minusDays(days(value))) + " and " + param(today);
                case "MORE_THAN_AGO" -> d + " < " + param(today.minusDays(days(value)));
                case "WITHIN_NEXT" -> d + " between " + param(today) + " and " + param(today.plusDays(days(value)));
                // 一年最多 367 個日期，合成一個參數：展開引用受眾後佔位符才不會超過協定上限
                default -> "right(" + s + ", 5) = any(string_to_array(cast("
                        + param(String.join(",", anniversaries(today, days(value)))) + " as text), ','))";
            };
        }

        private long days(JsonNode value) {
            return Values.duration(value, false).toDays();
        }

        private String dateTime(String v, String op, JsonNode value) {
            String t = "cast(" + v + " #>> '{}' as timestamptz)";
            return switch (op) {
                case "BEFORE" -> t + " < " + param(Values.dateTime(value));
                case "AFTER" -> t + " > " + param(Values.dateTime(value));
                case "BETWEEN" -> t + " between " + param(Values.dateTime(value.get(0))) + " and "
                        + param(Values.dateTime(value.get(1)));
                case "WITHIN_LAST" -> t + " between " + time(now.minus(Values.duration(value, true))) + " and "
                        + time(now);
                case "MORE_THAN_AGO" -> t + " < " + time(now.minus(Values.duration(value, true)));
                default -> t + " between " + time(now) + " and " + time(now.plus(Values.duration(value, true)));
            };
        }

        private String behavior(Definition.Behavior b) {
            String anchor = anchor(b);
            String from = events(b, anchor);
            String condition = switch (b.occurrence()) {
                case "ANY" -> "exists (select 1 " + from + ")";
                case "NEVER" -> "(not exists (select 1 " + from + "))";
                case "COUNT", "AGGREGATE" -> "coalesce(" + number(measure(b, from), b.operator(), b.value())
                        + ", false)";
                default -> {
                    Instant boundary = now.minus(Values.duration(b.value(), true));
                    String comparison = b.operator().equals("WITHIN_LAST") ? " >= " : " < ";
                    yield "coalesce(" + measure(b, from) + comparison + time(boundary) + ", false)";
                }
            };
            // 錨點缺值或壞值：整個條件不成立（含 NEVER）
            return anchor == null ? "(" + condition + ")" : "(" + anchor + " is not null and " + condition + ")";
        }

        /**
         * 條件比較的量：筆數、彙總結果、最近／第一次的時間；樣本的「為什麼符合」用同一個式子。錨點缺值時為 NULL。
         */
        String value(Definition.Behavior b) {
            String anchor = anchor(b);
            String measure = measure(b, events(b, anchor));
            return anchor == null ? measure : "case when " + anchor + " is not null then " + measure + " end";
        }

        private String measure(Definition.Behavior b, String from) {
            if (b.occurrence().equals("COUNT")) {
                return "(select count(*) " + from + ")";
            }
            if (b.occurrence().equals("LAST_OCCURRED")) {
                return "(select max(e.occurred_at) " + from + ")";
            }
            if (b.occurrence().equals("FIRST_OCCURRED")) {
                return "(select min(e.occurred_at) " + from + ")";
            }
            String key = b.aggregation().field().substring("properties.".length());
            String x = "(e.properties -> cast(" + param(key) + " as text))";
            String function = b.aggregation().function();
            if (function.equals("DISTINCT_COUNT")) {
                return "(select count(distinct case when coalesce(jsonb_typeof(" + x + "), 'null') <> 'null' then "
                        + x + " end) " + from + ")";
            }
            String aggregate = "(select " + function.toLowerCase(java.util.Locale.ROOT)
                    + "(case when jsonb_typeof(" + x + ") = 'number' then cast(" + x + " #>> '{}' as numeric) end) "
                    + from + ")";
            return function.equals("SUM") ? "coalesce(" + aggregate + ", 0)" : aggregate;
        }

        /** PROFILE_RELATIVE 的錨點時刻（timestamptz，缺值或壞值為 NULL）；其他時間範圍回 null。 */
        private String anchor(Definition.Behavior b) {
            Definition.Window w = b.window();
            if (w == null || !w.kind().equals("PROFILE_RELATIVE")) {
                return null;
            }
            Optional<FieldDefinition> field = field(null, w.anchorField());
            DataType type = field.map(FieldDefinition::dataType).orElse(null);
            if (type != DataType.DATE && type != DataType.DATETIME) {
                return "cast(null as timestamptz)";
            }
            String v = "(p.attributes -> cast(" + param(w.anchorField()) + " as text))";
            String s = "(" + v + " #>> '{}')";
            boolean date = type == DataType.DATE;
            String at = date
                    ? "cast(cast(" + s + " as date) as timestamp) at time zone cast(" + param(zone.getId())
                            + " as text)"
                    : "cast(" + s + " as timestamptz)";
            return "(case when jsonb_typeof(" + v + ") = 'string' then case when " + s + " ~ "
                    + (date ? DATE_SHAPE : DATETIME_SHAPE) + " and pg_input_is_valid(" + s + ", '"
                    + (date ? "date" : "timestamptz") + "') then " + at + " end end)";
        }

        /** 這位客戶符合條件的事件列（from … where …）；不含晚於現在的。 */
        private String events(Definition.Behavior b, String anchor) {
            StringBuilder sql = new StringBuilder("from event e where e.identity ->> 'profile_id' = p.profile_id")
                    .append(" and e.name = ").append(param(b.event()))
                    .append(" and e.occurred_at <= ").append(time(now));
            Definition.Window w = b.window();
            if (w != null) {
                switch (w.kind()) {
                    case "RELATIVE" -> sql.append(" and e.occurred_at >= ")
                            .append(time(now.minus(Values.duration(w.last(), true))));
                    case "ABSOLUTE" -> sql.append(" and e.occurred_at >= ")
                            .append(time(Values.dateTime(w.from()).toInstant()))
                            .append(" and e.occurred_at < ")
                            .append(time(Values.dateTime(w.to()).toInstant()));
                    default -> {
                        Duration offset = Values.duration(w.offset(), true);
                        String shifted = anchor + (w.direction().equals("AFTER") ? " + " : " - ")
                                + "cast(" + param(offset.toSeconds()) + " as bigint) * interval '1 second'";
                        boolean after = w.direction().equals("AFTER");
                        sql.append(" and e.occurred_at >= ").append(after ? anchor : shifted)
                                .append(" and e.occurred_at < ").append(after ? shifted : anchor);
                    }
                }
            }
            if (b.filter() != null) {
                sql.append(" and ").append(node(b.filter(), b.event()));
            }
            return sql.toString();
        }
    }

    /** today 起 days 天內（含今天）的 MM-DD；平年的 2/28 同時代表 2/29。 */
    static List<String> anniversaries(LocalDate today, long days) {
        List<String> out = new ArrayList<>();
        for (long i = 0; i <= days; i++) {
            LocalDate d = today.plusDays(i);
            out.add(d.toString().substring(d.toString().length() - 5));
            if (d.getMonthValue() == 2 && d.getDayOfMonth() == 28 && !Year.isLeap(d.getYear())) {
                out.add("02-29");
            }
        }
        return out;
    }
}
