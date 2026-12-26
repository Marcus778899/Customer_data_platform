package com.cdp.audience;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.cdp.common.web.FieldError;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/** audience.md §1 的結構檢查：鍵、群組子節點數、深度、葉節點與排除數。欄位與值的檢查在 DefinitionValidator。 */
final class DefinitionParser {

    static final int MAX_ERRORS = 50;

    private static final Set<String> DEFINITION_KEYS = Set.of("tree", "exclusions");
    private static final Set<String> GROUP_KEYS = Set.of("op", "children");
    private static final Set<String> ATTRIBUTE_KEYS = Set.of("type", "field", "operator", "value");
    private static final Set<String> BEHAVIOR_KEYS = Set.of(
            "type", "event", "occurrence", "operator", "value", "aggregation", "time_window", "event_filter");
    private static final Set<String> SEGMENT_KEYS = Set.of("type", "segment_id", "is_member");

    private final List<FieldError> errors = new ArrayList<>();
    private int leaves;

    /** definition 有任何錯誤時為 null；canonical 是去掉 null 屬性、補上 exclusions 後要儲存的 JSON。 */
    record Parsed(Definition definition, ObjectNode canonical, List<FieldError> errors) {}

    static Parsed parse(JsonNode raw) {
        DefinitionParser p = new DefinitionParser();
        if (raw == null || !raw.isObject()) {
            p.error("definition", "必填，須為物件");
            return new Parsed(null, null, p.errors);
        }
        ObjectNode canonical = (ObjectNode) clean(raw, 0);
        if (!canonical.has("exclusions")) {
            canonical.putArray("exclusions");
        }
        p.keys(canonical, DEFINITION_KEYS, "definition");
        Definition.Node tree = p.node(canonical.get("tree"), "definition.tree", 0, false);
        List<String> exclusions = p.exclusions(canonical.get("exclusions"));
        if (p.leaves > AudienceLimits.MAX_LEAVES) {
            p.error("definition", "條件最多 " + AudienceLimits.MAX_LEAVES + " 個");
        }
        return new Parsed(
                p.errors.isEmpty() ? new Definition(tree, exclusions) : null, canonical, p.errors);
    }

    /** null 屬性等於沒帶（audience.md §4「省略或 null」）；過深的內容不再往下走，之後由深度檢查擋掉。 */
    private static JsonNode clean(JsonNode in, int depth) {
        if (depth > 100) {
            return JsonNodeFactory.instance.nullNode();
        }
        if (in.isObject()) {
            ObjectNode out = JsonNodeFactory.instance.objectNode();
            for (Map.Entry<String, JsonNode> e : in.properties()) {
                if (!e.getValue().isNull()) {
                    out.set(e.getKey(), clean(e.getValue(), depth + 1));
                }
            }
            return out;
        }
        if (in.isArray()) {
            ArrayNode out = JsonNodeFactory.instance.arrayNode();
            in.forEach(x -> out.add(clean(x, depth + 1)));
            return out;
        }
        return in;
    }

    private Definition.Node node(JsonNode raw, String path, int depth, boolean inFilter) {
        if (raw == null || !raw.isObject()) {
            error(path, "必填，須為條件或群組");
            return null;
        }
        if (raw.has("op")) {
            return group(raw, path, depth + 1, inFilter);
        }
        String type = string(raw, "type");
        leaves++;
        if ("attribute".equals(type)) {
            keys(raw, ATTRIBUTE_KEYS, path);
            return new Definition.Attribute(
                    required(raw, "field", path), required(raw, "operator", path), raw.get("value"));
        }
        if (!inFilter && "behavior".equals(type)) {
            return behavior(raw, path, depth);
        }
        if (!inFilter && "segment".equals(type)) {
            keys(raw, SEGMENT_KEYS, path);
            JsonNode member = raw.get("is_member");
            if (member == null || !member.isBoolean()) {
                error(path + ".is_member", "必填，須為 true 或 false");
            }
            return new Definition.Segment(
                    required(raw, "segment_id", path), member != null && member.asBoolean(false));
        }
        error(path + ".type", inFilter ? "事件篩選只能用屬性條件" : "不支援的條件種類");
        return null;
    }

