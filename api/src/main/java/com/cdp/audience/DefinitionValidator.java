package com.cdp.audience;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;

import org.springframework.stereotype.Component;

import com.cdp.common.web.FieldError;
import com.cdp.field.DataType;
import com.cdp.field.DefinitionStatus;
import com.cdp.field.EventDefinition;
import com.cdp.field.FieldDefinition;
import com.cdp.field.FieldScope;
import com.cdp.field.FieldStore;
import com.cdp.field.Sensitivity;

import tools.jackson.databind.JsonNode;

/**
 * audience.md §3、§4、§6 與 fields.md §3、§4：欄位、事件、運算子與值。錯誤訊息不含條件的值與欄位代碼。
 */
@Component
class DefinitionValidator {

    private static final Pattern NAME = Pattern.compile("[a-z][a-z0-9_]{0,99}");
    private static final String PROPERTIES = "properties.";
    private static final Set<String> COMPARISONS = Set.of("EQ", "NEQ", "GT", "GTE", "LT", "LTE", "BETWEEN");
    private static final Set<String> FUNCTIONS = Set.of("SUM", "AVG", "MAX", "MIN", "DISTINCT_COUNT");

    private final FieldStore store;

    DefinitionValidator(FieldStore store) {
        this.store = store;
    }

    /** 上一版用到的欄位（field_id）與事件：停用後仍可沿用。 */
    record Carried(Set<String> fieldIds, Set<String> events) {
        static final Carried NONE = new Carried(Set.of(), Set.of());
    }

    record Result(Set<String> fieldIds, List<FieldError> errors) {}

    Result validate(Definition definition, boolean admin, Carried carried) {
        Run run = new Run(admin, carried);
        run.node(definition.tree(), "definition.tree", null);
        return new Result(run.fieldIds, run.errors);
    }

    private final class Run {

        private final boolean admin;
        private final Carried carried;
        private final Set<String> fieldIds = new LinkedHashSet<>();
        private final List<FieldError> errors = new ArrayList<>();

        private Run(boolean admin, Carried carried) {
            this.admin = admin;
            this.carried = carried;
        }

        /** filterEvent 非 null = 在該事件的 event_filter 裡。 */
        private void node(Definition.Node node, String path, String filterEvent) {
            if (errors.size() >= DefinitionParser.MAX_ERRORS) {
                return;
            }
            if (node instanceof Definition.Group g) {
                for (int i = 0; i < g.children().size(); i++) {
                    node(g.children().get(i), path + ".children[" + i + "]", filterEvent);
                }
            } else if (node instanceof Definition.Attribute a) {
                attribute(a, path, filterEvent);
            } else if (node instanceof Definition.Behavior b) {
                behavior(b, path);
            }
        }

        private void attribute(Definition.Attribute a, String path, String filterEvent) {
            FieldDefinition field = filterEvent == null
                    ? field(FieldScope.PROFILE, null, a.field(), path + ".field")
                    : property(filterEvent, a.field(), path + ".field");
            if (field == null) {
                return;
            }
            if (!field.dataType().operators().contains(a.operator())) {
                error(path + ".operator", label(field) + "不能用這個比較方式");
                return;
            }
            String problem = valueProblem(field, a.operator(), a.value());
            if (problem != null) {
                error(path + ".value", label(field) + problem);
            }
        }

        private void behavior(Definition.Behavior b, String path) {
            boolean known = event(b.event(), path + ".event");
            boolean aggregate = "AGGREGATE".equals(b.occurrence());
            switch (b.occurrence()) {
                case "ANY", "NEVER" -> {
                    if (b.operator() != null) {
                        error(path + ".operator", "這種問法不需要比較方式");
                    }
                    if (b.value() != null) {
                        error(path + ".value", "這種問法不需要數值");
                    }
                }
                case "COUNT", "AGGREGATE" -> comparison(b, path, !aggregate);
                case "LAST_OCCURRED", "FIRST_OCCURRED" -> {
                    if (!"WITHIN_LAST".equals(b.operator()) && !"MORE_THAN_AGO".equals(b.operator())) {
                        error(path + ".operator", "時間條件只能用「在最近」或「超過」");
                    } else if (Values.duration(b.value(), true) == null) {
                        error(path + ".value", "期間不正確（1–3650 天或 1–8760 小時）");
                    }
                    if (b.window() != null) {
                        error(path + ".time_window", "這種問法不能限定時間範圍");
                    }
                }
                default -> error(path + ".occurrence", "不支援的問法");
            }
            if (aggregate != (b.aggregation() != null)) {
                error(path + ".aggregation", aggregate ? "彙總條件必須指定彙總方式" : "只有彙總條件可以指定彙總方式");
            }
            if (b.window() != null) {
                window(b.window(), path + ".time_window");
            }
            if (known) {
                if (aggregate && b.aggregation() != null) {
                    aggregation(b, path + ".aggregation");
                }
                if (b.filter() != null) {
                    node(b.filter(), path + ".event_filter", b.event());
                }
            }
        }

