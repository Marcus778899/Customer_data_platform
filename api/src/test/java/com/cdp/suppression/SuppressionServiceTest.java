package com.cdp.suppression;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.Test;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.profile.ProfileReadStore;
import com.cdp.query.PiiMasker;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class SuppressionServiceTest {

    private static final Instant SEEN = Instant.parse("2026-12-28T00:00:00Z");
    private static final JsonMapper JSON = new JsonMapper();

    private final SuppressionStore store = mock(SuppressionStore.class);
    private final ProfileReadStore profiles = mock(ProfileReadStore.class);
    private final SuppressionService service = new SuppressionService(
            store, profiles, null, mock(PiiMasker.class), () -> "ID", Clock.systemUTC());

    private static JsonNode body(int count) {
        return JSON.readTree(
                "{\"active_count\":" + count + ",\"as_of\":\"2026-12-28T00:00:00Z\",\"reason\":\" ok \"}");
    }

    private void given(Instant liftedAt, SuppressionStore.Active... active) {
        when(store.find("S1")).thenReturn(Optional.of(new SuppressionStore.Row(
                "S1", "PROFILE", "P", "P", null, null, null, SuppressionSource.MANUAL, null, null, null, null,
                null, SEEN, null, liftedAt, null)));
        when(store.lockActive(any())).thenReturn(List.of(active));
    }

    private void assertNothingLifted(int count, ErrorCode code) {
        assertThatThrownBy(() -> service.lift("S1", body(count), null))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(code));
        verify(store, never()).lift(anyList(), any(), any(), any());
    }

    @Test
    void mark_insertsAgainWhenTheConflictingRowWasJustLifted() {
        when(profiles.exists("P")).thenReturn(true);
        when(store.insertManual(any(), any(), any(), any(), any())).thenReturn(false, true);
        when(store.findActiveManual("P")).thenReturn(Optional.empty(), Optional.of(new SuppressionStore.Row(
                "S2", "PROFILE", "P", "P", null, null, null, SuppressionSource.MANUAL, null, null, null, null,
                null, SEEN, null, null, null)));

        SuppressionService.Marked marked = service.mark(JSON.readTree("{\"profile_id\":\"P\"}"), null);

        assertThat(marked.created()).isTrue();
        assertThat(marked.suppression().suppressionId()).isEqualTo("S2");
    }

    @Test
    void liftedRow_isReportedFirst() {
        given(SEEN);
        assertNothingLifted(5, ErrorCode.SUPPRESSION_LIFTED);
    }

    @Test
    void rowLiftedWhileWaitingForTheLock_isReportedAsLifted() {
        given(null, new SuppressionStore.Active("S2", SEEN));
        assertNothingLifted(1, ErrorCode.SUPPRESSION_LIFTED);
    }

    @Test
    void differentCountOrNewerRow_liftsNothing() {
        given(null, new SuppressionStore.Active("S1", SEEN));
        assertNothingLifted(2, ErrorCode.SUPPRESSION_CHANGED);
        given(null, new SuppressionStore.Active("S1", SEEN.plusMillis(1)));
        assertNothingLifted(1, ErrorCode.SUPPRESSION_CHANGED);
    }

    @Test
    void sameAsSeen_liftsEverything() {
        given(null, new SuppressionStore.Active("S1", SEEN), new SuppressionStore.Active("S2", SEEN));
        when(store.lift(anyList(), any(), any(), any())).thenReturn(2);

        assertThat(service.lift("S1", body(2), "U").liftedCount()).isEqualTo(2);
    }
}
