package com.cdp.audience;

import static com.cdp.audience.AudienceFixtures.JSON;
import static com.cdp.audience.AudienceFixtures.NOW;
import static com.cdp.audience.AudienceFixtures.attr;
import static com.cdp.audience.AudienceFixtures.definition;
import static com.cdp.audience.AudienceFixtures.definitionJson;
import static com.cdp.audience.AudienceFixtures.field;
import static com.cdp.audience.AudienceFixtures.given;
import static com.cdp.audience.AudienceFixtures.givenField;
import static com.cdp.audience.AudienceFixtures.segment;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.PlatformProperties;
import com.cdp.field.DataType;
import com.cdp.field.DefinitionStatus;
import com.cdp.field.FieldStore;
import com.cdp.field.Sensitivity;

class AudienceSqlCompilerTest {

    private final AudienceStore store = mock(AudienceStore.class);
    private final FieldStore fields = mock(FieldStore.class);
    private final AudienceSqlCompiler compiler =
            new AudienceSqlCompiler(store, fields, new PlatformProperties(null), JSON);

    @BeforeEach
    void dictionary() {
        givenField(fields, "city", DataType.STRING);
        givenField(fields, "age", DataType.NUMBER);
        givenField(fields, "vip", DataType.BOOLEAN);
        givenField(fields, "tags", DataType.ARRAY);
        givenField(fields, "born", DataType.DATE);
        givenField(fields, "seen", DataType.DATETIME);
        given(fields, field("buy", "amount", DataType.NUMBER, Sensitivity.PUBLIC, DefinitionStatus.ACTIVE));
    }

    private SqlFragment sql(String tree, String... exclusions) {
        return compiler.memberSql(definition(tree, exclusions), Map.of(), NOW);
    }

    @Test
    void valuesAndCodesAreOnlyBoundAsParameters() {
        SqlFragment f = sql("{'op':'OR','children':["
                + attr("city", "EQ", "'y_value'") + ","
                + attr("city", "CONTAINS", "'%_value'") + ","
                + attr("tags", "CONTAINS_ANY", "['5','abc_value']") + ","
                + "{'type':'behavior','event':'buy','occurrence':'AGGREGATE','operator':'GTE','value':50000,"
                + "'aggregation':{'function':'SUM','field':'properties.amount'},"
                + "'time_window':{'kind':'RELATIVE','last':'P365D'}}]}");

        assertThat(f.sql()).startsWith("select p.profile_id from profile p where ")
                .contains("coalesce((select sum(")
                .contains("e.identity ->> 'profile_id' = p.profile_id")
                .doesNotContain("value")
                .doesNotContain("amount")
                .doesNotContain("city")
                .doesNotContain("50000");
        assertThat(f.params().values())
                .contains("y_value", "%_value", "[\"5\",5,\"abc_value\"]", "buy", "amount", "city");
    }

    @Test
    void arrayValuesAreOneParameterWhateverTheirCount() {
        String many = IntStream.range(0, 100)
                .mapToObj(i -> "'" + i + "'")
                .collect(Collectors.joining(",", "[", "]"));
        for (String op : List.of("CONTAINS_ANY", "CONTAINS_ALL")) {
            SqlFragment one = sql(attr("tags", op, "['1']"));
            SqlFragment hundred = sql(attr("tags", op, many));
            assertThat(hundred.sql()).isEqualTo(one.sql());
            assertThat(hundred.params()).hasSameSizeAs(one.params());
        }
    }

    @Test
    void arrayValuesKeepCommasQuotesAndOnlyNumericTextAsNumbers() {
        SqlFragment f = sql(attr("tags", "CONTAINS_ALL", "['a,b','5.0','x\\'y']"));
        assertThat(f.params().values()).contains("[{\"s\":\"a,b\"},{\"s\":\"5.0\",\"n\":5.0},{\"s\":\"x\\\"y\"}]");
    }

    @Test
    void injectionTextNeverReachesSql() {
        SqlFragment f = sql(attr("city", "EQ", "'x\\u0027; drop table profile; --'"));
        assertThat(f.sql()).doesNotContain("drop table");
        assertThat(f.params().values()).contains("x'; drop table profile; --");
    }

