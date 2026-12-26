package com.cdp.audience;

import java.util.ArrayList;
import java.util.List;

import tools.jackson.databind.JsonNode;

/** audience.md §1、§3～§5 的條件（已解析）。value 保留 JSON 原值，型別由字典決定。 */
public record Definition(Node tree, List<String> exclusions) {

    public sealed interface Node {}

    /** op：AND／OR／NOT。 */
    public record Group(String op, List<Node> children) implements Node {}

    public record Attribute(String field, String operator, JsonNode value) implements Node {}

    public record Behavior(
            String event,
            String occurrence,
            String operator,
            JsonNode value,
            Aggregation aggregation,
            Window window,
            Node filter)
            implements Node {}

    public record Segment(String segmentId, boolean isMember) implements Node {}

    public record Aggregation(String function, String field) {}

    /** kind：RELATIVE（last）／ABSOLUTE（from、to）／PROFILE_RELATIVE（anchorField、offset、direction）。 */
    public record Window(
            String kind, String last, String from, String to, String anchorField, String offset, String direction) {}

    /** 直接引用的受眾（條件與排除），重複引用重複列。 */
    public List<String> references() {
        List<String> out = new ArrayList<>();
        references(tree, out);
        out.addAll(exclusions);
        return out;
    }

    /** 本身的葉節點數（含 event_filter 內的），不含引用受眾的葉節點。 */
    public int ownLeaves() {
        return leaves(tree);
    }

    /** 用到的事件名稱。 */
    public List<String> events() {
        List<String> out = new ArrayList<>();
        events(tree, out);
        return out;
    }

    private static void references(Node node, List<String> out) {
        if (node instanceof Group g) {
            g.children().forEach(c -> references(c, out));
        } else if (node instanceof Segment s) {
            out.add(s.segmentId());
        }
    }

    private static int leaves(Node node) {
        if (node instanceof Group g) {
            return g.children().stream().mapToInt(Definition::leaves).sum();
        }
        if (node instanceof Behavior b) {
            return 1 + (b.filter() == null ? 0 : leaves(b.filter()));
        }
        return node instanceof Attribute ? 1 : 0;
    }

    private static void events(Node node, List<String> out) {
        if (node instanceof Group g) {
            g.children().forEach(c -> events(c, out));
        } else if (node instanceof Behavior b) {
            out.add(b.event());
        }
    }
}
