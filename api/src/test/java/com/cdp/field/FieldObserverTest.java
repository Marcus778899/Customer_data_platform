package com.cdp.field;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.scheduling.config.ScheduledTaskRegistrar;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

class FieldObserverTest {

    private final FieldStore store = mock(FieldStore.class);
    private final FieldObserver observer = new FieldObserver(
            store,
            () -> "ID",
            Clock.fixed(Instant.parse("2026-12-25T00:00:00Z"), ZoneOffset.UTC),
            new FieldProperties(null));

    @SuppressWarnings("unchecked")
    private List<Observation> flushed() {
        ArgumentCaptor<List<FieldStore.NewObservation>> captor = ArgumentCaptor.forClass(List.class);
        observer.flush();
        verify(store).register(captor.capture(), any(), anyInt());
        return captor.getValue().stream().map(FieldStore.NewObservation::observation).toList();
    }

    @Test
    void collectsEventAndProperties_skippingNullsAndBadNames() {
        Map<String, Object> props = new LinkedHashMap<>();
        props.put("amount", 1);
        props.put("day", "2026-01-31");
        props.put("at", "2026-01-31T08:00:00+08:00");
        props.put("flag", true);
        props.put("list", List.of("a"));
        props.put("nested", Map.of());
        props.put("bad_day", "2026-13-99");
        props.put("nothing", null);
        props.put("Bad-Key", 1);
        props.put("a".repeat(101), 1);
        observer.observe(FieldScope.EVENT, "paid", props);

        assertThat(flushed())
                .containsExactlyInAnyOrder(
                        new Observation("paid", "", null),
                        new Observation("paid", "amount", DataType.NUMBER),
                        new Observation("paid", "day", DataType.DATE),
                        new Observation("paid", "at", DataType.DATETIME),
                        new Observation("paid", "flag", DataType.BOOLEAN),
                        new Observation("paid", "list", DataType.ARRAY),
                        new Observation("paid", "nested", DataType.STRING),
                        new Observation("paid", "bad_day", DataType.STRING));
    }

    @Test
    void conflictingTypesInOneRound_becomeString_andEmptyRoundSkipsTheStore() {
        assertThat(observer.flush()).isZero();
        verify(store, never()).register(anyList(), any(), anyInt());

        observer.observe(FieldScope.PROFILE, null, Map.of("k", 1));
        observer.observe(FieldScope.PROFILE, null, Map.of("k", "x"));
        observer.observe(FieldScope.EVENT, "Bad Name", Map.of("k", 1));
        observer.observe(FieldScope.PROFILE, null, null);

        assertThat(flushed()).containsExactly(new Observation("", "k", DataType.STRING));
    }

    @Test
    void failedRegistration_isRetriedNextRound() {
        observer.observe(FieldScope.PROFILE, null, Map.of("k", 1));
        doThrow(new IllegalStateException("down")).when(store).register(anyList(), any(), anyInt());
        assertThat(observer.flush()).isZero();

        org.mockito.Mockito.reset(store);
        when(store.register(anyList(), any(), anyInt())).thenReturn(1);
        assertThat(observer.flush()).isEqualTo(1);
    }

    @Test
    void bufferIsBounded() {
        Map<String, Object> many = new LinkedHashMap<>();
        for (int i = 0; i < FieldObserver.BUFFER_CAPACITY + 5; i++) {
            many.put("k" + i, 1);
        }
        observer.observe(FieldScope.PROFILE, null, many);

        assertThat(observer.flush()).isEqualTo(FieldObserver.BUFFER_CAPACITY);
    }

    @Test
    void observeAfterCommit_waitsForTheTransaction() {
        TransactionSynchronizationManager.initSynchronization();
        List<TransactionSynchronization> registered;
        try {
            observer.observeAfterCommit(FieldScope.PROFILE, null, Map.of("k", 1));
            registered = new ArrayList<>(TransactionSynchronizationManager.getSynchronizations());
            assertThat(observer.flush()).isZero();
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
        registered.forEach(TransactionSynchronization::afterCommit);
        assertThat(observer.flush()).isEqualTo(1);

        observer.observeAfterCommit(FieldScope.PROFILE, null, Map.of("j", 1));
        assertThat(observer.flush()).isEqualTo(1);
    }

    @Test
    void schedulesFlushAtTheConfiguredInterval() {
        ScheduledTaskRegistrar registrar = new ScheduledTaskRegistrar();
        observer.configureTasks(registrar);
        assertThat(registrar.getFixedDelayTaskList()).hasSize(1);
    }
}
