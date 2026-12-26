package com.cdp.acceptance.audiencecoreapi;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** audience.md §3 運算子、缺值、型別不符、NOT；journeys.md §4.1 同名運算子向量。 */
class AttributeOperatorAcceptanceTest extends AudienceBase {

    private void check(Map<String, Object> leaf, String... expected) throws Exception {
        assertMembers(leaf.toString(), def(leaf), expected);
    }

    @Test
    void stringOperators_caseSensitive_literalWildcards_noTrim() throws Exception {
        String a = person("city", "Taipei");
        String b = person("city", "taipei");
        String c = person("city", " Taipei ");
        String d = person("city", "100%_off");
        String e = person("city", "100xyoff");
        String missing = person();
        String number = person("city", 5);
        String empty = person("city", "");

        check(attr("city", "EQ", "Taipei"), a);
        check(attr("city", "NEQ", "Taipei"), b, c, d, e, empty);
        check(attr("city", "CONTAINS", "aipe"), a, b, c);
        check(attr("city", "CONTAINS", "%_"), d);
        check(attr("city", "NOT_CONTAINS", "aipe"), d, e, empty);
        check(attr("city", "STARTS_WITH", "Tai"), a);
        check(attr("city", "STARTS_WITH", "100%"), d);
        check(attr("city", "ENDS_WITH", "pei"), a, b);
        check(attr("city", "ENDS_WITH", "_off"), d);
        check(attr("city", "IN", List.of("Taipei", "100%_off")), a, d);
        check(attr("city", "NOT_IN", List.of("Taipei", "100%_off")), b, c, e, empty);
        check(attr("city", "IS_NULL"), missing);
        check(attr("city", "IS_NOT_NULL"), a, b, c, d, e, number, empty);
        // NOT 群組把「不成立」翻成成立（向量 25）
        assertMembers("not eq", def(not(attr("city", "EQ", "Taipei"))), b, c, d, e, missing, number, empty);
        assertMembers("not neq", def(not(attr("city", "NEQ", "Taipei"))), a, missing, number);
    }

    @Test
    void numberOperators() throws Exception {
        String n400 = person("age", 400);
        String n500 = person("age", 500);
        String n500d = person("age", 500.0);
        String n600 = person("age", 600);
        String text = person("age", "600");
        String missing = person();

        check(attr("age", "GT", 500), n600);
        check(attr("age", "GTE", 500), n500, n500d, n600);
        check(attr("age", "LT", 500), n400);
        check(attr("age", "LTE", 500), n400, n500, n500d);
        check(attr("age", "EQ", 500), n500, n500d);
        check(attr("age", "BETWEEN", List.of(400, 500)), n400, n500, n500d);
        check(attr("age", "BETWEEN", List.of(500.5, 600)), n600);
        check(attr("age", "IS_NULL"), missing);
        check(attr("age", "IS_NOT_NULL"), n400, n500, n500d, n600, text);
        assertMembers("not gt", def(not(attr("age", "GT", 500))), n400, n500, n500d, text, missing);
    }

    @Test
    void booleanAndEnumOperators() throws Exception {
        String t = person("vip", true, "tier", "GOLD");
        String f = person("vip", false, "tier", "SILVER");
        String text = person("vip", "true", "tier", 3);
        String bronze = person("tier", "BRONZE");
        String missing = person();

        check(attr("vip", "EQ", true), t);
        check(attr("vip", "EQ", false), f);
        check(attr("vip", "IS_NULL"), bronze, missing);
        check(attr("tier", "EQ", "GOLD"), t);
        check(attr("tier", "NEQ", "GOLD"), f, bronze);
        check(attr("tier", "IN", List.of("GOLD", "BRONZE")), t, bronze);
        check(attr("tier", "NOT_IN", List.of("GOLD", "BRONZE")), f);
        check(attr("tier", "IS_NOT_NULL"), t, f, text, bronze);
    }

    @Test
    void arrayOperators_numberElementsCompareByValue() throws Exception {
        String ints = person("tags", List.of(5, 7));
        String decimal = person("tags", List.of(5.0));
        String strings = person("tags", List.of("1", "a"));
        String mixed = person("tags", List.of(true, "5"));
        String empty = person("tags", List.of());
        String scalar = person("tags", "a");
        String missing = person();

        check(attr("tags", "CONTAINS_ANY", List.of("5")), ints, decimal, mixed);
        check(attr("tags", "CONTAINS_ANY", List.of("abc")));
        check(attr("tags", "CONTAINS_ANY", List.of("1", "7")), ints, strings);
        check(attr("tags", "CONTAINS_ANY", List.of("true")));
        check(attr("tags", "CONTAINS_ALL", List.of("5", "7")), ints);
        check(attr("tags", "CONTAINS_ALL", List.of("a", "1")), strings);
        check(attr("tags", "NOT_CONTAINS", "5"), strings, empty);
        check(attr("tags", "IS_EMPTY"), empty, missing);
        check(attr("tags", "IS_NULL"), missing);
        check(attr("tags", "IS_NOT_NULL"), ints, decimal, strings, mixed, empty, scalar);
    }

    @Test
    void explicitJsonNullCountsAsMissing() throws Exception {
        String explicitNull = person("city", "x");
        jdbc.update("update profile set attributes = '{\"city\": null, \"tags\": null}'::jsonb where profile_id = ?",
                explicitNull);
        String value = person("city", "x", "tags", List.of("a"));

        check(attr("city", "IS_NULL"), explicitNull);
        check(attr("city", "IS_NOT_NULL"), value);
        check(attr("city", "NEQ", "y"), value);
        check(attr("tags", "IS_EMPTY"), explicitNull);
    }

    @Test
    void invalidStoredDatesNeverFailTheQuery() throws Exception {
        String bad = person("birthday", "not-a-date", "signup_at", "yesterday", "age", "abc");
        String impossible = person("birthday", "2026-02-30", "signup_at", "2026-13-01T00:00:00Z");
        String number = person("birthday", 20260101, "signup_at", true);
        String good = person("birthday", "2026-06-10", "signup_at", "2026-06-10T00:00:00Z", "age", 1);

        check(attr("birthday", "BEFORE", "2026-06-16"), good);
        check(attr("birthday", "WITHIN_LAST", "P30D"), good);
        check(attr("birthday", "ANNIVERSARY_WITHIN_NEXT", "P366D"), good);
        check(attr("signup_at", "WITHIN_LAST", "P30D"), good);
        check(attr("age", "GTE", 0), good);
        check(attr("birthday", "IS_NOT_NULL"), bad, impossible, number, good);
    }

    @Test
    void nestedGroups() throws Exception {
        String a = person("city", "台北", "age", 20);
        String b = person("city", "台北", "age", 40);
        String c = person("city", "高雄", "age", 20);
        person("city", "高雄", "age", 40);

        assertMembers("and/or/not",
                def(or(and(attr("city", "EQ", "台北"), not(attr("age", "GT", 30))),
                        and(attr("city", "EQ", "高雄"), attr("age", "LT", 30)))),
                a, c);
        assertMembers("not(or)", def(not(or(attr("city", "EQ", "高雄"), attr("age", "LT", 30)))), b);
    }
}
