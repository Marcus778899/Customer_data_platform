package com.cdp.field;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 一份旅程定義引用了哪些事件與屬性（journeys.md §4 的欄位根）。與 V16 回填的 SQL 同一套規則。
 */
final class JourneyReferences {

    private static final String PROPERTIES = "properties.";
    private static final String TRIGGER = "trigger.properties.";
    private static final int MAX_DEPTH = 10;

    private JourneyReferences() {}

    /** eventName 為空字串 = 客戶屬性；key 為空字串 = 事件本身。 */
    record Ref(String eventName, String key) {}

    static Set<Ref> of(Map<String, Object> settings, List<Map<String, Object>> nodes) {
        Set<Ref> out = new LinkedHashSet<>();
        List<String> sources = new ArrayList<>();
        List<String> conditionFields = new ArrayList<>();
        for (Map<String, Object> node : nodes == null ? List.<Map<String, Object>>of() : nodes) {
            Map<?, ?> config = map(node.get("config"));
            String type = String.valueOf(node.get("type"));
            if (("EventSourceNode".equals(type) || "WaitForEventNode".equals(type))
                    && config.get("event_name") instanceof String event) {
                out.add(new Ref(event, ""));
                if ("EventSourceNode".equals(type)) {
                    sources.add(event);
                }
                List<String> filterFields = new ArrayList<>();
                fields(config.get("event_filter"), filterFields, 0);
                for (String f : filterFields) {
                    if (f.startsWith(PROPERTIES)) {
                        out.add(new Ref(event, f.substring(PROPERTIES.length())));
                    }
                }
            } else if ("ConditionNode".equals(type)) {
                fields(config.get("condition"), conditionFields, 0);
            }
        }
        Map<?, ?> root = settings == null ? Map.of() : settings;
        Map<?, ?> goal = map(map(root.get("goal")).get("condition"));
        if ("event".equals(goal.get("type")) && goal.get("event") instanceof String event) {
            out.add(new Ref(event, ""));
        }
        if (map(root.get("global_exit")).get("conditions") instanceof List<?> exits) {
            for (Object c : exits) {
                Map<?, ?> condition = map(c);
                if ("event".equals(condition.get("type")) && condition.get("event") instanceof String event) {
                    out.add(new Ref(event, ""));
                }
                fields(condition, conditionFields, 0);
            }
        }
        if (map(root.get("reentry")).get("dedup_key_path") instanceof String path
                && path.startsWith("$." + TRIGGER)) {
            conditionFields.add(path.substring(2));
        }
        for (String f : conditionFields) {
            if (f.startsWith(TRIGGER)) {
                for (String event : sources) {
                    out.add(new Ref(event, f.substring(TRIGGER.length())));
                }
            } else {
                out.add(new Ref("", f));
            }
        }
        return out;
    }

    private static void fields(Object node, List<String> out, int depth) {
        Map<?, ?> m = map(node);
        if (depth > MAX_DEPTH) {
            return;
        }
        if (m.get("field") instanceof String f) {
            out.add(f);
        }
        if (m.get("children") instanceof List<?> children) {
            for (Object child : children) {
                fields(child, out, depth + 1);
            }
        }
    }

    private static Map<?, ?> map(Object o) {
        return o instanceof Map<?, ?> m ? m : Map.of();
    }
}