        private void comparison(Definition.Behavior b, String path, boolean count) {
            if (b.operator() == null || !COMPARISONS.contains(b.operator())) {
                error(path + ".operator", "必填，且須為數字的比較方式");
                return;
            }
            List<BigDecimal> numbers = numbers(b.operator(), b.value());
            boolean valid = numbers != null
                    && (!count || numbers.stream().allMatch(n -> n.signum() >= 0 && n.stripTrailingZeros().scale() <= 0));
            if (!valid) {
                error(path + ".value", count ? "次數須為 0 以上的整數" : "須為數字（區間為由小到大的兩個數字）");
            }
        }

        private void aggregation(Definition.Behavior b, String path) {
            Definition.Aggregation a = b.aggregation();
            if (!FUNCTIONS.contains(a.function())) {
                error(path + ".function", "不支援的彙總方式");
                return;
            }
            FieldDefinition field = property(b.event(), a.field(), path + ".field");
            if (field != null && !"DISTINCT_COUNT".equals(a.function()) && field.dataType() != DataType.NUMBER) {
                error(path + ".field", label(field) + "不是數字欄位，不能這樣彙總");
            }
        }

        private void window(Definition.Window w, String path) {
            if ("RELATIVE".equals(w.kind())) {
                if (Values.duration(w.last(), true) == null) {
                    error(path + ".last", "期間不正確（1–3650 天或 1–8760 小時）");
                }
            } else if ("ABSOLUTE".equals(w.kind())) {
                OffsetDateTime from = w.from() == null ? null : Values.dateTime(w.from());
                OffsetDateTime to = w.to() == null ? null : Values.dateTime(w.to());
                if (from == null || to == null || !from.isBefore(to)) {
                    error(path, "起訖時間須帶時區，且起早於訖");
                }
            } else {
                FieldDefinition anchor = w.anchorField() == null
                        ? null
                        : field(FieldScope.PROFILE, null, w.anchorField(), path + ".anchor_field");
                if (anchor != null && anchor.dataType() != DataType.DATE && anchor.dataType() != DataType.DATETIME) {
                    error(path + ".anchor_field", label(anchor) + "不是日期欄位");
                }
                if (Values.duration(w.offset(), true) == null) {
                    error(path + ".offset", "期間不正確（1–3650 天或 1–8760 小時）");
                }
                if (!"BEFORE".equals(w.direction()) && !"AFTER".equals(w.direction())) {
                    error(path + ".direction", "須為 BEFORE 或 AFTER");
                }
            }
        }

        private boolean event(String name, String path) {
            Optional<EventDefinition> found =
                    name != null && NAME.matcher(name).matches() ? store.findEvent(name) : Optional.empty();
            if (found.isEmpty()) {
                error(path, "找不到這個事件");
                return false;
            }
            EventDefinition e = found.get();
            if (e.status() != DefinitionStatus.ACTIVE && !carried.events().contains(name)) {
                error(path, e.status() == DefinitionStatus.DISABLED
                        ? "事件「" + e.displayName() + "」已停用，不能新選"
                        : "這個事件尚未啟用");
                return false;
            }
            return true;
        }

        private FieldDefinition property(String event, String ref, String path) {
            if (ref == null || !ref.startsWith(PROPERTIES)) {
                error(path, "須為這個事件的屬性");
                return null;
            }
            FieldDefinition field = field(FieldScope.EVENT, event, ref.substring(PROPERTIES.length()), path);
            // 事件停用時，只有上一版已在用的屬性可以沿用
            if (field != null
                    && !carried.fieldIds().contains(field.fieldId())
                    && store.findEvent(event).map(e -> e.status() != DefinitionStatus.ACTIVE).orElse(true)) {
                error(path, label(field) + "所屬的事件已停用，不能新選");
                return null;
            }
            return field;
        }

        private FieldDefinition field(FieldScope scope, String event, String key, String path) {
            Optional<FieldDefinition> found = key != null && NAME.matcher(key).matches()
                    ? store.findByKey(scope, event, key)
                    : Optional.empty();
            if (found.isEmpty()) {
                error(path, "找不到這個欄位");
                return null;
            }
            FieldDefinition f = found.get();
            if (f.status() != DefinitionStatus.ACTIVE && !carried.fieldIds().contains(f.fieldId())) {
                error(path, f.status() == DefinitionStatus.DISABLED
                        ? label(f) + "已停用，不能新選"
                        : "這個欄位尚未啟用");
                return null;
            }
            if (f.sensitivity() == Sensitivity.RESTRICTED && !admin) {
                error(path, label(f) + "是高度敏感欄位，需由管理員設定");
                return null;
            }
            fieldIds.add(f.fieldId());
            return f;
        }

