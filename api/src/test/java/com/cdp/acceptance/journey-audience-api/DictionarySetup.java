package com.cdp.acceptance.journeyaudienceapi;

import static com.cdp.acceptance.security.AuthHttp.ADMIN_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 驗收測試共用的準備動作：經欄位管理 API 啟用旅程定義用到的事件與欄位（journeys.md §4.2「字典檢查」、fields.md §2）。
 * 可重複呼叫：已啟用的不動；系統自動登記成 PENDING 或已停用的改為 ACTIVE。
 */
public final class DictionarySetup {

    private static final JsonMapper JSON = new JsonMapper();
    private static final Pattern KEY = Pattern.compile("^[a-z][a-z0-9_]*$");
    private static final String TRIGGER = "trigger.properties.";
    private static final String PROPERTIES = "properties.";

    private DictionarySetup() {}

    /** 走訪整份定義，啟用所有用到的事件、事件屬性與客戶屬性。不合代碼規則的略過（讓 validate 去擋）。 */
    public static void enableFor(int port, Map<?, ?> definition) throws Exception {
        Set<String> events = new LinkedHashSet<>();
        Set<String> triggers = new LinkedHashSet<>();
        Set<List<String>> eventFields = new LinkedHashSet<>();
        Set<String> profileFields = new LinkedHashSet<>();
        Set<String> triggerKeys = new LinkedHashSet<>();

        if (definition.get("nodes") instanceof List<?> nodes) {
            for (Object o : nodes) {
                if (!(o instanceof Map<?, ?> node) || !(node.get("config") instanceof Map<?, ?> config)) continue;
                if (config.get("event_name") instanceof String name) {
                    events.add(name);
                    if ("EventSourceNode".equals(node.get("type"))) triggers.add(name);
                    Set<String> keys = new LinkedHashSet<>();
                    collectFields(config.get("event_filter"), keys);
                    for (String f : keys) {
                        if (f.startsWith(PROPERTIES)) eventFields.add(List.of(name, f.substring(PROPERTIES.length())));
                    }
                }
                Set<String> keys = new LinkedHashSet<>();
                collectFields(config.get("condition"), keys);
                split(keys, profileFields, triggerKeys);
            }
        }
        if (definition.get("settings") instanceof Map<?, ?> settings) {
            collectEvents(settings, events);
            Set<String> keys = new LinkedHashSet<>();
            collectFields(settings.get("global_exit"), keys);
            split(keys, profileFields, triggerKeys);
        }

        for (String e : events) enableEvent(port, e);
        for (String e : triggers) {
            for (String k : triggerKeys) eventFields.add(List.of(e, k));
        }
        for (List<String> f : eventFields) enableEventField(port, f.get(0), f.get(1));
        for (String k : profileFields) enableProfileField(port, k);
    }

    public static void enableEvent(int port, String eventName) throws Exception {
        if (!KEY.matcher(eventName).matches()) return;
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("event_name", eventName);
        body.put("display_name", label(eventName));
        Resp r = post(port, "/api/v1/event-definitions", body);
        if (r.status() == 201) return;
        assertThat(r.status()).as("啟用事件 %s: %s", eventName, r.body()).isEqualTo(409);
        for (JsonNode n : get(port, "/api/v1/event-definitions?status=PENDING,DISABLED")) {
            if (eventName.equals(n.path("event_name").asString())) {
                patch(port, "/api/v1/event-definitions/" + eventName,
                        Map.of("status", "ACTIVE", "display_name", label(eventName)));
                return;
            }
        }
    }

    public static void enableEventField(int port, String eventName, String key) throws Exception {
        enableField(port, eventName, key, "STRING", "PUBLIC");
    }

    public static void enableProfileField(int port, String key) throws Exception {
        enableField(port, null, key, "STRING", "PUBLIC");
    }

    /** eventName 為 null = 客戶屬性。事件屬性須先啟用事件（本方法會一併啟用）。 */
    public static void enableField(int port, String eventName, String key, String dataType, String sensitivity)
            throws Exception {
        if (!KEY.matcher(key).matches()) return;
        if (eventName != null) {
            if (!KEY.matcher(eventName).matches()) return;
            enableEvent(port, eventName);
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("scope", eventName == null ? "PROFILE" : "EVENT");
        if (eventName != null) body.put("event_name", eventName);
        body.put("key", key);
        body.put("display_name", label(key));
        body.put("data_type", dataType);
        body.put("sensitivity", sensitivity);
        Resp r = post(port, "/api/v1/fields", body);
        if (r.status() == 201) return;
        assertThat(r.status()).as("啟用欄位 %s: %s", key, r.body()).isEqualTo(409);
        String scope = eventName == null ? "scope=PROFILE" : "scope=EVENT&event_name=" + eventName;
        for (JsonNode n : get(port, "/api/v1/fields?" + scope + "&status=PENDING,DISABLED")) {
            if (key.equals(n.path("key").asString())) {
                patch(port, "/api/v1/fields/" + n.path("field_id").asString(), Map.of(
                        "status", "ACTIVE",
                        "display_name", label(key),
                        "data_type", dataType,
                        "sensitivity", sensitivity));
                return;
            }
        }
    }

    private static String label(String key) {
        return key.length() <= 50 ? key : key.substring(0, 40) + Integer.toHexString(key.hashCode());
    }

    private static void split(Set<String> fields, Set<String> profileFields, Set<String> triggerKeys) {
        for (String f : fields) {
            if (f.startsWith(TRIGGER)) triggerKeys.add(f.substring(TRIGGER.length()));
            else profileFields.add(f);
        }
    }

    private static void collectFields(Object tree, Set<String> out) {
        if (tree instanceof Map<?, ?> m) {
            if ("attribute".equals(m.get("type")) && m.get("field") instanceof String f) out.add(f);
            for (Object v : m.values()) collectFields(v, out);
        } else if (tree instanceof List<?> l) {
            for (Object v : l) collectFields(v, out);
        }
    }

    private static void collectEvents(Object tree, Set<String> out) {
        if (tree instanceof Map<?, ?> m) {
            if (m.get("event") instanceof String e) out.add(e);
            for (Object v : m.values()) collectEvents(v, out);
        } else if (tree instanceof List<?> l) {
            for (Object v : l) collectEvents(v, out);
        }
    }

    private static Resp post(int port, String path, Object body) throws Exception {
        return AuthHttp.bearer(port, "POST", path, ADMIN_KEY, JSON.writeValueAsString(body));
    }

    private static void patch(int port, String path, Object body) throws Exception {
        Resp r = AuthHttp.bearer(port, "PATCH", path, ADMIN_KEY, JSON.writeValueAsString(body));
        assertThat(r.status()).as("%s %s", path, r.body()).isEqualTo(200);
    }

    private static JsonNode get(int port, String path) throws Exception {
        Resp r = AuthHttp.bearer(port, "GET", path, ADMIN_KEY, null);
        assertThat(r.status()).as("%s %s", path, r.body()).isEqualTo(200);
        return r.json().path("items");
    }
}
