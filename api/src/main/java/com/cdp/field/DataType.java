package com.cdp.field;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.regex.Pattern;

/** fields.md §1 型別、各型別可用的運算子（受眾／旅程），以及 §2 的型別推測。 */
public enum DataType {
    STRING(
            List.of("EQ", "NEQ", "CONTAINS", "NOT_CONTAINS", "STARTS_WITH", "ENDS_WITH", "IN", "NOT_IN"),
            List.of("EQ", "NEQ", "CONTAINS", "IN", "NOT_IN")),
    NUMBER(
            List.of("EQ", "NEQ", "GT", "GTE", "LT", "LTE", "BETWEEN"),
            List.of("EQ", "NEQ", "GT", "GTE", "LT", "LTE")),
    BOOLEAN(List.of("EQ"), List.of("EQ")),
    DATE(
            List.of("BEFORE", "AFTER", "BETWEEN", "WITHIN_LAST", "MORE_THAN_AGO", "WITHIN_NEXT",
                    "ANNIVERSARY_WITHIN_NEXT"),
            List.of()),
    DATETIME(List.of("BEFORE", "AFTER", "BETWEEN", "WITHIN_LAST", "MORE_THAN_AGO", "WITHIN_NEXT"), List.of()),
    ENUM(List.of("EQ", "NEQ", "IN", "NOT_IN"), List.of("EQ", "NEQ", "IN", "NOT_IN")),
    ARRAY(List.of("CONTAINS_ANY", "CONTAINS_ALL", "NOT_CONTAINS", "IS_EMPTY"), List.of("CONTAINS"));

    private static final Pattern DATE_SHAPE = Pattern.compile("\\d{4}-\\d{2}-\\d{2}");
    private static final Pattern DATETIME_SHAPE =
            Pattern.compile("\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(:\\d{2}(\\.\\d{1,9})?)?(Z|[+-]\\d{2}:\\d{2})");

    private final List<String> operators;
    private final List<String> journeyOperators;

    DataType(List<String> operators, List<String> journeyOperators) {
        this.operators = withNullChecks(operators);
        this.journeyOperators = withNullChecks(journeyOperators);
    }

    public List<String> operators() {
        return operators;
    }

    public List<String> journeyOperators() {
        return journeyOperators;
    }

    /** 依 JSON 值推測（呼叫端先排除 null）。 */
    public static DataType infer(Object value) {
        if (value instanceof Number) {
            return NUMBER;
        }
        if (value instanceof Boolean) {
            return BOOLEAN;
        }
        if (value instanceof Collection<?>) {
            return ARRAY;
        }
        if (value instanceof String s) {
            try {
                if (DATE_SHAPE.matcher(s).matches()) {
                    LocalDate.parse(s);
                    return DATE;
                }
                if (s.length() <= 40 && DATETIME_SHAPE.matcher(s).matches()) {
                    OffsetDateTime.parse(s);
                    return DATETIME;
                }
            } catch (DateTimeParseException e) {
                return STRING;
            }
        }
        return STRING;
    }

    private static List<String> withNullChecks(List<String> base) {
        List<String> out = new ArrayList<>(base);
        out.add("IS_NULL");
        out.add("IS_NOT_NULL");
        return List.copyOf(out);
    }
}
