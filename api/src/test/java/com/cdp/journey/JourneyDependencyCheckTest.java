package com.cdp.journey;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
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
    private final JourneyDefinitionStore definitions = mock(JourneyDefinitionStore.class);
    private final JourneyDependencyCheck check = new JourneyDependencyCheck(fields, audiences, definitions);

    private static final String AUDIENCE_ONLY =
            "條件用到事件的屬性，但這個旅程用受眾進入，沒有事件可以比對。請改選客戶資料的欄位，或移除這個條件。";
    private static final String NO_EVENT_YET = "條件用到事件的屬性，但還沒選進入旅程的事件。請先選事件。";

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
    void missingAudienceOfAnAudienceSourceIsReported() {
        when(audiences.pin(any())).thenReturn(Map.of());
        Map<String, Object> draft =
                Map.of("nodes", List.of(node("a_1", "AudienceSourceNode", Map.of("segment_id", "s1"))));

        assertThat(check.check(draft, "j1", null, true))
                .extracting(Issue::field)
                .containsExactly("definition.nodes[0].config.segment_id");
    }

    // ---------- journeys.md §4.2：沒有事件可比對時的訊息 ----------

    /** 入口節點之後接一個用到 trigger.properties.amount 的條件節點，回傳條件節點那一筆的訊息。 */
    @SafeVarargs
    private List<String> triggerMessages(Map<String, Object>... entries) {
        when(audiences.pin(any())).thenReturn(Map.of("s1", 1));
        List<Map<String, Object>> nodes = new ArrayList<>(List.of(entries));
        nodes.add(node("cond_1", "ConditionNode", Map.of("condition", attribute("trigger.properties.amount"))));
        return check.check(Map.of("nodes", nodes), "j1", null, false).stream()
                .filter(i -> i.field().endsWith(".condition.field"))
                .map(Issue::message)
                .toList();
    }

    private static Map<String, Object> eventEntry(String eventName) {
        return node("src", "EventSourceNode", eventName == null ? Map.of() : Map.of("event_name", eventName));
    }

    private static Map<String, Object> audienceEntry() {
        return node("asrc", "AudienceSourceNode", Map.of("segment_id", "s1"));
    }

    @Test
    void withoutAnEntryNodeAsksToPickAnEvent() {
        assertThat(triggerMessages()).containsExactly(NO_EVENT_YET);
    }

    @Test
    void eventEntryWithoutAnEventNameAsksToPickAnEvent() {
        assertThat(triggerMessages(eventEntry(null))).containsExactly(NO_EVENT_YET);
        assertThat(triggerMessages(eventEntry(""))).containsExactly(NO_EVENT_YET);
        assertThat(triggerMessages(eventEntry("  "))).containsExactly(NO_EVENT_YET);
        assertThat(triggerMessages(eventEntry(null), eventEntry(" "))).containsExactly(NO_EVENT_YET);
    }

    @Test
    void audienceEntriesOnlyTellsToUseProfileFields() {
        assertThat(triggerMessages(audienceEntry())).containsExactly(AUDIENCE_ONLY);
        assertThat(triggerMessages(audienceEntry(), audienceEntry())).containsExactly(AUDIENCE_ONLY);
    }

    @Test
    void unselectedEventEntryWinsOverAudienceEntry() {
        assertThat(triggerMessages(eventEntry(null), audienceEntry())).containsExactly(NO_EVENT_YET);
        assertThat(triggerMessages(audienceEntry(), eventEntry("  "))).containsExactly(NO_EVENT_YET);
    }

    @Test
    void selectedEventKeepsTheDictionaryResultWithOrWithoutOtherEntries() {
        event("order", DefinitionStatus.ACTIVE);
        String original = "事件「order」的屬性「amount」尚未啟用或已停用，請管理員到欄位管理啟用。";

        assertThat(triggerMessages(eventEntry("order"))).containsExactly(original);
        assertThat(triggerMessages(eventEntry("order"), audienceEntry())).containsExactly(original);
        assertThat(triggerMessages(eventEntry(null), eventEntry("order"))).containsExactly(original);

        field(FieldScope.EVENT, "order", "amount", Sensitivity.INTERNAL);

        assertThat(triggerMessages(eventEntry("order"))).isEmpty();
        assertThat(triggerMessages(eventEntry("order"), audienceEntry())).isEmpty();
        assertThat(triggerMessages(eventEntry(null), eventEntry("order"))).isEmpty();
    }

    @Test
    void globalExitAndGroupLeavesAreReportedEach() {
        when(audiences.pin(any())).thenReturn(Map.of("s1", 1));
        Map<String, Object> group = Map.of(
                "op", "AND",
                "children", List.of(attribute("trigger.properties.amount"), attribute("trigger.properties.coupon")));
        Map<String, Object> draft = Map.of(
                "nodes",
                List.of(audienceEntry(), node("cond_1", "ConditionNode", Map.of("condition", group))),
                "settings",
                Map.of("global_exit", Map.of("conditions", List.of(attribute("trigger.properties.amount")))));

        assertThat(check.check(draft, "j1", null, true))
                .extracting(Issue::field, Issue::message, Issue::nodeId)
                .containsExactly(
                        tuple("definition.nodes[1].config.condition.children[0].field", AUDIENCE_ONLY, "cond_1"),
                        tuple("definition.nodes[1].config.condition.children[1].field", AUDIENCE_ONLY, "cond_1"),
                        tuple("definition.settings.global_exit.conditions[0].field", AUDIENCE_ONLY, null));
    }

    @Test
    void propertyOfTheLiveVersionIsNotCarriedIntoADraftWithoutAnEvent() {
        Map<String, Object> condition = Map.of("condition", attribute("trigger.properties.amount"));
        JourneyDefinition live = new JourneyDefinition(
                "j1", 1, "n", null, JourneyStatus.ACTIVE, Map.of(), "start",
                List.of(
                        new JourneyNodeDefinition("src", "EventSourceNode", null, Map.of("event_name", "order"), Map.of()),
                        new JourneyNodeDefinition("cond_1", "ConditionNode", null, condition, Map.of())),
                null, null);
        when(definitions.find("j1", 1)).thenReturn(Optional.of(live));
        when(audiences.pin(any())).thenReturn(Map.of("s1", 1));
        Map<String, Object> draft =
                Map.of("nodes", List.of(audienceEntry(), node("cond_1", "ConditionNode", condition)));

        assertThat(check.check(draft, "j1", 1, false))
                .extracting(Issue::message)
                .containsExactly(AUDIENCE_ONLY);
    }

    /** 受眾入口、沒選事件的入口各一次：等事件節點（篩選 properties.amount）加條件節點（客戶屬性、事件屬性各一）。 */
    private List<Issue> waitAndConditionIssues(Map<String, Object> entry) {
        when(audiences.pin(any())).thenReturn(Map.of("s1", 1));
        Map<String, Object> wait = node(
                "wait",
                "WaitForEventNode",
                Map.of("event_name", "paid", "event_filter", attribute("properties.amount")));
        Map<String, Object> condition = Map.of(
                "op", "AND", "children", List.of(attribute("tier"), attribute("trigger.properties.amount")));
        return check.check(
                Map.of("nodes", List.of(entry, wait, node("cond_1", "ConditionNode", Map.of("condition", condition)))),
                "j1",
                null,
                false);
    }

    @Test
    void withoutAnEntryEventOnlyTheTriggerPropertySentenceChanges() {
        event("paid", DefinitionStatus.ACTIVE);
        String base = "definition.nodes[2].config.condition.children";

        for (var scenario : Map.of(audienceEntry(), AUDIENCE_ONLY, eventEntry(null), NO_EVENT_YET).entrySet()) {
            assertThat(waitAndConditionIssues(scenario.getKey()))
                    .extracting(Issue::field, Issue::message)
                    .containsExactly(
                            tuple(
                                    "definition.nodes[1].config.event_filter.field",
                                    "事件「paid」的屬性「amount」尚未啟用或已停用，請管理員到欄位管理啟用。"),
                            tuple(base + "[0].field", "欄位「tier」尚未啟用或已停用，請管理員到欄位管理啟用。"),
                            tuple(base + "[1].field", scenario.getValue()));
        }
    }

    @Test
    void theWaitedEventIsNotAnEntryEvent() {
        event("paid", DefinitionStatus.ACTIVE);
        field(FieldScope.EVENT, "paid", "amount", Sensitivity.INTERNAL);
        field(FieldScope.PROFILE, null, "tier", Sensitivity.INTERNAL);

        for (var scenario : Map.of(audienceEntry(), AUDIENCE_ONLY, eventEntry(null), NO_EVENT_YET).entrySet()) {
            assertThat(waitAndConditionIssues(scenario.getKey()))
                    .extracting(Issue::field, Issue::message)
                    .containsExactly(
                            tuple("definition.nodes[2].config.condition.children[1].field", scenario.getValue()));
        }
    }

    /** 停用的高度敏感欄位：沒有任何可用的事件時，維持「尚未啟用」那句；另一個入口可用時改說高度敏感。 */
    @Test
    void disabledRestrictedPropertyPicksTheMessageByWhatElseIsAvailable() {
        event("order", DefinitionStatus.ACTIVE);
        event("paid", DefinitionStatus.ACTIVE);
        FieldDefinition disabled = mock(FieldDefinition.class);
        when(disabled.status()).thenReturn(DefinitionStatus.DISABLED);
        when(disabled.sensitivity()).thenReturn(Sensitivity.RESTRICTED);
        when(fields.findByKey(FieldScope.EVENT, "order", "coupon")).thenReturn(Optional.of(disabled));
        Map<String, Object> draft = Map.of(
                "nodes",
                List.of(
                        node("src_1", "EventSourceNode", Map.of("event_name", "order")),
                        node("src_2", "EventSourceNode", Map.of("event_name", "paid")),
                        node("cond_1", "ConditionNode",
                                Map.of("condition", attribute("trigger.properties.coupon")))));

        assertThat(check.check(draft, "j1", null, false))
                .extracting(Issue::message)
                .singleElement()
                .asString()
                .contains("尚未啟用或已停用");

        field(FieldScope.EVENT, "paid", "coupon", Sensitivity.PUBLIC);

        assertThat(check.check(draft, "j1", null, false))
                .extracting(Issue::message)
                .singleElement()
                .asString()
                .contains("是高度敏感欄位");
        assertThat(check.check(draft, "j1", null, true)).isEmpty();
    }

    @Test
    void aLeafWithChildrenIsStillLookedUp() {
        field(FieldScope.PROFILE, null, "national_id", Sensitivity.RESTRICTED);
        Map<String, Object> leaf = Map.of(
                "type", "attribute", "field", "national_id", "operator", "IS_NOT_NULL", "children", List.of());
        Map<String, Object> draft = Map.of("nodes", List.of(node("cond_1", "ConditionNode", Map.of("condition", leaf))));

        assertThat(check.check(draft, "j1", null, false))
                .extracting(Issue::field)
                .containsExactly("definition.nodes[0].config.condition.field");
    }
}