        private void error(String path, String message) {
            errors.add(new FieldError(path, message));
        }
    }

    private static String label(FieldDefinition f) {
        return f.displayName() == null ? "這個欄位" : "「" + f.displayName() + "」";
    }

    /** null = 不合格式；BETWEEN 回兩個由小到大的數字。 */
    private static List<BigDecimal> numbers(String operator, JsonNode value) {
        if (!"BETWEEN".equals(operator)) {
            BigDecimal n = Values.number(value);
            return n == null ? null : List.of(n);
        }
        if (value == null || !value.isArray() || value.size() != 2) {
            return null;
        }
        BigDecimal low = Values.number(value.get(0));
        BigDecimal high = Values.number(value.get(1));
        return low == null || high == null || low.compareTo(high) > 0 ? null : List.of(low, high);
    }

    /**
     * 編譯用：value 還合不合欄位現在的型別。ENUM 只看是不是字串：選項事後移除，條件仍照原值比對。
     */
    static boolean fits(FieldDefinition field, String operator, JsonNode value) {
        if (operator.startsWith("IS_")) {
            return true;
        }
        if (field.dataType() == DataType.ENUM) {
            return "IN".equals(operator) || "NOT_IN".equals(operator)
                    ? strings(value, Integer.MAX_VALUE, null)
                    : Values.text(value) != null;
        }
        return valueProblem(field, operator, value) == null;
    }

    /** audience.md §3 各型別的 value 規則；回傳 null = 合格。 */
    private static String valueProblem(FieldDefinition field, String operator, JsonNode value) {
        DataType type = field.dataType();
        switch (operator) {
            case "IS_NULL", "IS_NOT_NULL", "IS_EMPTY" -> {
                return value == null ? null : "的這個比較方式不需要值";
            }
            case "WITHIN_LAST", "MORE_THAN_AGO", "WITHIN_NEXT" -> {
                return Values.duration(value, type == DataType.DATETIME) != null
                        ? null
                        : type == DataType.DATETIME ? "的期間須為 1–3650 天或 1–8760 小時" : "的期間須為 1–3650 天";
            }
            case "ANNIVERSARY_WITHIN_NEXT" -> {
                var days = Values.duration(value, false);
                return days != null && days.toDays() <= 366 ? null : "的天數須為 1–366";
            }
            default -> {
                // 依型別繼續判斷
            }
        }
        boolean valid = switch (type) {
            case STRING -> "IN".equals(operator) || "NOT_IN".equals(operator)
                    ? strings(value, 100, null)
                    : Values.text(value) != null;
            case ENUM -> "IN".equals(operator) || "NOT_IN".equals(operator)
                    ? strings(value, field.allowedValues().size(), field.allowedValues())
                    : allowed(value, field.allowedValues());
            case NUMBER -> numbers(operator, value) != null;
            case BOOLEAN -> value != null && value.isBoolean();
            case DATE, DATETIME -> dates(type, operator, value);
            case ARRAY -> "NOT_CONTAINS".equals(operator) ? Values.text(value) != null : strings(value, 100, null);
        };
        if (valid) {
            return null;
        }
        return switch (type) {
            case ENUM -> "的值須從選項中選";
            case NUMBER -> "須填數字（區間為由小到大的兩個數字）";
            case BOOLEAN -> "須選是或否";
            case DATE -> "須填日期（區間為由早到晚的兩個日期）";
            case DATETIME -> "須填帶時區的日期時間（區間由早到晚）";
            default -> "的值須為 1–200 字（清單 1–100 個）";
        };
    }

    private static boolean allowed(JsonNode value, List<String> options) {
        String s = Values.text(value);
        return s != null && options.contains(s);
    }

    private static boolean strings(JsonNode value, int max, List<String> options) {
        // ENUM 的清單只要求 1 個以上且都在選項裡（重複不擋），上限取選項數與 100 的大者
        if (value == null || !value.isArray() || value.isEmpty() || value.size() > Math.max(max, 100)) {
            return false;
        }
        for (JsonNode x : value) {
            if (options == null ? Values.text(x) == null : !allowed(x, options)) {
                return false;
            }
        }
        return true;
    }

    private static boolean dates(DataType type, String operator, JsonNode value) {
        if (!"BETWEEN".equals(operator)) {
            return type == DataType.DATE ? Values.date(value) != null : Values.dateTime(value) != null;
        }
        if (value == null || !value.isArray() || value.size() != 2) {
            return false;
        }
        if (type == DataType.DATE) {
            LocalDate from = Values.date(value.get(0));
            LocalDate to = Values.date(value.get(1));
            return from != null && to != null && !from.isAfter(to);
        }
        OffsetDateTime from = Values.dateTime(value.get(0));
        OffsetDateTime to = Values.dateTime(value.get(1));
        return from != null && to != null && !from.isAfter(to);
    }
}
