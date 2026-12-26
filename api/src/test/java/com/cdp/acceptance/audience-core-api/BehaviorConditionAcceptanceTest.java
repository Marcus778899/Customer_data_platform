package com.cdp.acceptance.audiencecoreapi;

import java.util.Map;

import org.junit.jupiter.api.Test;

/** audience.md §4：occurrence、aggregation、event_filter、沒有符合事件時的結果。 */
class BehaviorConditionAcceptanceTest extends AudienceBase {

    private void check(Map<String, Object> leaf, String... expected) throws Exception {
        assertMembers(leaf.toString(), def(leaf), expected);
    }

    private static Map<String, Object> countOf(String operator, int value) {
        return behavior("order_completed", "COUNT", "operator", operator, "value", value);
    }

    @Test
    void anyNeverCount() throws Exception {
        String none = person();
        String one = person();
        order(one, 1, daysAgo(1));
        String three = person();
        order(three, 1, daysAgo(1));
        order(three, 1, daysAgo(2));
        order(three, 1, daysAgo(3));
        String otherEvent = person();
        event(otherEvent, "complaint_filed", daysAgo(1));

        check(behavior("order_completed", "ANY"), one, three);
        check(behavior("order_completed", "NEVER"), none, otherEvent);
        check(countOf("EQ", 0), none, otherEvent);
        check(countOf("LT", 1), none, otherEvent);
        check(countOf("GTE", 3), three);
        check(countOf("NEQ", 1), none, three, otherEvent);
        assertMembers("bought and no complaint",
                def(and(behavior("order_completed", "ANY"), behavior("complaint_filed", "NEVER"))), one, three);
    }

    @Test
    void aggregations_skipNonNumbers_andHandleNoEvents() throws Exception {
        String none = person();
        String two = person();
        order(two, 100, daysAgo(1));
        order(two, 300, daysAgo(2));
        order(two, "999", daysAgo(3)); // 不是 number：略過
        String textOnly = person();
        order(textOnly, "abc", daysAgo(1));
        String noAmount = person();
        event(noAmount, "order_completed", daysAgo(1));

        check(aggregate("SUM", "amount", "EQ", 400), two);
        check(aggregate("SUM", "amount", "LT", 100), none, textOnly, noAmount);
        check(aggregate("SUM", "amount", "BETWEEN", java.util.List.of(0, 1)), none, textOnly, noAmount);
        check(aggregate("AVG", "amount", "EQ", 200), two);
        check(aggregate("AVG", "amount", "LT", 1000), two);
        check(aggregate("MAX", "amount", "EQ", 300), two);
        check(aggregate("MIN", "amount", "EQ", 100), two);
        check(aggregate("MIN", "amount", "LT", 1000), two);
        check(aggregate("MAX", "amount", "NEQ", 1), two);
    }

    @Test
    void distinctCountIgnoresNullAndComparesZero() throws Exception {
        String none = person();
        String two = person();
        event(two, "order_completed", daysAgo(1), "category", "A");
        event(two, "order_completed", daysAgo(2), "category", "A");
        event(two, "order_completed", daysAgo(3), "category", "B");
        event(two, "order_completed", daysAgo(4), "category", null);
        String onlyNull = person();
        event(onlyNull, "order_completed", daysAgo(1), "category", null);

        check(aggregate("DISTINCT_COUNT", "category", "EQ", 2), two);
        check(aggregate("DISTINCT_COUNT", "category", "EQ", 0), none, onlyNull);
    }

    @Test
    void eventFilterNarrowsWhichEventsCount() throws Exception {
        String cosmetics = person();
        event(cosmetics, "order_completed", daysAgo(1), "amount", 800, "category", "COSMETICS");
        event(cosmetics, "order_completed", daysAgo(2), "amount", 100, "category", "FOOD");
        String food = person();
        event(food, "order_completed", daysAgo(200), "amount", 900, "category", "FOOD");
        String uncategorised = person();
        event(uncategorised, "order_completed", daysAgo(1), "amount", 700);
        String none = person();

        Map<String, Object> isCosmetics = attr("properties.category", "EQ", "COSMETICS");
        check(behavior("order_completed", "ANY", "event_filter", isCosmetics), cosmetics);
        check(behavior("order_completed", "NEVER", "event_filter", isCosmetics), food, uncategorised, none);
        check(behavior("order_completed", "ANY", "event_filter", attr("properties.category", "NEQ", "COSMETICS")),
                cosmetics, food);
        check(behavior("order_completed", "ANY", "event_filter", not(isCosmetics)), cosmetics, food, uncategorised);
        check(with(aggregate("SUM", "amount", "GTE", 800),
                        "event_filter", and(isCosmetics, attr("properties.amount", "GT", 500))),
                cosmetics);
        check(behavior("order_completed", "LAST_OCCURRED", "operator", "MORE_THAN_AGO", "value", "P90D",
                        "event_filter", attr("properties.category", "EQ", "FOOD")),
                food);
        check(behavior("order_completed", "COUNT", "operator", "EQ", "value", 1,
                        "event_filter", or(isCosmetics, attr("properties.category", "IS_NULL"))),
                cosmetics, uncategorised);
    }
}
