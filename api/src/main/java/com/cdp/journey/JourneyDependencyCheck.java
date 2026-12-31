package com.cdp.journey;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.BiConsumer;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import org.springframework.stereotype.Component;

import com.cdp.audience.AudienceVersions;
import com.cdp.engine.node.condition.ConditionEvaluator;
import com.cdp.field.DefinitionStatus;
import com.cdp.field.EventDefinition;
import com.cdp.field.FieldDefinition;
import com.cdp.field.FieldScope;
import com.cdp.field.FieldStore;
import com.cdp.field.Sensitivity;

/**
 * 旅程定義裡需要查資料庫的檢查（journeys.md §4.2「字典檢查」、fields.md §3、§4），validate、送審、核准共用；結構檢查在
 * {@link JourneyGraphValidator}。
 */
@Component
public class JourneyDependencyCheck {

    private static final Pattern KEY = Pattern.compile("^[a-z][a-z0-9_]*$");
    private static final String PROPERTIES = "properties.";
    private static final String TRIGGER = "trigger.properties.";
    private static final int MAX_DEPTH = 10;
    private static final String NO_EVENT_AUDIENCE_ENTRY =
            "條件用到事件的屬性，但這個旅程用受眾進入，沒有事件可以比對。請改選客戶資料的欄位，或移除這個條件。";
    private static final String NO_EVENT_SELECTED = "條件用到事件的屬性，但還沒選進入旅程的事件。請先選事件。";

    private final FieldStore fields;
    private final AudienceVersions audiences;
    private final JourneyDefinitionStore definitions;

    public JourneyDependencyCheck(FieldStore fields, AudienceVersions audiences, JourneyDefinitionStore definitions) {
        this.fields = fields;
        this.audiences = audiences;
        this.definitions = definitions;
    }

    /**
     * @param liveVersion 線上版本（沒發佈過為 null）：它已經在用的項目即使後來停用仍可沿用
     * @param admin 呼叫者是不是管理員（高度敏感欄位只有管理員能用）
     */
    public List<Issue> check(Map<String, Object> definition, String journeyId, Integer liveVersion, boolean admin) {
        Set<String> carried = new HashSet<>();
        if (liveVersion != null) {
            definitions.find(journeyId, liveVersion)
                    .ifPresent(live -> uses(asMap(live)).forEach(u -> u.events().forEach(
                            event -> carried.add(carryKey(u.scope(), event, u.key())))));
        }
        List<Issue> issues = new ArrayList<>();
        for (Use use : uses(definition)) {
            // 只有 trigger.properties 會沒有事件可比對，這時不查字典
            Optional<String> problem = use.events().isEmpty()
                    ? Optional.of(noEventMessage(definition))
                    : dictionary(use, carried, admin);
            problem.ifPresent(
                    message -> issues.add(new Issue(use.field(), message, null, use.nodeId())));
        }
        audienceIssues(definition, issues);
        return issues;
    }

    // ---------- 受眾 ----------

    private void audienceIssues(Map<String, Object> definition, List<Issue> issues) {
        record Reference(String segmentId, String field, String nodeId) {}
        List<Reference> references = new ArrayList<>();
        List<?> nodes = list(definition.get("nodes"));
        for (int i = 0; i < nodes.size(); i++) {
            Map<?, ?> node = map(nodes.get(i));
            Map<?, ?> config = map(node.get("config"));
            String nodeId = node.get("id") instanceof String s ? s : null;
            String base = "definition.nodes[" + i + "]";
            Object type = node.get("type");
            if ("EventSourceNode".equals(type) && config.get("profile_filter") instanceof Map<?, ?> filter
                    && filter.get("segment_id") instanceof String id) {
                references.add(new Reference(id, base + ".config.profile_filter.segment_id", nodeId));
            } else if ("ConditionNode".equals(type)) {
                leaves(config.get("condition"), base + ".config.condition", 0, (leaf, path) -> {
                    if ("segment".equals(leaf.get("type")) && leaf.get("segment_id") instanceof String id) {
                        references.add(new Reference(id, path + ".segment_id", nodeId));
                    }
                });
            } else if ("AudienceSourceNode".equals(type)) {
                if (config.get("segment_id") instanceof String id) {
                    references.add(new Reference(id, base + ".config.segment_id", nodeId));
                }
            }
        }
        if (references.isEmpty()) {
            return;
        }
        Map<String, Integer> existing = audiences.pin(references.stream().map(Reference::segmentId).toList());
        for (Reference r : references) {
            if (!existing.containsKey(r.segmentId())) {
                issues.add(new Issue(r.field(), "找不到這個受眾，可能已被刪除，請改選別的受眾。", null, r.nodeId()));
            }
        }
    }

