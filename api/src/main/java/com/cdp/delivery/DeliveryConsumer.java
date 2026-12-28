package com.cdp.delivery;

import java.time.Clock;
import java.time.Instant;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.ImmediateRequeueAmqpException;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.RecoverableDataAccessException;
import org.springframework.dao.TransientDataAccessException;
import org.springframework.dao.TransientDataAccessResourceException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.audience.DbErrors;
import com.cdp.common.fault.FaultInjector;
import com.cdp.common.fault.FaultPoint;
import com.cdp.delivery.channel.ChannelAdapter;
import com.cdp.engine.EffectExecutor;
import com.cdp.engine.model.DeliveryRecord;
import com.cdp.engine.model.DeliveryStatus;
import com.cdp.engine.model.MessageType;
import com.cdp.engine.model.SkipReason;
import com.cdp.engine.node.Effect;
import com.cdp.suppression.Suppressions;

/**
 * 冪等 consumer（INIT-01 紅線 3）。單一交易：insertIfAbsentAndLock → 已 SENT/CANCELLED 即結束 → outbox 列 CANCELLED 或 KillSwitch → CANCELLED →
 * 行銷訊息且客戶在封鎖名單 → SKIPPED → EffectExecutor → 提交 → FaultPoint.CONSUMER_AFTER_COMMIT → ack。無法解析 → DLQ；DB 不可用 →
 * ImmediateRequeueAmqpException。
 */
@Component
public class DeliveryConsumer {

    private static final Logger log = LoggerFactory.getLogger(DeliveryConsumer.class);

    private final OutboxStore outbox;
    private final DeliveryTaskStore tasks;
    private final KillSwitch killSwitch;
    private final EffectExecutor executor;
    private final TransactionTemplate tx;
    private final FaultInjector faults;
    private final Clock clock;
    private final ChannelAdapter channel;
    private final DeliveryProperties properties;
    private final Suppressions suppressions;

    public DeliveryConsumer(
            OutboxStore outbox,
            DeliveryTaskStore tasks,
            KillSwitch killSwitch,
            EffectExecutor executor,
            TransactionTemplate tx,
            FaultInjector faults,
            Clock clock,
            ChannelAdapter channel,
            DeliveryProperties properties,
            Suppressions suppressions) {
        this.suppressions = suppressions;
        this.outbox = outbox;
        this.tasks = tasks;
        this.killSwitch = killSwitch;
        this.executor = executor;
        this.tx = tx;
        this.faults = faults;
        this.clock = clock;
        this.channel = channel;
        this.properties = properties;
    }

    @RabbitListener(
            queues = RabbitTopology.SEND_MESSAGE_QUEUE,
            autoStartup = "${spring.rabbitmq.listener.simple.auto-startup:true}")
    public void onMessage(String idempotencyKey) {
        try {
            tx.executeWithoutResult(status -> handle(idempotencyKey));
        } catch (TransientDataAccessException
                | RecoverableDataAccessException
                | DataAccessResourceFailureException
                | CannotCreateTransactionException e) {
            log.warn("transient DB failure for {}; requeue: {}", idempotencyKey, e.toString());
            pauseBeforeRequeue();
            throw new ImmediateRequeueAmqpException("transient DB failure", e);
        } catch (DataAccessException e) {
            log.error("non-transient DB failure for {}; dead-letter", idempotencyKey, e);
            throw new AmqpRejectAndDontRequeueException("non-transient DB failure", e);
        }
        faults.at(FaultPoint.CONSUMER_AFTER_COMMIT, idempotencyKey);
    }

    /** 重排前先等，避免 DB 斷線期間空轉重投；佔用 listener 執行緒即為節流。 */
    private void pauseBeforeRequeue() {
        try {
            Thread.sleep(properties.requeueDelay().toMillis());
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
        }
    }

