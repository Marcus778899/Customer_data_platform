package com.cdp.journey;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import com.cdp.engine.model.MessageType;
import com.cdp.journey.TransactionalNode.Change;

/** journeys.md §4.4：依 nodes 順序列出送審內容裡全部的交易通知節點。 */
public final class TransactionalNodes {

    private TransactionalNodes() {}

    /**
     * @param definition 草稿內容；可能還沒通過驗證，看不懂的節點略過、缺的字串給空字串
     * @param base 送審當下的最新版本；還沒有版本為 null
     */
    public static List<TransactionalNode> list(Map<String, Object> definition, JourneyDefinition base) {
        List<TransactionalNode> out = new ArrayList<>();
        if (definition.get("nodes") instanceof List<?> nodes) {
            for (Object o : nodes) {
                if (o instanceof Map<?, ?> node && node.get("config") instanceof Map<?, ?> config) {
                    add(out, node.get("id"), node.get("type"), node.get("name"), config, base);
                }
            }
        }
        return List.copyOf(out);
    }

    /** 管理金鑰建立版本用。 */
    public static List<TransactionalNode> list(List<JourneyNodeDefinition> nodes, JourneyDefinition base) {
        List<TransactionalNode> out = new ArrayList<>();
        for (JourneyNodeDefinition node : nodes) {
            if (node.config() != null) {
                add(out, node.id(), node.type(), node.name(), node.config(), base);
            }
        }
        return List.copyOf(out);
    }

    private static void add(
            List<TransactionalNode> out,
            Object id,
            Object type,
            Object name,
            Map<?, ?> config,
            JourneyDefinition base) {
        if (!isTransactional(type, config)) {
            return;
        }
        String nodeId = text(id);
        String template = text(config.get("template_id"));
        String channel = text(config.get("channel_id"));
        out.add(new TransactionalNode(
                nodeId,
                name instanceof String s ? s : null,
                template,
                channel,
                change(base, nodeId, template, channel)));
    }

    private static Change change(JourneyDefinition base, String nodeId, String template, String channel) {
        JourneyNodeDefinition before = base == null ? null : base.node(nodeId).orElse(null);
        if (before == null || before.config() == null || !isTransactional(before.type(), before.config())) {
            return Change.NEW;
        }
        boolean same = template.equals(text(before.config().get("template_id")))
                && channel.equals(text(before.config().get("channel_id")));
        return same ? Change.UNCHANGED : Change.CHANGED;
    }

    private static boolean isTransactional(Object type, Map<?, ?> config) {
        return "SendMessageNode".equals(type)
                && MessageType.TRANSACTIONAL.name().equals(config.get("message_type"));
    }

    private static String text(Object value) {
        return value instanceof String s ? s.strip() : "";
    }
}
