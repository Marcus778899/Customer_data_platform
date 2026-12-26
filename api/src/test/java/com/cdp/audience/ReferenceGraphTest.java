package com.cdp.audience;

import static com.cdp.audience.AudienceFixtures.attr;
import static com.cdp.audience.AudienceFixtures.definition;
import static com.cdp.audience.AudienceFixtures.segment;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
import java.util.Map;

import org.junit.jupiter.api.Test;

class ReferenceGraphTest {

    private static final Definition LEAF = definition(attr("city", "IS_NULL", null));

    private static Definition ref(String id) {
        return definition(segment(id, true));
    }

    private static ReferenceGraph graph(Map<String, Definition> definitions) {
        Map<String, ReferenceGraph.Entry> entries = new LinkedHashMap<>();
        definitions.forEach((id, d) -> entries.put(id, new ReferenceGraph.Entry("名" + id, d)));
        return new ReferenceGraph(entries);
    }

    /** 0 是單一葉節點，1～5 依序引用前一個。 */
    private static Map<String, Definition> chain() {
        Map<String, Definition> chain = new LinkedHashMap<>();
        chain.put("0", LEAF);
        for (int i = 1; i <= 5; i++) {
            chain.put(String.valueOf(i), ref(String.valueOf(i - 1)));
        }
        return chain;
    }

    @Test
    void cycleListsNamesInReferenceOrder() {
        ReferenceGraph g = graph(Map.of("a", LEAF, "b", ref("a"), "c", definition(
                attr("city", "IS_NULL", null), "b")));
        assertThat(g.cycle("a")).isEmpty();
        g.put("a", "名a", ref("c"));
        assertThat(g.cycle("a")).containsExactly("名a", "名c", "名b", "名a");
        g.put("a", "名a", ref("a"));
        assertThat(g.cycle("a")).containsExactly("名a", "名a");
    }

    @Test
    void levelsAndExpandedLeaves() {
        ReferenceGraph g = graph(chain());
        assertThat(g.referenceLevels(ref("4"))).isEqualTo(5);
        assertThat(g.withinLimits(ref("4"))).isTrue();
        assertThat(g.withinLimits(ref("5"))).isFalse();
        assertThat(g.expandedLeaves(definition(
                "{'op':'AND','children':[" + segment("1", true) + "," + segment("2", false) + "]}", "3")))
                .isEqualTo(3);
    }

    @Test
    void changingABaseReportsDependentsOverTheLimit() {
        Map<String, Definition> definitions = chain();
        definitions.put("x", LEAF);
        ReferenceGraph g = graph(definitions);
        assertThat(g.overLimitDependents("0")).isEmpty();
        g.put("0", "名0", ref("x"));
        assertThat(g.overLimitDependents("0")).containsExactly("名5");
    }
}