    private void handle(String key) {
        OutboxEntry entry =
                outbox.find(key)
                        .orElseThrow(
                                () ->
                                        new AmqpRejectAndDontRequeueException(
                                                "no outbox row for " + key));
        Effect.SendMessage effect = parse(entry);

        Instant now = clock.instant();
        DeliveryTask task =
                tasks.insertIfAbsentAndLock(
                        new DeliveryTask(
                                key,
                                entry.enrollmentId(),
                                entry.journeyId(),
                                entry.journeyVersion(),
                                entry.nodeId(),
                                entry.visitSeq(),
                                effect.templateId(),
                                effect.channelId(),
                                channel.channelType(),
                                effect.messageType(),
                                DeliveryTaskStatus.PENDING,
                                null,
                                null,
                                now,
                                now,
                                now));
        if (task.status() != DeliveryTaskStatus.PENDING) {
            return; // 重複投遞：已處理過
        }
        if (entry.status() == OutboxStatus.CANCELLED) {
            tasks.markCancelled(key, null, now); // V10 前取消、沒有 delivery_task 列的舊資料
            return;
        }
        if (killSwitch.isStopped(entry.journeyId(), entry.journeyVersion())) {
            tasks.markCancelled(key, CancelReason.JOURNEY_STOPPED, now);
            return;
        }
        if (effect.messageType() == MessageType.MARKETING && suppressed(entry.enrollmentId())) {
            skip(task, now);
            return;
        }
        executor.execute(entry.enrollmentId(), effect);
    }

    /**
     * 查不到就不送（journeys.md §4.4）。暫時性與否依 {@link DbErrors}：鎖逾時（55P03）不會被 Spring 轉成
     * TransientDataAccessException，不改判會進 DLQ。
     */
    private boolean suppressed(String enrollmentId) {
        try {
            return suppressions.isEnrollmentSuppressed(enrollmentId);
        } catch (DataAccessException e) {
            if (DbErrors.isTransient(e)) {
                throw new TransientDataAccessResourceException(
                        "suppression lookup failed: " + DbErrors.describe(e), e);
            }
            throw e;
        }
    }

    private void skip(DeliveryTask task, Instant now) {
        tasks.update(
                new DeliveryTask(
                        task.idempotencyKey(),
                        task.enrollmentId(),
                        task.journeyId(),
                        task.journeyVersion(),
                        task.nodeId(),
                        task.visitSeq(),
                        task.templateId(),
                        task.channelId(),
                        task.channelType(),
                        task.messageType(),
                        DeliveryTaskStatus.SKIPPED,
                        SkipReason.SUPPRESSED,
                        null,
                        now,
                        task.createdAt(),
                        now));
        tasks.appendDeliveryHistory(
                task.enrollmentId(),
                new DeliveryRecord(
                        task.nodeId(),
                        task.visitSeq(),
                        task.templateId(),
                        task.channelType(),
                        task.channelId(),
                        task.messageType(),
                        DeliveryStatus.SKIPPED,
                        SkipReason.SUPPRESSED,
                        now,
                        null));
    }

    @SuppressWarnings("unchecked")
    private static Effect.SendMessage parse(OutboxEntry entry) {
        if (!"SendMessage".equals(entry.effectType())) {
            throw new AmqpRejectAndDontRequeueException("unsupported effect_type " + entry.effectType());
        }
        Map<String, Object> p = entry.payload();
        if (p == null
                || !(p.get("template_id") instanceof String template)
                || !(p.get("channel_id") instanceof String channel)
                || !(p.get("variables") instanceof Map<?, ?> variables)) {
            throw new AmqpRejectAndDontRequeueException(
                    "unparsable payload for " + entry.idempotencyKey());
        }
        // 升級前排入的 payload 沒有 message_type：當行銷
        MessageType messageType =
                MessageType.TRANSACTIONAL.name().equals(p.get("message_type"))
                        ? MessageType.TRANSACTIONAL
                        : MessageType.MARKETING;
        return new Effect.SendMessage(
                entry.idempotencyKey(), template, channel, (Map<String, Object>) variables, messageType);
    }
}
