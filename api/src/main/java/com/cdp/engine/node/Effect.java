package com.cdp.engine.node;

import java.util.Map;

import com.cdp.engine.model.MessageType;
import com.cdp.engine.model.SkipReason;

/**
 * 節點回傳的副作用（04 §5）。節點一律填 idempotencyKey = null，由引擎蓋章。 v0.1.0 只有 SendMessage；其他型別在用到的那期加入。RecordSkippedMessage 不對外發送，只留「未發送」紀錄，不進 outbox。
 */
public sealed interface Effect {

    String idempotencyKey();

    Effect withIdempotencyKey(String idempotencyKey);

    record SendMessage(
            String idempotencyKey,
            String templateId,
            String channelId,
            Map<String, Object> variables,
            MessageType messageType)
            implements Effect {

        @Override
        public SendMessage withIdempotencyKey(String idempotencyKey) {
            return new SendMessage(idempotencyKey, templateId, channelId, variables, messageType);
        }
    }

    record RecordSkippedMessage(
            String idempotencyKey,
            String templateId,
            String channelId,
            MessageType messageType,
            SkipReason skipReason)
            implements Effect {

        @Override
        public RecordSkippedMessage withIdempotencyKey(String idempotencyKey) {
            return new RecordSkippedMessage(idempotencyKey, templateId, channelId, messageType, skipReason);
        }
    }
}