    private Definition.Node group(JsonNode raw, String path, int depth, boolean inFilter) {
        keys(raw, GROUP_KEYS, path);
        if (depth > AudienceLimits.MAX_DEPTH) {
            error(path, "條件群組最多 " + AudienceLimits.MAX_DEPTH + " 層");
            return null;
        }
        String op = string(raw, "op");
        if (!"AND".equals(op) && !"OR".equals(op) && !"NOT".equals(op)) {
            error(path + ".op", "須為 AND、OR 或 NOT");
        }
        JsonNode children = raw.get("children");
        if (children == null || !children.isArray() || children.isEmpty()) {
            error(path + ".children", "至少要有一個條件");
            return null;
        }
        if ("NOT".equals(op) && children.size() != 1) {
            error(path + ".children", "NOT 只能有一個條件");
        }
        List<Definition.Node> out = new ArrayList<>();
        for (int i = 0; i < children.size() && errors.size() < MAX_ERRORS; i++) {
            out.add(node(children.get(i), path + ".children[" + i + "]", depth, inFilter));
        }
        return new Definition.Group(op, out);
    }

    private Definition.Node behavior(JsonNode raw, String path, int depth) {
        keys(raw, BEHAVIOR_KEYS, path);
        Definition.Aggregation aggregation = null;
        JsonNode a = raw.get("aggregation");
        if (a != null) {
            if (a.isObject()) {
                keys(a, Set.of("function", "field"), path + ".aggregation");
                aggregation = new Definition.Aggregation(
                        required(a, "function", path + ".aggregation"), required(a, "field", path + ".aggregation"));
            } else {
                error(path + ".aggregation", "須為物件");
            }
        }
        if (raw.has("operator") && !raw.get("operator").isString()) {
            error(path + ".operator", "須為字串");
        }
        Definition.Window window =
                raw.has("time_window") ? window(raw.get("time_window"), path + ".time_window") : null;
        Definition.Node filter = raw.has("event_filter")
                ? node(raw.get("event_filter"), path + ".event_filter", depth, true)
                : null;
        return new Definition.Behavior(
                required(raw, "event", path), required(raw, "occurrence", path), string(raw, "operator"),
                raw.get("value"), aggregation, window, filter);
    }

    private Definition.Window window(JsonNode raw, String path) {
        String kind = raw.isObject() ? string(raw, "kind") : null;
        Set<String> expected = switch (kind == null ? "" : kind) {
            case "RELATIVE" -> Set.of("kind", "last");
            case "ABSOLUTE" -> Set.of("kind", "from", "to");
            case "PROFILE_RELATIVE" -> Set.of("kind", "anchor_field", "offset", "direction");
            default -> null;
        };
        if (expected == null) {
            error(path, "時間範圍的種類不正確");
            return null;
        }
        keys(raw, expected, path);
        for (String key : expected) {
            required(raw, key, path);
        }
        return new Definition.Window(
                kind, string(raw, "last"), string(raw, "from"), string(raw, "to"), string(raw, "anchor_field"),
                string(raw, "offset"), string(raw, "direction"));
    }

    private List<String> exclusions(JsonNode raw) {
        List<String> out = new ArrayList<>();
        if (raw == null || !raw.isArray()) {
            error("definition.exclusions", "須為陣列");
            return out;
        }
        if (raw.size() > AudienceLimits.MAX_EXCLUSIONS) {
            error("definition.exclusions", "排除最多 " + AudienceLimits.MAX_EXCLUSIONS + " 個");
            return out;
        }
        for (int i = 0; i < raw.size(); i++) {
            String path = "definition.exclusions[" + i + "]";
            JsonNode x = raw.get(i);
            if (!x.isObject() || !"segment".equals(string(x, "type"))) {
                error(path, "只能排除受眾");
                continue;
            }
            keys(x, Set.of("type", "segment_id"), path);
            out.add(required(x, "segment_id", path));
        }
        return out;
    }

    private void keys(JsonNode raw, Set<String> allowed, String path) {
        for (Map.Entry<String, JsonNode> e : raw.properties()) {
            if (!allowed.contains(e.getKey())) {
                error(path, "有不認得的欄位");
                return;
            }
        }
    }

    private static String string(JsonNode raw, String name) {
        JsonNode v = raw.get(name);
        return v != null && v.isString() ? v.asString() : null;
    }

    private String required(JsonNode raw, String name, String path) {
        String v = string(raw, name);
        if (v == null) {
            error(path + "." + name, "必填，須為字串");
        }
        return v;
    }

    private void error(String path, String message) {
        if (errors.size() < MAX_ERRORS) {
            errors.add(new FieldError(path, message));
        }
    }
}
