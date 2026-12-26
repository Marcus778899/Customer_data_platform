package com.cdp.audience;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.QueryTimeoutException;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.journey.DraftAudienceCounts.CancelledHold;
import com.cdp.journey.JourneyDefinition;
import com.cdp.journey.JourneyDefinitionStore;
import com.cdp.journey.JourneyNodeDefinition;
import com.cdp.journey.JourneyStatus;

class AudienceEntriesTest {

    private static final Instant NOW = Instant.parse("2026-12-27T00:00:00Z");

    private final AudienceWatchStore watches = mock(AudienceWatchStore.class);
    private final AudienceStore store = mock(AudienceStore.class);
    private final AudienceMembership membership = mock(AudienceMembership.class);
    private final AudienceVersions versions = mock(AudienceVersions.class);
    private final JourneyDefinitionStore definitions = mock(JourneyDefinitionStore.class);
    private final AudienceEntries entries = new AudienceEntries(
            watches,
            store,
            membership,
            versions,
            definitions,
            new AudienceEntryProperties("PT1H", "PT8S", "3"),
            Clock.fixed(NOW, ZoneOffset.UTC));

    private static AudienceWatchStore.Watch watch(String nodeId, String segmentId, int version, boolean active) {
        return new AudienceWatchStore.Watch("j1", nodeId, 1, segmentId, Map.of(segmentId, version), 3600, active);
    }

    private void publishes(String... nodeAndSegment) {
        List<JourneyNodeDefinition> nodes = new java.util.ArrayList<>();
        Map<String, Integer> pins = new LinkedHashMap<>();
        for (int i = 0; i < nodeAndSegment.length; i += 2) {
            nodes.add(new JourneyNodeDefinition(
                    nodeAndSegment[i],
                    "AudienceSourceNode",
                    null,
                    Map.of("segment_id", nodeAndSegment[i + 1]),
                    Map.of()));
            pins.put(nodeAndSegment[i + 1], 1);
            when(versions.closure(eq(nodeAndSegment[i + 1]), any())).thenReturn(Map.of(nodeAndSegment[i + 1], 1));
        }
        when(definitions.find("j1", 2)).thenReturn(Optional.of(new JourneyDefinition(
                "j1", 2, "n", null, JourneyStatus.ACTIVE, Map.of(), "start", nodes, NOW, NOW, pins)));
    }

    @BeforeEach
    void timeout() {
        when(store.statementTimeout()).thenReturn("0");
    }

    @Test
    void unchangedEntryContinues_changedRestarts_removedStops() {
        when(watches.lockWatches("j1")).thenReturn(List.of(
                watch("same", "s1", 1, true), watch("changed", "s2", 9, true), watch("removed", "s3", 1, true)));
        when(watches.lockOpenHold("j1", "changed")).thenReturn(Optional.of("h_changed"));
        when(watches.lockOpenHold("j1", "removed")).thenReturn(Optional.of("h_removed"));
        when(watches.countHeld(eq("j1"), anyString())).thenReturn(4);
        publishes("same", "s1", "changed", "s2");

        entries.published("j1", 2);

        verify(watches).continueWatch("j1", "same", 2, 86400);
        verify(watches, never()).recordBaseline(eq("j1"), eq("same"), any(), any());
        verify(watches).recordBaseline(eq("j1"), eq("changed"), any(), eq(NOW.plusSeconds(86400)));
        verify(watches).closeHold(
                "h_changed", EntryHoldStatus.CANCELLED, 4, null, NOW, AudienceEntries.CHANGED_NOTE);
        verify(watches).closeHold(
                "h_removed", EntryHoldStatus.CANCELLED, 4, null, NOW, AudienceEntries.REMOVED_NOTE);
        verify(watches).deactivate("j1", "removed");
        verify(store).restoreStatementTimeout("0");
    }

    @Test
    void deactivatedEntryAddedBackStartsOver() {
        when(watches.lockWatches("j1")).thenReturn(List.of(watch("a", "s1", 1, false)));
        publishes("a", "s1");

        entries.published("j1", 2);

        verify(watches).restartWatch(any(), eq(NOW.plusSeconds(3600)));
        verify(watches, never()).continueWatch(anyString(), anyString(), anyInt(), anyLong());
    }

    @Test
    void baselineTimeoutIs503_otherErrorsPassThrough() {
        publishes("a", "s1");
        doThrow(new QueryTimeoutException("x", new SQLException("x", "57014")))
                .when(watches)
                .recordBaseline(any(), any(), any(), any());

        assertThatThrownBy(() -> entries.published("j1", 2))
                .isInstanceOfSatisfying(
                        ApiException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.AUDIENCE_QUERY_TIMEOUT));

        doThrow(new QueryTimeoutException("other"))
                .when(watches)
                .recordBaseline(any(), any(), any(), any());
        assertThatThrownBy(() -> entries.published("j1", 2)).isInstanceOf(QueryTimeoutException.class);
    }

    @Test
    void stopCancelsHoldsAndDeactivatesEveryEntry() {
        when(watches.lockWatches("j1")).thenReturn(List.of(watch("a", "s1", 1, true)));
        when(watches.lockOpenHold("j1", "a")).thenReturn(Optional.of("h1"));

        entries.stopped("j1");

        verify(watches).closeHold("h1", EntryHoldStatus.CANCELLED, 0, null, NOW, AudienceEntries.STOPPED_NOTE);
        verify(watches).deactivate("j1", "a");
    }

    @Test
    void cancelledHoldsListsEntriesTheDraftWouldNotKeep() {
        Map<String, Integer> open = new LinkedHashMap<>();
        open.put("kept", 1);
        open.put("repinned", 2);
        open.put("gone", 3);
        open.put("deleted", 4);
        when(watches.openHoldCounts("j1")).thenReturn(open);
        for (String id : open.keySet()) {
            when(watches.findWatch("j1", id)).thenReturn(Optional.of(watch(id, "s_" + id, 1, true)));
        }
        when(versions.pin(List.of("s_kept"))).thenReturn(Map.of("s_kept", 1));
        when(versions.pin(List.of("s_repinned"))).thenReturn(Map.of("s_repinned", 2));
        when(versions.pin(List.of("s_deleted"))).thenReturn(Map.of());
        when(versions.closure(anyString(), any())).thenAnswer(i -> i.getArgument(1));
        List<Object> nodes = new java.util.ArrayList<>();
        for (String id : List.of("kept", "repinned", "deleted")) {
            nodes.add(Map.of("id", id, "type", "AudienceSourceNode", "config", Map.of("segment_id", "s_" + id)));
        }

        assertThat(entries.cancelledHolds("j1", Map.of("nodes", nodes), null))
                .containsExactly(
                        new CancelledHold("repinned", 2),
                        new CancelledHold("gone", 3),
                        new CancelledHold("deleted", 4));
    }
}
