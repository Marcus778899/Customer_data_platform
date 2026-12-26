package com.cdp.journey;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.Test;

import com.cdp.audience.AudienceVersions;
import com.cdp.field.DefinitionStatus;
import com.cdp.field.EventDefinition;
import com.cdp.field.FieldDefinition;
import com.cdp.field.FieldScope;
import com.cdp.field.FieldStore;
import com.cdp.field.Sensitivity;

class JourneyDependencyCheckTest {

    private final FieldStore fields = mock(FieldStore.class);
    private final AudienceVersions audiences = mock(AudienceVersions.class);
    private final JourneyDependencyCheck check =
            new JourneyDependencyCheck(fields, audiences, mock(JourneyDefinitionStore.class));

    private static Map<String, Object> node(String id, String type, Map<String, Object> config) {
        return Map.of("id", id, "type", type, "config", config);
    }

    private void event(String name, DefinitionStatus status) {
        EventDefinition definition = mock(EventDefinition.class);
        when(definition.status()).thenReturn(status);
        when(fields.findEvent(name)).thenReturn(Optional.of(definition));
    }

    private void field(FieldScope scope, String event, String key, Sensitivity sensitivity) {
        FieldDefinition definition = mock(FieldDefinition.class);
        when(definition.status()).thenReturn(DefinitionStatus.ACTIVE);
        when(definition.sensitivity()).thenReturn(sensitivity);
        when(fields.findByKey(scope, event, key)).thenReturn(Optional.of(definition));
    }

    private static Map<String, Object> attribute(String field) {
        return Map.of("type", "attribute", "field", field, "operator", "IS_NOT_NULL");
    }

    @Test
    void reportsUnenabledEventAndFieldsWithNodeAndPath() {
        Map<String, Object> draft = Map.of(
                "nodes",
                List.of(
                        node("src_1", "EventSourceNode", Map.of("event_name", "order")),
                        node("cond_1", "ConditionNode", Map.of("condition", attribute("tier")))),
                "settings",
                Map.of("goal", Map.of("condition", Map.of("type", "event", "event", "paid"))));

        List<Issue> issues = check.check(draft, "j1", null, false);

        assertThat(issues)
                .extracting(Issue::field)
                .containsExactly(
                        "definition.nodes[0].config.event_name",
                        "definition.nodes[1].config.condition.field",
                        "definition.settings.goal.condition.event");
        assertThat(issues).allSatisfy(i -> assertThat(i.message()).contains("欄位管理"));
    }

    @Test
    void restrictedFieldNeedsAdmin() {
        event("order", DefinitionStatus.ACTIVE);
        field(FieldScope.PROFILE, null, "national_id", Sensitivity.RESTRICTED);
        field(FieldScope.EVENT, "order", "amount", Sensitivity.INTERNAL);
        Map<String, Object> draft = Map.of(
                "nodes",
                List.of(
                        node("src_1", "EventSourceNode", Map.of("event_name", "order")),
                        node(
                                "cond_1",
                                "ConditionNode",
                                Map.of(
                                        "condition",
                                        Map.of(
                                                "op",
                                                "AND",
                                                "children",
                                                List.of(
                                                        attribute("national_id"),
                                                        attribute("trigger.properties.amount")))))));

        assertThat(check.check(draft, "j1", null, true)).isEmpty();
        assertThat(check.check(draft, "j1", null, false))
                .extracting(Issue::field)
                .containsExactly("definition.nodes[1].config.condition.children[0].field");
    }

    @Test
    void messagesUseDisplayNamesAndFallBackToCodes() {
        EventDefinition order = mock(EventDefinition.class);
        when(order.status()).thenReturn(DefinitionStatus.ACTIVE);
        when(order.displayName()).thenReturn("完成訂單");
        when(fields.findEvent("order")).thenReturn(Optional.of(order));
        FieldDefinition coupon = mock(FieldDefinition.class);
        when(coupon.status()).thenReturn(DefinitionStatus.DISABLED);
        when(coupon.displayName()).thenReturn("優惠券");
        when(fields.findByKey(FieldScope.EVENT, "order", "coupon")).thenReturn(Optional.of(coupon));
        Map<String, Object> draft = Map.of(
                "nodes",
                List.of(
                        node("src_1", "EventSourceNode", Map.of("event_name", "order")),
                        node("src_2", "EventSourceNode", Map.of("event_name", "unknown_event")),
                        node("cond_1", "ConditionNode", Map.of("condition", attribute("trigger.properties.coupon"))),
                        node("cond_2", "ConditionNode", Map.of("condition", attribute("tier")))));

        List<String> messages =
                check.check(draft, "j1", null, false).stream().map(Issue::message).toList();

        assertThat(messages).hasSize(3);
        assertThat(messages.get(0)).contains("unknown_event");
        assertThat(messages.get(1))
                .startsWith("事件「完成訂單」、「unknown_event」的屬性「優惠券」")
                .doesNotContain("coupon");
        assertThat(messages.get(2)).startsWith("欄位「tier」");
    }

    @Test
    void missingAudienceAndAudienceSourceAreReported() {
        when(audiences.pin(any())).thenReturn(Map.of());
        Map<String, Object> draft =
                Map.of("nodes", List.of(node("a_1", "AudienceSourceNode", Map.of("segment_id", "s1"))));

        assertThat(check.check(draft, "j1", null, true))
                .extracting(Issue::field)
                .containsExactly("definition.nodes[0].type", "definition.nodes[0].config.segment_id");
    }
}
