package com.cdp.export;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.InOrder;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.transaction.PlatformTransactionManager;

import com.cdp.audience.AudienceQueries;
import com.cdp.engine.runtime.EngineProperties;

class ExportLoopTest {

    private static final Instant NOW = Instant.parse("2026-06-15T00:00:00Z");

    private final ExportStore store = mock(ExportStore.class);
    private final PlatformTransactionManager transactions = mock(PlatformTransactionManager.class);
    private final ExportLoop loop = new ExportLoop(
            store, mock(AudienceQueries.class), new ExportProperties(null, null, null),
            mock(EngineProperties.class), Clock.fixed(NOW, ZoneOffset.UTC), transactions);

    private static final ExportViews.Counts SMALL = new ExportViews.Counts(1, 0, 0, 1, 0, List.of());

    private static ExportStore.Record preparing(int attempts) {
        return new ExportStore.Record(
                "E1", "S1", "受眾", 1, Map.of("S1", 1), List.of(), ExportStatus.PREPARING, null, attempts, null,
                null, NOW, null, null, null, null);
    }

    @BeforeEach
    void candidate() {
        when(store.preparing(anyInt())).thenReturn(List.of(new ExportStore.Candidate("E1", NOW)));
        when(store.tryLockProduction("E1")).thenReturn(true);
        when(store.lockPreparing("E1")).thenReturn(Optional.of(preparing(0)));
    }

    @Test
    void heldElsewhereIsSkippedWithoutCounting() {
        when(store.tryLockProduction("E1")).thenReturn(false);
        loop.runOnce();
        verify(store, never()).addAttempt(anyString());
    }

    @Test
    void usedUpAttemptsFailWithoutBuilding() {
        when(store.lockPreparing("E1")).thenReturn(Optional.of(preparing(3)));
        loop.runOnce();
        verify(store).markFailed("E1", ExportFailure.PROCESSING_FAILED, 3);
        verify(store, never()).snapshot(any(), any(), any(), any(), anyInt());
    }

    @Test
    void tooManyRowsFailsImmediately() {
        when(store.snapshot(any(), any(), any(), any(), anyInt()))
                .thenReturn(new ExportViews.Counts(1_000_001, 0, 0, 1_000_001, 0, List.of()));
        loop.runOnce();
        verify(store).markFailed("E1", ExportFailure.TOO_MANY_ROWS, 0);
        verify(store, never()).analyzeMembers();
        verify(store, never()).markReady(any(), any(), any(), any(), any());
    }

    @Test
    void successStampsTheDeadlines() {
        ExportViews.Counts counts = new ExportViews.Counts(1_000_000, 0, 0, 1_000_000, 0, List.of());
        when(store.snapshot(any(), any(), any(), any(), anyInt())).thenReturn(counts);
        loop.runOnce();
        verify(store).markReady("E1", counts, NOW, NOW.plusSeconds(7 * 86400), NOW.plusSeconds(180 * 86400));
    }

    @Test
    void statisticsAreUpdatedAfterReadyIsCommitted_withATimeLimit() {
        when(store.snapshot(any(), any(), any(), any(), anyInt())).thenReturn(SMALL);
        loop.runOnce();
        InOrder order = inOrder(store, transactions);
        order.verify(store).markReady(eq("E1"), any(), any(), any(), any());
        order.verify(transactions).commit(any());
        order.verify(store).limitStatementTime(ExportLoop.STATISTICS_TIMEOUT);
        order.verify(store).analyzeMembers();
    }

    @Test
    void statisticsFailureKeepsReady_andTheNextListIsStillProduced() {
        when(store.preparing(anyInt())).thenReturn(List.of(
                new ExportStore.Candidate("E1", NOW), new ExportStore.Candidate("E2", NOW)));
        when(store.tryLockProduction("E2")).thenReturn(true);
        when(store.lockPreparing("E2")).thenReturn(Optional.of(preparing(0)));
        when(store.snapshot(any(), any(), any(), any(), anyInt())).thenReturn(SMALL);
        doThrow(new DataAccessResourceFailureException("x", new SQLException("secret", "57014")))
                .when(store).analyzeMembers();
        loop.runOnce();
        verify(store).markReady(eq("E2"), any(), any(), any(), any());
        verify(store, times(2)).analyzeMembers();
        verify(store, never()).markFailed(any(), any(), anyInt());
    }

    @Test
    void failedProductionDoesNotUpdateStatistics() {
        when(store.snapshot(any(), any(), any(), any(), anyInt())).thenThrow(new IllegalStateException());
        loop.runOnce();
        verify(store, never()).analyzeMembers();
    }

    @Test
    void finishedByAnotherInstanceDoesNotUpdateStatistics() {
        when(store.lockPreparing("E1")).thenReturn(Optional.of(preparing(0)), Optional.empty());
        loop.runOnce();
        verify(store, never()).snapshot(any(), any(), any(), any(), anyInt());
        verify(store, never()).analyzeMembers();
    }

    /** 57014 要先當逾時；暫時性的只有用完次數才判失敗。 */
    @ParameterizedTest
    @CsvSource({
        "57014,QUERY_TIMEOUT,0",
        "23514,PROCESSING_FAILED,0",
        "40001,PROCESSING_FAILED,3",
        "53200,PROCESSING_FAILED,3"
    })
    void failuresFollowTheContractTable(String state, ExportFailure failure, int minAttempts) {
        when(store.snapshot(any(), any(), any(), any(), anyInt()))
                .thenThrow(new DataAccessResourceFailureException("x", new SQLException("secret", state)));
        loop.runOnce();
        verify(store).markFailed("E1", failure, minAttempts);
    }

    @Test
    void nonDatabaseErrorFailsImmediately() {
        when(store.snapshot(any(), any(), any(), any(), anyInt())).thenThrow(new IllegalStateException());
        loop.runOnce();
        verify(store).markFailed("E1", ExportFailure.PROCESSING_FAILED, 0);
    }

    @Test
    void cleanupDeletesInBatches_andNeverThrows() {
        when(store.preparing(anyInt())).thenReturn(List.of());
        when(store.expired(NOW)).thenReturn(List.of(
                new ExportStore.Expired("A", NOW.minusSeconds(2 * 86400)), new ExportStore.Expired("B", NOW)));
        when(store.deleteMembers("A", 5_000)).thenThrow(new DataAccessResourceFailureException("x"));
        when(store.deleteMembers("B", 5_000)).thenReturn(5_000, 12, 0);
        loop.runOnce();
        loop.runOnce();
        verify(store, never()).markPurged("A", NOW);
        verify(store, org.mockito.Mockito.atLeastOnce()).markPurged("B", NOW);
        assertThat(ExportLoop.DELETE_BATCH).isEqualTo(5_000);
    }

    @Test
    void storeFailureDoesNotEscape() {
        when(store.expired(NOW)).thenThrow(new DataAccessResourceFailureException("x"));
        when(store.preparing(anyInt())).thenThrow(new DataAccessResourceFailureException("x"));
        loop.runOnce();
        verify(store, never()).addAttempt(anyString());
    }
}
