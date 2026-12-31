package com.cdp.engine.node.condition;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

class ConditionGroupTest {

    private static Map<String, Object> attribute(String field) {
        return Map.of("type", "attribute", "field", field, "operator", "IS_NOT_NULL");
    }

    @Test
    void onlyAStringOpMakesAGroup() {
        assertThat(ConditionEvaluator.isGroup(Map.of("op", "AND"))).isTrue();
        assertThat(ConditionEvaluator.isGroup(Map.of("op", "XOR", "children", List.of()))).isTrue();
        assertThat(ConditionEvaluator.isGroup(Map.of("children", List.of()))).isFalse();
        assertThat(ConditionEvaluator.isGroup(Map.of("op", 1, "children", List.of()))).isFalse();
    }

    @Test
    void walkersReadALeafWithChildrenAsALeaf() {
        Map<String, Object> leaf = Map.of(
                "type", "attribute", "field", "city", "operator", "IS_NOT_NULL",
                "children", List.of(attribute("decoy")));

        assertThat(ConditionEvaluator.fieldsOf(leaf)).containsExactly("city");
        assertThat(ConditionEvaluator.profileFieldsOf(leaf)).containsExactly("city");
    }

    /** 群組沒有子條件清單時，求值不讀任何欄位，預查清單也不列。 */
    @Test
    void aGroupWithoutAChildListUsesNothing() {
        Map<String, Object> group = Map.of("op", "AND", "type", "segment", "segment_id", "s1", "field", "city");

        assertThat(ConditionEvaluator.fieldsOf(group)).isEmpty();
        assertThat(ConditionEvaluator.segmentIdsOf(group)).isEmpty();
        assertThat(ConditionEvaluator.evaluate(group, field -> "x").matched()).isFalse();
    }
}
