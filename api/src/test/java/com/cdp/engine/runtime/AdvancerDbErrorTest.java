package com.cdp.engine.runtime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.sql.SQLException;
import java.sql.SQLTransientConnectionException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Stream;

import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.BadSqlGrammarException;
import org.springframework.jdbc.CannotGetJdbcConnectionException;
import org.springframework.transaction.CannotCreateTransactionException;

import com.cdp.audience.AudienceMembership;
import com.cdp.delivery.OutboxStore;
import com.cdp.engine.StateStore;
import com.cdp.engine.model.EnrollmentState;
import com.cdp.engine.model.EnrollmentStatus;
import com.cdp.engine.node.DataRequirements;
import com.cdp.engine.node.JourneyNode;
import com.cdp.journey.JourneyDefinition;
import com.cdp.journey.JourneyDefinitionStore;
import com.cdp.journey.JourneyNodeDefinition;
import com.cdp.profile.ProfileReadStore;

@ExtendWith(OutputCaptureExtension.class)
class AdvancerDbErrorTest {

    private static final Instant T0 = Instant.parse("2026-12-28T00:00:00Z");

    private final StateStore store = mock(StateStore.class);
    private final AudienceMembership audiences = mock(AudienceMembership.class);

    private final SuppressionLookup suppressions = mock(SuppressionLookup.class);

    private DefaultEnrollmentAdvancer advancer() {
        JourneyNodeDefinition node = mock(JourneyNodeDefinition.class);
        when(node.id()).thenReturn("c1");
        when(node.type()).thenReturn("ConditionNode");
        when(node.config()).thenReturn(Map.of());
        JourneyDefinition journey = mock(JourneyDefinition.class);
        when(journey.node("c1")).thenReturn(Optional.of(node));
        when(journey.settings()).thenReturn(Map.of());
        when(journey.audienceVersions()).thenReturn(Map.of("s1", 1));
        JourneyDefinitionStore journeys = mock(JourneyDefinitionStore.class);
        when(journeys.find("j1", 1)).thenReturn(Optional.of(journey));
        JourneyNode impl = mock(JourneyNode.class);
        when(impl.requirements(any())).thenReturn(new DataRequirements(java.util.Set.of(), java.util.Set.of("s1"), false));
        NodeRegistry nodes = mock(NodeRegistry.class);
        when(nodes.get("ConditionNode")).thenReturn(impl);
        return new DefaultEnrollmentAdvancer(
                store,
                journeys,
                nodes,
                mock(ProfileReadStore.class),
                mock(OutboxStore.class),
                Clock.fixed(T0, ZoneOffset.UTC),
                audiences,
                suppressions);
    }

    private static EnrollmentState active() {
        return new EnrollmentState(
                "e1", "j1", 1, "p1", EnrollmentStatus.ACTIVE, "c1", null, null, null, Map.of(), List.of(), T0, T0,
                null, null);
    }

    static Stream<RuntimeException> connectionErrors() {
        return Stream.of(
                new CannotGetJdbcConnectionException("m", new SQLTransientConnectionException("pool timeout")),
                new CannotCreateTransactionException("m", new SQLException("closed")));
    }

    @ParameterizedTest
    @MethodSource("connectionErrors")
    void connectionErrorsWithoutSqlState_neverFailTheEnrollment(RuntimeException error) {
        when(audiences.isPinnedMember(any(), any(), any(), any())).thenThrow(error);

        assertThatThrownBy(() -> advancer().advance(active(), null)).isSameAs(error);

        verify(store, never()).save(any(), any(), any());
    }

    static Stream<RuntimeException> permanentError() {
        return Stream.of(new BadSqlGrammarException("t", "select", new SQLException("secret-value", "42703")));
    }

    @ParameterizedTest
    @MethodSource("permanentError")
    void permanentError_failsTheEnrollment_andLogsNoMessage(RuntimeException error, CapturedOutput output) {
        when(audiences.isPinnedMember(any(), any(), any(), any())).thenThrow(error);

        assertThat(advancer().advance(active(), null).status()).isEqualTo(EnrollmentStatus.FAILED);

        assertThat(output.getAll()).contains("SQLSTATE 42703").doesNotContain("secret-value");
    }
}
