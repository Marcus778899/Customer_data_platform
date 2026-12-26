package com.cdp.journey;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.cdp.engine.node.condition.ConditionEvaluator;

/** 旅程定義直接引用的受眾（journeys.md §4.2 的三種用法）。格式不合的略過（由 validate 擋）。 */
public final class JourneySegments {

    private JourneySegments() {}

    /** definition 為 JSON 解析後的草稿內容。 */
    public static Set<String> of(Map<String, Object> definition) {
        Set<String> out = new LinkedHashSet<>();
        if (definition.get("nodes") instanceof List<?> nodes) {
            for (Object o : nodes) {
                if (o instanceof Map<?, ?> node && node.get("config") instanceof Map<?, ?> config) {
                    collect(node.get("type"), config, out);
                }
            }
        }
        return out;
    }

    static void collect(Object type, Map<?, ?> config, Set<String> out) {
        if ("EventSourceNode".equals(type)) {
            if (ConditionEvaluator.isSegmentLeaf(config.get("profile_filter"))) {
                out.add((String) ((Map<?, ?>) config.get("profile_filter")).get("segment_id"));
            }
        } else if ("ConditionNode".equals(type)) {
            out.addAll(ConditionEvaluator.segmentIdsOf(config.get("condition")));
        } else if ("AudienceSourceNode".equals(type) && config.get("segment_id") instanceof String id && !id.isBlank()) {
            out.add(id);
        }
    }
}