    @Test
    void everyOperatorCompiles() {
        for (String op : List.of("NEQ", "NOT_CONTAINS", "STARTS_WITH", "ENDS_WITH")) {
            assertThat(sql(attr("city", op, "'a'")).sql()).contains("else false end");
        }
        assertThat(sql(attr("city", "NOT_IN", "['a']")).sql()).contains(" not in (");
        assertThat(sql(attr("city", "IS_NOT_NULL", null)).sql()).contains("<> 'null'");
        assertThat(sql(attr("tags", "IS_EMPTY", null)).sql()).contains("'[]'::jsonb");
        assertThat(sql(attr("tags", "NOT_CONTAINS", "'a'")).sql()).contains("not exists");
        assertThat(sql(attr("tags", "CONTAINS_ALL", "['a','b']")).sql()).contains("not exists (select 1");
        assertThat(sql(attr("age", "BETWEEN", "[1,2]")).sql()).contains(" between ");
        assertThat(sql(attr("vip", "EQ", "true")).sql()).contains("to_jsonb");
        for (String op : List.of("BEFORE", "AFTER")) {
            assertThat(sql(attr("born", op, "'2026-01-01'")).sql()).contains("pg_input_is_valid");
            assertThat(sql(attr("seen", op, "'2026-01-01T00:00:00Z'")).sql()).contains("as timestamptz)");
        }
        assertThat(sql(attr("born", "BETWEEN", "['2026-01-01','2026-02-01']")).sql()).contains(" between ");
        assertThat(sql(attr("seen", "BETWEEN", "['2026-01-01T00:00:00Z','2026-02-01T00:00:00Z']")).sql())
                .contains(" between ");
        for (String op : List.of("WITHIN_LAST", "MORE_THAN_AGO", "WITHIN_NEXT")) {
            assertThat(sql(attr("born", op, "'P7D'")).sql()).contains("as date)");
            assertThat(sql(attr("seen", op, "'PT7H'")).sql()).contains("as timestamptz)");
        }
    }

    @Test
    void dateTodayUsesPlatformTimeZone() {
        SqlFragment f = sql(attr("born", "WITHIN_NEXT", "'P7D'"));
        assertThat(f.params().values()).contains(LocalDate.parse("2026-06-16"), LocalDate.parse("2026-06-23"));
    }

    @Test
    void anniversariesIncludeLeapDayOnFeb28InCommonYears() {
        assertThat(AudienceSqlCompiler.anniversaries(LocalDate.parse("2027-02-27"), 1))
                .containsExactly("02-27", "02-28", "02-29");
        assertThat(AudienceSqlCompiler.anniversaries(LocalDate.parse("2027-02-26"), 1))
                .containsExactly("02-26", "02-27");
        assertThat(AudienceSqlCompiler.anniversaries(LocalDate.parse("2026-12-31"), 1))
                .containsExactly("12-31", "01-01");
        assertThat(sql(attr("born", "ANNIVERSARY_WITHIN_NEXT", "'P1D'")).sql()).contains(", 5) = any(string_to_array(");
    }

    @Test
    void behaviorOccurrencesAndWindows() {
        String head = "{'type':'behavior','event':'buy','occurrence':";
        assertThat(sql(head + "'ANY'}").sql()).contains("exists (select 1 from event e");
        assertThat(sql(head + "'COUNT','operator':'EQ','value':0}").sql()).contains("select count(*)");
        assertThat(sql(head + "'LAST_OCCURRED','operator':'MORE_THAN_AGO','value':'P90D'}").sql())
                .contains("max(e.occurred_at)");
        assertThat(sql(head + "'FIRST_OCCURRED','operator':'WITHIN_LAST','value':'P90D'}").sql())
                .contains("min(e.occurred_at)");
        assertThat(sql(head + "'ANY','time_window':{'kind':'ABSOLUTE','from':'2026-01-01T00:00:00Z',"
                        + "'to':'2026-02-01T00:00:00Z'}}").sql())
                .contains("e.occurred_at < ");
        for (String direction : List.of("BEFORE", "AFTER")) {
            SqlFragment f = sql(head + "'NEVER','time_window':{'kind':'PROFILE_RELATIVE','anchor_field':'born',"
                    + "'offset':'P7D','direction':'" + direction + "'}}");
            assertThat(f.sql()).contains("is not null and (not exists").contains("at time zone");
            assertThat(f.params().values()).contains("Asia/Taipei", 604800L);
        }
        for (String function : List.of("AVG", "MAX", "MIN", "DISTINCT_COUNT")) {
            assertThat(sql(head + "'AGGREGATE','operator':'BETWEEN','value':[1,2],'aggregation':{'function':'"
                            + function + "','field':'properties.amount'}}").sql())
                    .contains(" between ");
        }
    }

    @Test
    void referencedAudiencesAreInlinedWithPinnedVersion() {
        when(store.definition("A", 3)).thenReturn(Optional.of(definitionJson(attr("age", "GT", "1"))));
        SqlFragment f = compiler.memberSql(definition(segment("A", false), "A"), Map.of("A", 3), NOW);
        assertThat(f.sql()).contains("(not (").contains("and not (");
        verify(store).definition("A", 3);
        assertThatThrownBy(() -> sql(segment("missing", true))).isInstanceOf(ApiException.class);
    }

    @Test
    void conditionThatNoLongerFitsTheFieldTypeIsFalse() {
        assertThat(sql(attr("age", "CONTAINS", "'a'")).sql()).contains("(false and not false)");
        assertThat(sql(attr("unknown", "EQ", "'a'")).sql()).contains("(false and not false)");
    }
}
