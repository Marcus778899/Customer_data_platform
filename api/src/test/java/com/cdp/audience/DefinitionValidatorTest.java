package com.cdp.audience;

import static com.cdp.audience.AudienceFixtures.attr;
import static com.cdp.audience.AudienceFixtures.definition;
import static com.cdp.audience.AudienceFixtures.field;
import static com.cdp.audience.AudienceFixtures.given;
import static com.cdp.audience.AudienceFixtures.givenEvent;
import static com.cdp.audience.AudienceFixtures.givenField;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import java.util.Set;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.cdp.common.web.FieldError;
import com.cdp.field.DataType;
import com.cdp.field.DefinitionStatus;
import com.cdp.field.FieldStore;
import com.cdp.field.Sensitivity;

class DefinitionValidatorTest {

    private final FieldStore store = mock(FieldStore.class);
    private final DefinitionValidator validator = new DefinitionValidator(store);

    @BeforeEach
    void dictionary() {
        givenField(store, "city", DataType.STRING);
        givenField(store, "age", DataType.NUMBER);
        givenField(store, "vip", DataType.BOOLEAN);
        givenField(store, "tier", DataType.ENUM);
        givenField(store, "tags", DataType.ARRAY);
        givenField(store, "born", DataType.DATE);
        givenField(store, "seen", DataType.DATETIME);
        given(store, field(null, "income", DataType.NUMBER, Sensitivity.RESTRICTED, DefinitionStatus.ACTIVE));
        given(store, field(null, "legacy", DataType.STRING, Sensitivity.PUBLIC, DefinitionStatus.DISABLED));
        givenEvent(store, "buy", DefinitionStatus.ACTIVE);
        givenEvent(store, "gone", DefinitionStatus.DISABLED);
        given(store, field("buy", "amount", DataType.NUMBER, Sensitivity.PUBLIC, DefinitionStatus.ACTIVE));
        given(store, field("buy", "kind", DataType.STRING, Sensitivity.PUBLIC, DefinitionStatus.ACTIVE));
        given(store, field("gone", "amount", DataType.NUMBER, Sensitivity.PUBLIC, DefinitionStatus.ACTIVE));
    }

    private DefinitionValidator.Result check(String tree, boolean admin, DefinitionValidator.Carried carried) {
        return validator.validate(definition(tree), admin, carried);
    }

    private void valid(String tree) {
        assertThat(check(tree, false, DefinitionValidator.Carried.NONE).errors()).as(tree).isEmpty();
    }

    private String invalid(String tree, String path) {
        var errors = check(tree, false, DefinitionValidator.Carried.NONE).errors();
        assertThat(errors).as(tree).extracting(FieldError::field).contains(path);
        return errors.get(0).message();
    }

    private static String behavior(String event, String occurrence, String rest) {
        return "{'type':'behavior','event':'" + event + "','occurrence':'" + occurrence + "'" + rest + "}";
    }

    @Test
    void attributeValuesByType() {
        valid(attr("city", "EQ", "'a'"));
        valid(attr("city", "IN", "['a','b']"));
        valid(attr("age", "BETWEEN", "[1,1]"));
        valid(attr("vip", "EQ", "true"));
        valid(attr("tier", "IN", "['GOLD']"));
        valid(attr("tags", "CONTAINS_ALL", "['5']"));
        valid(attr("tags", "NOT_CONTAINS", "'5'"));
        valid(attr("tags", "IS_EMPTY", null));
        valid(attr("born", "BETWEEN", "['2026-01-01','2026-01-02']"));
        valid(attr("born", "ANNIVERSARY_WITHIN_NEXT", "'P366D'"));
        valid(attr("seen", "BEFORE", "'2026-01-01T00:00:00+08:00'"));
        valid(attr("seen", "WITHIN_LAST", "'PT24H'"));

        String value = "definition.tree.value";
        invalid(attr("city", "EQ", "5"), value);
        invalid(attr("city", "EQ", "'a\\u0000'"), value);
        invalid(attr("city", "IN", "[]"), value);
        invalid(attr("city", "IS_NULL", "'a'"), value);
        invalid(attr("age", "GT", "'1'"), value);
        invalid(attr("age", "GT", "1e400"), value);
        invalid(attr("age", "BETWEEN", "[2,1]"), value);
        invalid(attr("vip", "EQ", "'true'"), value);
        invalid(attr("tier", "EQ", "'IRON'"), value);
        invalid(attr("tags", "CONTAINS_ANY", "[5]"), value);
        invalid(attr("born", "BEFORE", "'2026-02-30'"), value);
        invalid(attr("born", "WITHIN_LAST", "'PT24H'"), value);
        invalid(attr("born", "ANNIVERSARY_WITHIN_NEXT", "'P367D'"), value);
        invalid(attr("seen", "BEFORE", "'2026-01-01T00:00:00'"), value);
        invalid(attr("seen", "WITHIN_LAST", "'P3651D'"), value);
        invalid(attr("seen", "BETWEEN", "['2026-02-01T00:00:00Z','2026-01-01T00:00:00Z']"), value);
        invalid(attr("city", "GT", "1"), "definition.tree.operator");
        invalid(attr("nope", "EQ", "1"), "definition.tree.field");
        invalid(attr("x; --", "EQ", "1"), "definition.tree.field");
    }

