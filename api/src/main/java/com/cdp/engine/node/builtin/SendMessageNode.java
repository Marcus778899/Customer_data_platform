package com.cdp.engine.node.builtin;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.stereotype.Component;

import com.cdp.engine.model.MessageType;
import com.cdp.engine.model.SkipReason;
import com.cdp.engine.node.DataRequirements;
import com.cdp.engine.node.Effect;
import com.cdp.engine.node.JourneyNode;
import com.cdp.engine.node.NodeConfig;
import com.cdp.engine.node.NodeContext;
import com.cdp.engine.node.NodeResult;
import com.cdp.engine.node.ValidationResult;
import com.cdp.journey.JourneyDefinition;

/**
 * 發送（03 §5）。回傳一個 Effect.SendMessage 並 ADVANCE "sent"（= 發送意圖已交給管線）；行銷訊息而客戶在封鎖名單時回
 * Effect.RecordSkippedMessage 並走 "skipped"（journeys.md §4.4）。沒接 skipped 的改道由推進器處理。
 */
@Component
public final class SendMessageNode implements JourneyNode {

    @Override
    public String type() {
        return "SendMessageNode";
    }

    @Override
    public DataRequirements requirements(NodeConfig config) {
        return messageType(config) == MessageType.MARKETING
                ? new DataRequirements(Set.of(), Set.of(), false, true)
                : DataRequirements.NONE;
    }

    /** 缺值一律當行銷；不認得的值（validate 擋下）也當行銷。 */
    private static MessageType messageType(NodeConfig config) {
        return MessageType.TRANSACTIONAL.name().equals(config.get("message_type", String.class))
                ? MessageType.TRANSACTIONAL
                : MessageType.MARKETING;
    }

    @Override
    public NodeResult execute(NodeContext context) {
        String templateId = context.config().get("template_id", String.class);
        String channelId = context.config().get("channel_id", String.class);
        Map<String, Object> evaluated = new LinkedHashMap<>();
        evaluated.put("template_id", templateId);
        evaluated.put("channel_id", channelId);
        MessageType messageType = messageType(context.config());
        // 冪等鍵一律填 null，由引擎蓋章（04 §5）
        if (messageType == MessageType.MARKETING && context.suppressed()) {
            evaluated.put("message_type", messageType.name());
            evaluated.put("skip_reason", SkipReason.SUPPRESSED.name());
            return NodeResult.advance(
                    "skipped",
                    List.of(new Effect.RecordSkippedMessage(
                            null, templateId, channelId, messageType, SkipReason.SUPPRESSED)),
                    "客戶在封鎖名單，行銷訊息（模板 " + templateId + "、通道 " + channelId + "）未發送。",
                    evaluated);
        }
        Effect effect = new Effect.SendMessage(null, templateId, channelId, Map.of(), messageType);
        return NodeResult.advance(
                "sent",
                List.of(effect),
                "已將模板 " + templateId + " 經通道 " + channelId + " 的發送排入管線。",
                evaluated);
    }

    @Override
    public ValidationResult validate(NodeConfig config, JourneyDefinition journey) {
        List<String> errors = new ArrayList<>();
        String templateId = config.get("template_id", String.class);
        if (templateId == null || templateId.isBlank()) {
            errors.add("SendMessageNode.config.template_id 必填");
        }
        String channelId = config.get("channel_id", String.class);
        if (channelId == null || channelId.isBlank()) {
            errors.add("SendMessageNode.config.channel_id 必填");
        }
        Object messageType = config.values() == null ? null : config.values().get("message_type");
        if (messageType != null
                && !MessageType.MARKETING.name().equals(messageType)
                && !MessageType.TRANSACTIONAL.name().equals(messageType)) {
            errors.add("SendMessageNode.config.message_type 只接受 MARKETING 或 TRANSACTIONAL");
        }
        return new ValidationResult(List.copyOf(errors));
    }
}