    // ---------- 字典 ----------

    /** 定義裡的一處引用。scope 為 null = 事件本身；trigger.properties 的 events 是全部事件來源的事件（任一個有即可）。 */
    private record Use(FieldScope scope, List<String> events, String key, String field, String nodeId) {}

    private static String carryKey(FieldScope scope, String event, String key) {
        return scope + "/" + event + "/" + key;
    }

    /** journeys.md §4.2 判斷順序表第 2、3 列（第 1 列有事件可比對，走一般的字典檢查）。 */
    private static String noEventMessage(Map<String, Object> definition) {
        Set<Object> types = list(definition.get("nodes")).stream()
                .<Object>map(n -> map(n).get("type"))
                .collect(Collectors.toSet());
        return !types.contains("EventSourceNode") && types.contains("AudienceSourceNode")
                ? NO_EVENT_AUDIENCE_ENTRY
                : NO_EVENT_SELECTED;
    }

    private Optional<String> dictionary(Use use, Set<String> carried, boolean admin) {
        if (use.scope() == null) {
            String name = use.events().get(0);
            Optional<EventDefinition> event = fields.findEvent(name);
            boolean usable = event.isPresent()
                    && usable(event.get().status(), carried.contains(carryKey(null, name, null)));
            return usable
                    ? Optional.empty()
                    : Optional.of("事件「" + eventLabel(name) + "」尚未啟用或已停用，請管理員到欄位管理啟用。");
        }
        boolean available = false;
        boolean restricted = false;
        String displayName = null;
        for (String event : use.events()) {
            boolean kept = carried.contains(carryKey(use.scope(), event, use.key()));
            Optional<FieldDefinition> field = fields.findByKey(use.scope(), event, use.key());
            if (field.isEmpty()) {
                continue;
            }
            if (displayName == null) {
                displayName = field.get().displayName();
            }
            // 敏感與否要在跳過停用項目之前看：執行時讀哪個入口事件的值不固定，任一個是高度敏感就擋
            restricted |= field.get().sensitivity() == Sensitivity.RESTRICTED && !admin;
            available |= usable(field.get().status(), kept)
                    && (event == null
                            || fields.findEvent(event).map(e -> usable(e.status(), kept)).orElse(false));
        }
        if (available && !restricted) {
            return Optional.empty();
        }
        String subject = subject(use, displayName == null ? use.key() : displayName);
        return Optional.of(available
                ? subject + "是高度敏感欄位，需由管理員設定。"
                : subject + "尚未啟用或已停用，請管理員到欄位管理啟用。");
    }

    /** 訊息裡的主詞：客戶屬性是「欄位」，事件屬性帶上所屬事件。畫面原樣顯示，所以用顯示名稱。 */
    private String subject(Use use, String label) {
        if (use.scope() != FieldScope.EVENT) {
            return "欄位「" + label + "」";
        }
        String events = use.events().stream()
                .map(name -> "「" + eventLabel(name) + "」")
                .collect(Collectors.joining("、"));
        return "事件" + events + "的屬性「" + label + "」";
    }

    /** 事件的顯示名稱；沒有才用代碼。 */
    private String eventLabel(String name) {
        return fields.findEvent(name).map(EventDefinition::displayName).orElse(name);
    }

    /** ACTIVE 可以新選；停用的只有線上版本已在用時可沿用。 */
    private static boolean usable(DefinitionStatus status, boolean carried) {
        return status == DefinitionStatus.ACTIVE || (carried && status == DefinitionStatus.DISABLED);
    }

