package com.cdp.acceptance.restrictedfieldguardfix;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.cdp.audience.AudienceVersions;
import com.cdp.field.DataType;
import com.cdp.field.DefinitionStatus;
import com.cdp.field.EventDefinition;
import com.cdp.field.FieldDefinition;
import com.cdp.field.FieldScope;
import com.cdp.field.FieldStore;
import com.cdp.field.Sensitivity;
import com.cdp.journey.Issue;
import com.cdp.journey.JourneyDefinitionStore;
import com.cdp.journey.JourneyDependencyCheck;
import com.cdp.journey.JourneyGraphValidator;

/** 不需要 Docker 的共用件：假字典（記下查了哪些欄位與受眾）與旅程定義組裝。 */
final class GuardFixtures {

    static final String NEEDS_ADMIN = "需由管理員設定";

    /** 假字典。沒登記的事件與欄位查不到。 */
    static final class Dictionary {

        /** 字典檢查查過的欄位，寫成條件裡的寫法。 */
        final List<String> lookedUp = new ArrayList<>();
        final List<String> pinned = new ArrayList<>();
        private final Map<String, FieldDefinition> fields = new HashMap<>();
        private final Map<String, EventDefinition> events = new HashMap<>();
        private final Map<String, Integer> audiences = new HashMap<>();
        final FieldStore store = mock(FieldStore.class);
        final AudienceVersions versions = mock(AudienceVersions.class);
        final JourneyDefinitionStore definitions = mock(JourneyDefinitionStore.class);

        @SuppressWarnings("unchecked")
        Dictionary() {
            when(store.findEvent(anyString()))
                    .thenAnswer(i -> Optional.ofNullable(events.get(i.<String>getArgument(0))));
            when(store.findByKey(any(), any(), anyString())).thenAnswer(i -> {
                FieldScope scope = i.getArgument(0);
                String key = i.getArgument(2);
                lookedUp.add(scope == FieldScope.PROFILE ? key : "trigger.properties." + key);
                return Optional.ofNullable(fields.get(scope + "/" + i.getArgument(1) + "/" + key));
            });
            when(versions.pin(any())).thenAnswer(i -> {
                Collection<String> ids = i.getArgument(0);
                pinned.addAll(ids);
                Map<String, Integer> out = new HashMap<>(audiences);
                out.keySet().retainAll(ids);
                return out;
            });
        }

        Dictionary event(String name, DefinitionStatus status) {
            events.put(name, new EventDefinition(name, null, null, status, false, null, null, null, null));
            return this;
        }

        Dictionary event(String name) {
            return event(name, DefinitionStatus.ACTIVE);
        }

        /** event 為 null = 客戶屬性。 */
        Dictionary field(
                String event, String key, DefinitionStatus status, Sensitivity sensitivity, boolean needsReview) {
            FieldScope scope = event == null ? FieldScope.PROFILE : FieldScope.EVENT;
            fields.put(
                    scope + "/" + event + "/" + key,
                    new FieldDefinition(
                            "id_" + event + "_" + key, scope, event, key, null, DataType.STRING, sensitivity,
                            List.of(), null, status, needsReview, null, null, null, null));
            return this;
        }

        Dictionary field(String event, String key, Sensitivity sensitivity) {
            return field(event, key, DefinitionStatus.ACTIVE, sensitivity, false);
        }

        Dictionary audience(String id) {
            audiences.put(id, 1);
            return this;
        }

        List<Issue> check(Map<String, Object> definition, Integer liveVersion, boolean admin) {
            return new JourneyDependencyCheck(store, versions, definitions)
                    .check(definition, "j1", liveVersion, admin);
        }

        List<Issue> check(Map<String, Object> definition, boolean admin) {
            return check(definition, null, admin);
        }
    }

    static List<Issue> validate(Map<String, Object> definition) {
        return new JourneyGraphValidator().validate(definition).errors();
    }

    // ---------- 條件 ----------

    static Map<String, Object> obj(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) {
            m.put((String) kv[i], kv[i + 1]);
        }
        return m;
    }

    static Map<String, Object> attr(String field) {
        return obj("type", "attribute", "field", field, "operator", "EQ", "value", "x");
    }

    static Map<String, Object> segment(String id) {
        return obj("type", "segment", "segment_id", id, "is_member", true);
    }

    static Map<String, Object> group(String op, Object... children) {
        return obj("op", op, "children", new ArrayList<>(Arrays.asList(children)));
    }

    // ---------- 定義 ----------

    static Map<String, Object> node(
            String id, String type, Map<String, Object> config, Map<String, Object> outputs) {
        return obj("id", id, "type", type, "name", null, "config", config, "outputs", outputs);
    }

    /**
     * 結構合法的旅程：start → src_1（order）→ wait_ev（paid）→ cond_1 → end_1。節點索引固定 0～4；
     * 傳 null 的篩選不設，exit 傳 null 不設隨時退出。
     */
    static Map<String, Object> journey(Object entryFilter, Object waitFilter, Object condition, Object exit) {
        Map<String, Object> source = obj("event_name", "order");
        if (entryFilter != null) {
            source.put("event_filter", entryFilter);
        }
        Map<String, Object> wait = obj("event_name", "paid");
        if (waitFilter != null) {
            wait.put("event_filter", waitFilter);
        }
        Map<String, Object> settings = obj();
        if (exit != null) {
            settings.put("global_exit", obj("conditions", List.of(exit)));
        }
        return obj(
                "name", "旅程",
                "settings", settings,
                "entry_node", "start",
                "nodes", new ArrayList<>(List.of(
                        node("start", "StartNode", obj(), obj("next", "src_1")),
                        node("src_1", "EventSourceNode", source, obj("next", "wait_ev")),
                        node("wait_ev", "WaitForEventNode", wait, obj("occurred", "cond_1")),
                        node("cond_1", "ConditionNode", obj("condition", condition),
                                obj("yes", "end_1", "no", "end_1")),
                        node("end_1", "EndNode", obj(), obj()))));
    }

    /** 多個事件入口（依給的順序）→ cond_1 → end_1；exit 傳 null 不設。 */
    static Map<String, Object> entries(List<String> events, Object condition, Object exit) {
        List<Object> nodes = new ArrayList<>();
        List<String> ids = new ArrayList<>();
        for (int i = 0; i < events.size(); i++) {
            ids.add("src_" + (i + 1));
        }
        nodes.add(node("start", "StartNode", obj(), obj("next", ids)));
        for (int i = 0; i < events.size(); i++) {
            nodes.add(node(ids.get(i), "EventSourceNode", obj("event_name", events.get(i)), obj("next", "cond_1")));
        }
        nodes.add(node("cond_1", "ConditionNode", obj("condition", condition), obj("yes", "end_1", "no", "end_1")));
        nodes.add(node("end_1", "EndNode", obj(), obj()));
        Map<String, Object> settings = obj();
        if (exit != null) {
            settings.put("global_exit", obj("conditions", List.of(exit)));
        }
        return obj("name", "旅程", "settings", settings, "entry_node", "start", "nodes", nodes);
    }

    private GuardFixtures() {}
}