    @Test
    void behaviorRules() {
        valid(behavior("buy", "ANY", ""));
        valid(behavior("buy", "COUNT", ",'operator':'BETWEEN','value':[0,2]"));
        valid(behavior("buy", "AGGREGATE",
                ",'operator':'GT','value':-1.5,'aggregation':{'function':'SUM','field':'properties.amount'}"));
        valid(behavior("buy", "LAST_OCCURRED", ",'operator':'MORE_THAN_AGO','value':'P90D'"));
        valid(behavior("buy", "ANY",
                ",'time_window':{'kind':'PROFILE_RELATIVE','anchor_field':'born','offset':'P1D','direction':'AFTER'}"));
        valid(behavior("buy", "ANY", ",'event_filter':" + attr("properties.kind", "EQ", "'a'")));

        invalid(behavior("nope", "ANY", ""), "definition.tree.event");
        invalid(behavior("buy", "MAYBE", ""), "definition.tree.occurrence");
        invalid(behavior("buy", "ANY", ",'operator':'GT','value':1"), "definition.tree.operator");
        invalid(behavior("buy", "COUNT", ",'operator':'GT','value':1.5"), "definition.tree.value");
        invalid(behavior("buy", "AGGREGATE", ",'operator':'GT','value':1"), "definition.tree.aggregation");
        invalid(behavior("buy", "AGGREGATE",
                ",'operator':'GT','value':1,'aggregation':{'function':'SUM','field':'properties.kind'}"),
                "definition.tree.aggregation.field");
        invalid(behavior("buy", "LAST_OCCURRED",
                ",'operator':'WITHIN_LAST','value':'P1D','time_window':{'kind':'RELATIVE','last':'P1D'}"),
                "definition.tree.time_window");
        invalid(behavior("buy", "ANY",
                ",'time_window':{'kind':'ABSOLUTE','from':'2026-01-01T00:00:00Z','to':'2026-01-01T00:00:00Z'}"),
                "definition.tree.time_window");
        invalid(behavior("buy", "ANY",
                ",'time_window':{'kind':'PROFILE_RELATIVE','anchor_field':'city','offset':'P1D','direction':'X'}"),
                "definition.tree.time_window.anchor_field");
        invalid(behavior("buy", "ANY", ",'event_filter':" + attr("kind", "EQ", "'a'")),
                "definition.tree.event_filter.field");
    }

    @Test
    void restrictedNeedsAdmin() {
        String tree = attr("income", "GT", "1");
        assertThat(invalid(tree, "definition.tree.field")).contains("管理員");
        assertThat(check(tree, true, DefinitionValidator.Carried.NONE).errors()).isEmpty();
    }

    @Test
    void disabledOnlyCarriesOver() {
        String legacy = attr("legacy", "EQ", "'a'");
        assertThat(invalid(legacy, "definition.tree.field")).contains("停用").doesNotContain("legacy");
        assertThat(check(legacy, false, new DefinitionValidator.Carried(Set.of("F_legacy"), Set.of())).errors())
                .isEmpty();

        String event = behavior("gone", "ANY", ",'event_filter':" + attr("properties.amount", "GT", "1"));
        invalid(event, "definition.tree.event");
        // 停用事件可沿用，但它的屬性只有上一版用過的可以
        assertThat(check(event, false, new DefinitionValidator.Carried(Set.of(), Set.of("gone"))).errors())
                .isNotEmpty();
        assertThat(check(event, false, new DefinitionValidator.Carried(Set.of("F_amount"), Set.of("gone")))
                        .errors())
                .isEmpty();
    }

    @Test
    void reportsFieldsUsed() {
        DefinitionValidator.Result result = check(
                behavior("buy", "AGGREGATE",
                        ",'operator':'GT','value':1,'aggregation':{'function':'DISTINCT_COUNT','field':'properties.kind'}"),
                false, DefinitionValidator.Carried.NONE);
        assertThat(result.fieldIds()).containsExactly("F_kind");
    }
}
