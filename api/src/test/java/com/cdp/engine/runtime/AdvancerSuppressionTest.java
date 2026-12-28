package com.cdp.engine.runtime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.BadSqlGrammarException;
import org.springframework.jdbc.UncategorizedSQLException;

import com.cdp.audience.AudienceMembership;
import com.cdp.delivery.OutboxStore;
import com.cdp.engine.StateStore;
import com.cdp.engine.model.EnrollmentState;
import com.cdp.engine.model.EnrollmentStatus;
import com.cdp.engine.model.EnrollmentTrace;
import com.cdp.engine.node.builtin.EndNode;
import com.cdp.engine.node.builtin.SendMessageNode;
import com.cdp.journey.JourneyDefinition;
import com.cdp.journey.JourneyDefinitionStore;
import com.cdp.journey.JourneyNodeDefinition;
import com.cdp.journey.JourneyStatus;
import com.cdp.profile.ProfileReadStore;

class AdvancerSuppressionTest {

    private static final Instant T0 = Instant.parse("2026-12-28T00:00:00Z");

    private final StateStore store = mock(StateStore.class);
    private final SuppressionLookup suppressions = mock(SuppressionLookup.class);

    private EnrollmentState advance(Map<String, Object> outputs) {
        Map<String, Object> config = Map.of("template_id", "tpl", "channel_id", "ch");
        JourneyDefinition journey = new JourneyDefinition(
                "j1", 1, "n", null, JourneyStatus.ACTIVE, Map.of(), "s",
                List.of(
                        new JourneyNodeDefinition("s", "SendMessageNode", null, config, outputs),
                        new JourneyNodeDefinition("sent_end", "EndNode", null, Map.of(), Map.of()),
                        new JourneyNodeDefinition("skip_end", "EndNode", null, Map.of(), Map.of())),
                T0, T0);
        JourneyDefinitionStore journeys = mock(JourneyDefinitionStore.class);
        when(journeys.find("j1", 1)).thenReturn(Optional.of(journey));
        return new DefaultEnrollmentAdvancer(
                        store,
                        journeys,
                        new NodeRegistry(List.of(new SendMessageNode(), new EndNode())),
                        mock(ProfileReadStore.class),
                        mock(OutboxStore.class),
                        Clock.fixed(T0, ZoneOffset.UTC),
                        mock(AudienceMembership.class),
                        suppressions)
                .advance(
                        new EnrollmentState(
                                "e1", "j1", 1, "p1", EnrollmentStatus.ACTIVE, "s", null, null, null, Map.of(),
                                List.of(), T0, T0, null, null),
                        null);
    }

    @Test
    void suppressed_takesSkippedWire() {
        when(suppressions.isSuppressed("p1")).thenReturn(true);

        assertThat(advance(Map.of("sent", "sent_end", "skipped", "skip_end")).currentNodeId()).isEqualTo("skip_end");
    }

    @Test
    void suppressed_withoutSkippedWire_followsSent_andTraceKeepsSkipped() {
        when(suppressions.isSuppressed("p1")).thenReturn(true);

        assertThat(advance(Map.of("sent", "sent_end")).currentNodeId()).isEqualTo("sent_end");

        ArgumentCaptor<EnrollmentTrace> traces = ArgumentCaptor.forClass(EnrollmentTrace.class);
        verify(store, org.mockito.Mockito.atLeastOnce()).save(any(), traces.capture(), any());
        assertThat(traces.getAllValues().get(0).outPort()).isEqualTo("skipped");
    }

    @Test
    void transientLookupError_propagates_withoutSaving() {
        var error = new UncategorizedSQLException("q", "select", new SQLException("lock", "55P03"));
        when(suppressions.isSuppressed("p1")).thenThrow(error);

        assertThatThrownBy(() -> advance(Map.of("sent", "sent_end"))).isSameAs(error);

        verify(store, never()).save(any(), any(), any());
    }

    @Test
    void permanentLookupError_failsTheEnrollment() {
        when(suppressions.isSuppressed("p1"))
                .thenThrow(new BadSqlGrammarException("q", "select", new SQLException("missing", "42P01")));

        assertThat(advance(Map.of("sent", "sent_end")).status()).isEqualTo(EnrollmentStatus.FAILED);
    }
}
