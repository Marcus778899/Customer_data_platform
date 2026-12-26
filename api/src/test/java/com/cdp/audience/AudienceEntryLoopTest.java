package com.cdp.audience;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.sql.SQLException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.transaction.PlatformTransactionManager;

import com.cdp.delivery.LoopProperties;
import com.cdp.engine.JourneyRuntime;
import com.cdp.engine.runtime.EngineProperties;
import com.cdp.journey.JourneyDefinitionStore;
import com.cdp.journey.JourneyStore;

class AudienceEntryLoopTest {

    private static final Instant NOW = Instant.parse("2026-12-27T00:00:00Z");
    private static final AudienceWatchStore.MemberKey MEMBER = new AudienceWatchStore.MemberKey("j1", "a", "p1");

    private final AudienceWatchStore watches = mock(AudienceWatchStore.class);
    private final AudienceMembership membership = mock(AudienceMembership.class);
    private final JourneyStore journeys = mock(JourneyStore.class);
    private final JourneyRuntime runtime = mock(JourneyRuntime.class);
    private final AudienceEntryLoop loop = new AudienceEntryLoop(
            watches,
            mock(AudienceStore.class),
            membership,
            mock(JourneyDefinitionStore.class),
            journeys,
            runtime,
            () -> "h1",
            new AudienceEntryProperties("PT1H", "PT8S", "3"),
            new EngineProperties(Duration.ofSeconds(1), 100),
            new LoopProperties(Duration.ofSeconds(1)),
            Clock.fixed(NOW, ZoneOffset.UTC),
            mock(PlatformTransactionManager.class));

    private void pending(int attempts, boolean active) {
        when(watches.duePending(NOW, 100)).thenReturn(List.of(MEMBER));
        when(watches.lockPending(MEMBER, NOW))
                .thenReturn(Optional.of(new AudienceWatchStore.Pending(1, NOW, attempts)));
        when(watches.findWatch("j1", "a"))
                .thenReturn(Optional.of(
                        new AudienceWatchStore.Watch("j1", "a", 2, "s1", Map.of("s1", 1), 3600, active)));
    }

    @Test
    void failedScanIsPostponed_withoutLeakingTheQueryMessage() {
        when(watches.dueWatches(NOW, 100)).thenReturn(List.of(new AudienceWatchStore.WatchKey("j1", "a")));
        when(watches.lockDueWatch("j1", "a", NOW))
                .thenThrow(new QueryTimeoutException("secret value", new SQLException("secret", "57014")));

        assertThat(loop.runOnce()).isZero();

        verify(watches)
                .markScanFailed("j1", "a", NOW.plus(Duration.ofHours(1)), "QueryTimeoutException SQLSTATE 57014");
    }

    @Test
    void failedEntryBacksOff_atMostOneDay_andKeepsPending() {
        pending(10, true);
        when(runtime.start(any(), anyInt(), any(), any(), any(), any())).thenThrow(new IllegalStateException("x"));

        assertThat(loop.runOnce()).isZero();

        verify(watches).postpone(MEMBER, NOW.plus(Duration.ofDays(1)));
        verify(watches, never()).clearPending(any());
    }

    @Test
    void stoppedOrRemovedEntryIsDroppedWithoutStarting() {
        pending(0, false);

        assertThat(loop.runOnce()).isEqualTo(1);

        verify(watches).clearPending(MEMBER);
        verify(runtime, never()).start(any(), anyInt(), any(), any(), any(), any());

        pending(0, true);
        when(journeys.isAborted("j1")).thenReturn(true);
        loop.runOnce();
        verify(runtime, never()).start(any(), anyInt(), any(), any(), any(), any());
    }

    @Test
    void tickSurvivesAFailingRound() {
        when(watches.dueWatches(any(), anyInt())).thenThrow(new IllegalStateException("db down"));

        loop.tick();

        verify(watches, never()).cleanup(anyInt());
    }
}
