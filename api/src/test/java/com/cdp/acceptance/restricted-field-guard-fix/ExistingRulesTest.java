package com.cdp.acceptance.restrictedfieldguardfix;

import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.attr;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.group;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.journey;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.obj;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.segment;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.validate;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.Dictionary;
import com.cdp.engine.node.condition.ConditionEvaluator;
import com.cdp.field.DefinitionStatus;
import com.cdp.field.Sensitivity;
import com.cdp.journey.Issue;
import com.cdp.journey.JourneyDefinition;
import com.cdp.journey.JourneyNodeDefinition;
import com.cdp.journey.JourneyStatus;

/** 驗收條件 3 與禁區「已上線旅程的推進結果不可改變」：改之前就成立，改之後要一樣。 */
class ExistingRulesTest {

    private static final String CONDITION = "definition.nodes[3].config.condition";

    private static Dictionary dictionary() {
        return new Dictionary().event("order").event("paid").field(null, "city", Sensitivity.PUBLIC);
    }

    @Test
    void generalConditionsGroupsAndNotPassBothChecks() {
        Object tree = group("OR",
                group("NOT", attr("city")),
                group("AND", attr("city"), group("NOT", segment("s1"))));
        Map<String, Object> draft = journey(null, null, tree, attr("city"));

        assertThat(validate(draft)).isEmpty();
        assertThat(dictionary().audience("s1").check(draft, false)).isEmpty();
    }

    @Test
    void restrictedFieldUnderNotKeepsPathAndMessage() {
        Dictionary d = dictionary().field(null, "national_id", Sensitivity.RESTRICTED);
        Map<String, Object> draft = journey(null, null, group("NOT", attr("national_id")), null);

        assertThat(d.check(draft, false))
                .extracting(Issue::field, Issue::message)
                .containsExactly(tuple(CONDITION + ".children[0].field", "欄位「national_id」是高度敏感欄位，需由管理員設定。"));
        assertThat(d.check(draft, true)).isEmpty();
    }

    @Test
    void missingAudienceMessageIsUnchanged() {
        assertThat(dictionary().check(journey(null, null, group("NOT", segment("gone")), null), false))
                .extracting(Issue::field, Issue::message)
                .containsExactly(tuple(
                        CONDITION + ".children[0].segment_id", "找不到這個受眾，可能已被刪除，請改選別的受眾。"));
    }

    private static void live(Dictionary d, Object condition) {
        JourneyDefinition live = new JourneyDefinition(
                "j1", 1, "n", null, JourneyStatus.ACTIVE, Map.of(), "start",
                List.of(
                        new JourneyNodeDefinition("src_1", "EventSourceNode", null,
                                Map.of("event_name", "order"), Map.of()),
                        new JourneyNodeDefinition("cond_1", "ConditionNode", null,
                                Map.of("condition", condition), Map.of())),
                null, null);
        when(d.definitions.find("j1", 1)).thenReturn(Optional.of(live));
    }

    @Test
    void disabledFieldIsKeptOnlyWhenTheLiveVersionUsesIt() {
        Dictionary d = dictionary().field(null, "tier", DefinitionStatus.DISABLED, Sensitivity.PII, false);
        Map<String, Object> draft = journey(null, null, group("AND", attr("tier")), null);
        String message = "欄位「tier」尚未啟用或已停用，請管理員到欄位管理啟用。";

        assertThat(d.check(draft, false))
                .extracting(Issue::field, Issue::message)
                .containsExactly(tuple(CONDITION + ".children[0].field", message));

        live(d, attr("tier"));
        assertThat(d.check(draft, 1, false)).isEmpty();
    }

    @Test
    void restrictedFieldAlreadyLiveStillNeedsAnAdmin() {
        Dictionary d = dictionary()
                .field(null, "national_id", DefinitionStatus.DISABLED, Sensitivity.RESTRICTED, false);
        live(d, attr("national_id"));
        Map<String, Object> draft = journey(null, null, attr("national_id"), null);

        assertThat(d.check(draft, 1, false))
                .extracting(Issue::message)
                .containsExactly("欄位「national_id」是高度敏感欄位，需由管理員設定。");
        assertThat(d.check(draft, 1, true)).isEmpty();
    }

    @Test
    void structureMessagesAreUnchanged() {
        assertStructure(obj("op", "AND", "children", List.of()), ".children", "群組至少要有一個條件。");
        assertStructure(obj("op", "AND"), ".children", "群組至少要有一個條件。");
        assertStructure(obj("op", "OR", "children", "x"), ".children", "群組至少要有一個條件。");
        assertStructure(group("NOT", attr("city"), attr("city")), ".children", "NOT 恰好要有一個子條件。");
        assertStructure(group("XOR", attr("city")), ".op", "群組的 op 只支援 AND、OR、NOT。");
        assertStructure(
                obj("type", "segment", "segment_id", "s1", "is_member", true, "children", List.of()),
                "", "受眾條件須指定受眾（segment_id）與在或不在（is_member）。");
        assertStructure(obj("type", "behavior"), ".type", "本版條件只支援屬性比較（attribute）。");
    }

    private static void assertStructure(Object condition, String suffix, String message) {
        assertThat(validate(journey(null, null, condition, null)))
                .as("%s", condition)
                .extracting(Issue::field, Issue::message, Issue::nodeId)
                .containsExactly(tuple(CONDITION + suffix, message, "cond_1"));
    }

    /** 已上線定義裡的葉節點就算多帶 children，求值結果與記下的值照舊。 */
    @Test
    void evaluationOfALeafWithChildrenIsUnchanged() {
        Map<String, Object> leaf = attr("city");
        leaf.put("children", List.of(obj("type", "attribute", "field", "other", "operator", "IS_NOT_NULL")));

        ConditionEvaluator.Evaluation result =
                ConditionEvaluator.evaluate(leaf, field -> "city".equals(field) ? "x" : null);

        assertThat(result.matched()).isTrue();
        assertThat(result.evaluated()).containsExactly(Map.entry("city", "x"));
    }
}
