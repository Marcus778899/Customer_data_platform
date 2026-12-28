package com.cdp.delivery;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.sql.SQLException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.Optional;
import java.util.function.Consumer;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.ImmediateRequeueAmqpException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.BadSqlGrammarException;
import org.springframework.jdbc.UncategorizedSQLException;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.common.fault.FaultInjector;
import com.cdp.delivery.channel.ChannelAdapter;
import com.cdp.engine.EffectExecutor;
import com.cdp.engine.model.MessageType;
import com.cdp.engine.model.SkipReason;
import com.cdp.suppression.Suppressions;

@SuppressWarnings("unchecked")
class DeliveryConsumerTest {

    private static final Duration DELAY = Duration.ofMillis(300);

    private final OutboxStore outbox = mock(OutboxStore.class);
    private final DeliveryTaskStore tasks = mock(DeliveryTaskStore.class);
    private final ChannelAdapter channel = mock(ChannelAdapter.class);
    private final TransactionTemplate tx = mock(TransactionTemplate.class);

    private final Suppressions suppressions = mock(Suppressions.class);

    private DeliveryConsumer consumer() {
        return new DeliveryConsumer(
                outbox,
                tasks,
                mock(KillSwitch.class),
                mock(EffectExecutor.class),
                tx,
                mock(FaultInjector.class),
                Clock.fixed(Instant.parse("2026-01-01T00:00:00Z"), ZoneOffset.UTC),
                channel,
                new DeliveryProperties(DELAY, Duration.ofSeconds(5)),
                suppressions);
    }

    @Test
    void transientFailure_waitsRequeueDelay_thenRequeues() {
        org.mockito.Mockito.doThrow(new CannotCreateTransactionException("down"))
                .when(tx)
                .executeWithoutResult(any());
        long t0 = System.nanoTime();
        assertThatThrownBy(() -> consumer().onMessage("k"))
                .isInstanceOf(ImmediateRequeueAmqpException.class);
        assertThat(Duration.ofNanos(System.nanoTime() - t0)).isGreaterThanOrEqualTo(DELAY.minusMillis(20));
    }

    @Test
    void nonTransientFailure_deadLetters_withoutWaiting() {
        org.mockito.Mockito.doThrow(new DataIntegrityViolationException("bad"))
                .when(tx)
                .executeWithoutResult(any());
        long t0 = System.nanoTime();
        assertThatThrownBy(() -> consumer().onMessage("k"))
                .isInstanceOf(AmqpRejectAndDontRequeueException.class);
        assertThat(Duration.ofNanos(System.nanoTime() - t0)).isLessThan(DELAY);
    }

    @Test
    @SuppressWarnings("unchecked")
    void channelType_comesFromAdapter() {
        when(channel.channelType()).thenReturn("SMS");
        Instant t = Instant.parse("2026-01-01T00:00:00Z");
        when(outbox.find("k"))
                .thenReturn(
                        Optional.of(
                                new OutboxEntry(
                                        "k", "e", "j", 1, "n", 1, 0, "SendMessage",
                                        Map.of(
                                                "template_id", "tpl",
                                                "channel_id", "ch",
                                                "variables", Map.of()),
                                        OutboxStatus.PENDING, t, 0, t, null)));
        ArgumentCaptor<DeliveryTask> captured = ArgumentCaptor.forClass(DeliveryTask.class);
        when(tasks.insertIfAbsentAndLock(captured.capture()))
                .thenAnswer(
                        inv -> {
                            DeliveryTask d = captured.getValue();
                            return new DeliveryTask(
                                    d.idempotencyKey(), d.enrollmentId(), d.journeyId(),
                                    d.journeyVersion(), d.nodeId(), d.visitSeq(), d.templateId(),
                                    d.channelId(), d.channelType(), null, DeliveryTaskStatus.SENT,
                                    null, null, t, t, t);
                        });
        org.mockito.Mockito.doAnswer(
                        inv -> {
                            ((Consumer<Object>) inv.getArgument(0)).accept(null);
                            return null;
                        })
                .when(tx)
                .executeWithoutResult(any());

        consumer().onMessage("k");

        assertThat(captured.getValue().channelType()).isEqualTo("SMS");
    }

    private void runCancelCase(OutboxStatus outboxStatus, boolean stopped) {
        Instant t = Instant.parse("2026-01-01T00:00:00Z");
        when(outbox.find("k"))
                .thenReturn(
                        Optional.of(
                                new OutboxEntry(
                                        "k", "e", "j", 1, "n", 1, 0, "SendMessage",
                                        Map.of("template_id", "tpl", "channel_id", "ch", "variables", Map.of()),
                                        outboxStatus, t, 0, t, null)));
        when(tasks.insertIfAbsentAndLock(any()))
                .thenReturn(
                        new DeliveryTask(
                                "k", "e", "j", 1, "n", 1, "tpl", "ch", "MOCK", null,
                                DeliveryTaskStatus.PENDING, null, null, t, t, t));
        KillSwitch ks = mock(KillSwitch.class);
        when(ks.isStopped("j", 1)).thenReturn(stopped);
        org.mockito.Mockito.doAnswer(
                        inv -> {
                            ((Consumer<Object>) inv.getArgument(0)).accept(null);
                            return null;
                        })
                .when(tx)
                .executeWithoutResult(any());
        new DeliveryConsumer(
                        outbox, tasks, ks, mock(EffectExecutor.class), tx, mock(FaultInjector.class),
                        Clock.fixed(t, ZoneOffset.UTC), channel,
                        new DeliveryProperties(DELAY, Duration.ofSeconds(5)),
                        suppressions)
                .onMessage("k");
    }