    private static List<Use> uses(Map<String, Object> definition) {
        List<Use> out = new ArrayList<>();
        List<?> nodes = list(definition.get("nodes"));
        List<String> sources = nodes.stream()
                .map(JourneyDependencyCheck::map)
                .filter(n -> "EventSourceNode".equals(n.get("type")))
                .map(n -> map(n.get("config")).get("event_name"))
                .filter(e -> e instanceof String s && !s.isBlank())
                .map(String.class::cast)
                .distinct()
                .toList();
        for (int i = 0; i < nodes.size(); i++) {
            Map<?, ?> node = map(nodes.get(i));
            Map<?, ?> config = map(node.get("config"));
            String nodeId = node.get("id") instanceof String s ? s : null;
            String base = "definition.nodes[" + i + "].config";
            Object type = node.get("type");
            if (("EventSourceNode".equals(type) || "WaitForEventNode".equals(type))
                    && config.get("event_name") instanceof String event && !event.isBlank()) {
                out.add(new Use(null, List.of(event), null, base + ".event_name", nodeId));
                leaves(config.get("event_filter"), base + ".event_filter", 0, (leaf, path) -> {
                    String key = key(leaf, PROPERTIES);
                    if (key != null) {
                        out.add(new Use(FieldScope.EVENT, List.of(event), key, path + ".field", nodeId));
                    }
                });
            } else if ("ConditionNode".equals(type)) {
                leaves(config.get("condition"), base + ".condition", 0,
                        (leaf, path) -> progressField(leaf, path, nodeId, sources, out));
            }
        }
        Map<?, ?> settings = map(definition.get("settings"));
        Map<?, ?> goal = map(map(settings.get("goal")).get("condition"));
        if ("event".equals(goal.get("type")) && goal.get("event") instanceof String event && !event.isBlank()) {
            out.add(new Use(null, List.of(event), null, "definition.settings.goal.condition.event", null));
        }
        List<?> exits = list(map(settings.get("global_exit")).get("conditions"));
        for (int i = 0; i < exits.size(); i++) {
            Map<?, ?> condition = map(exits.get(i));
            String path = "definition.settings.global_exit.conditions[" + i + "]";
            if ("event".equals(condition.get("type"))) {
                if (condition.get("event") instanceof String event && !event.isBlank()) {
                    out.add(new Use(null, List.of(event), null, path + ".event", null));
                }
            } else {
                leaves(condition, path, 0, (leaf, p) -> progressField(leaf, p, null, sources, out));
            }
        }
        return out;
    }

    private static void progressField(
            Map<?, ?> leaf, String path, String nodeId, List<String> sources, List<Use> out) {
        String trigger = key(leaf, TRIGGER);
        if (trigger != null) {
            // sources 是空的 = 沒有任何事件能提供這個屬性
            out.add(new Use(FieldScope.EVENT, sources, trigger, path + ".field", nodeId));
            return;
        }
        String profile = key(leaf, "");
        if (profile != null) {
            out.add(new Use(FieldScope.PROFILE, java.util.Collections.singletonList(null), profile,
                    path + ".field", nodeId));
        }
    }

    /** 屬性葉節點的鍵（去掉 prefix 後須合代碼規則），否則 null。 */
    private static String key(Map<?, ?> leaf, String prefix) {
        if (!"attribute".equals(leaf.get("type")) || !(leaf.get("field") instanceof String f) || !f.startsWith(prefix)) {
            return null;
        }
        String key = f.substring(prefix.length());
        return KEY.matcher(key).matches() ? key : null;
    }

    private static void leaves(Object node, String path, int depth, BiConsumer<Map<?, ?>, String> visit) {
        if (!(node instanceof Map<?, ?> m) || depth > MAX_DEPTH) {
            return;
        }
        if (!ConditionEvaluator.isGroup(m)) {
            visit.accept(m, path);
        } else if (m.get("children") instanceof List<?> children) {
            for (int i = 0; i < children.size(); i++) {
                leaves(children.get(i), path + ".children[" + i + "]", depth + 1, visit);
            }
        }
    }

    private static Map<String, Object> asMap(JourneyDefinition d) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("settings", d.settings());
        out.put("nodes", d.nodes().stream()
                .map(n -> {
                    Map<String, Object> node = new LinkedHashMap<>();
                    node.put("id", n.id());
                    node.put("type", n.type());
                    node.put("config", n.config());
                    return node;
                })
                .toList());
        return out;
    }

    private static Map<?, ?> map(Object o) {
        return o instanceof Map<?, ?> m ? m : Map.of();
    }

    private static List<?> list(Object o) {
        return o instanceof List<?> l ? l : List.of();
    }
}