    @Test
    void killSwitch_marksCancelledWithJourneyStopped() {
        runCancelCase(OutboxStatus.PUBLISHED, true);
        org.mockito.Mockito.verify(tasks)
                .markCancelled("k", CancelReason.JOURNEY_STOPPED, Instant.parse("2026-01-01T00:00:00Z"));
    }

    @Test
    void cancelledOutboxWithoutTask_marksCancelledWithNullReason() {
        runCancelCase(OutboxStatus.CANCELLED, false);
        org.mockito.Mockito.verify(tasks)
                .markCancelled("k", null, Instant.parse("2026-01-01T00:00:00Z"));
    }

    private final EffectExecutor executor = mock(EffectExecutor.class);
    private static final Instant T = Instant.parse("2026-01-01T00:00:00Z");

    /** payload 的 message_type 為 type（null = 升級前的 payload）；delivery_task 照 consumer 插入的內容回傳。 */
    private void deliver(String type) {
        Map<String, Object> payload = new java.util.HashMap<>(
                Map.of("template_id", "tpl", "channel_id", "ch", "variables", Map.of()));
        if (type != null) {
            payload.put("message_type", type);
        }
        when(outbox.find("k"))
                .thenReturn(Optional.of(new OutboxEntry(
                        "k", "e", "j", 1, "n", 1, 0, "SendMessage", payload, OutboxStatus.PUBLISHED, T, 0, T, null)));
        when(tasks.insertIfAbsentAndLock(any())).thenAnswer(inv -> inv.getArgument(0));
        org.mockito.Mockito.doAnswer(inv -> {
                    ((Consumer<Object>) inv.getArgument(0)).accept(null);
                    return null;
                })
                .when(tx)
                .executeWithoutResult(any());
        new DeliveryConsumer(
                        outbox, tasks, mock(KillSwitch.class), executor, tx, mock(FaultInjector.class),
                        Clock.fixed(T, ZoneOffset.UTC), channel,
                        new DeliveryProperties(Duration.ZERO, Duration.ofSeconds(5)), suppressions)
                .onMessage("k");
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = "MARKETING")
    void marketing_suppressed_isSkippedAndRecorded(String type) {
        when(suppressions.isEnrollmentSuppressed("e")).thenReturn(true);

        deliver(type);

        ArgumentCaptor<DeliveryTask> task = ArgumentCaptor.forClass(DeliveryTask.class);
        verify(tasks).update(task.capture());
        assertThat(task.getValue().status()).isEqualTo(DeliveryTaskStatus.SKIPPED);
        assertThat(task.getValue().skipReason()).isEqualTo(SkipReason.SUPPRESSED);
        assertThat(task.getValue().messageType()).isEqualTo(MessageType.MARKETING);
        verify(tasks).appendDeliveryHistory(org.mockito.ArgumentMatchers.eq("e"), any());
        verifyNoInteractions(executor);
    }

    @Test
    void transactional_isSentWithoutLookup() {
        deliver("TRANSACTIONAL");

        verifyNoInteractions(suppressions);
        verify(executor).execute(org.mockito.ArgumentMatchers.eq("e"), any());
    }

    @Test
    void marketing_notSuppressed_isSent() {
        deliver("MARKETING");

        verify(executor).execute(org.mockito.ArgumentMatchers.eq("e"), any());
    }

    @Test
    void lockTimeoutOnLookup_requeues_withoutSending() {
        // Spring 沒把 55P03 轉成 TransientDataAccessException
        when(suppressions.isEnrollmentSuppressed("e"))
                .thenThrow(new UncategorizedSQLException("q", "select", new SQLException("lock", "55P03")));

        assertThatThrownBy(() -> deliver("MARKETING")).isInstanceOf(ImmediateRequeueAmqpException.class);

        verifyNoInteractions(executor);
    }

    @Test
    void permanentLookupError_deadLetters_withoutSending() {
        when(suppressions.isEnrollmentSuppressed("e"))
                .thenThrow(new BadSqlGrammarException("q", "select", new SQLException("missing", "42P01")));

        assertThatThrownBy(() -> deliver("MARKETING")).isInstanceOf(AmqpRejectAndDontRequeueException.class);

        verifyNoInteractions(executor);
    }
}
