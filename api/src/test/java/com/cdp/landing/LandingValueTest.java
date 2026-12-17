package com.cdp.landing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.List;

import org.junit.jupiter.api.Test;

import com.cdp.common.web.FieldError;

class LandingValueTest {

    @Test
    void outcomes_carryStatusReasonAndErrors() {
        assertThat(LandingOutcome.applied("P1").status()).isEqualTo(LandingStatus.APPLIED);
        assertThat(LandingOutcome.applied("P1").errors()).isNull();
        LandingOutcome event = LandingOutcome.appliedEvent("P1", "E1");
        assertThat(event.eventId()).isEqualTo("E1");
        assertThat(LandingOutcome.duplicate("E1", null).status()).isEqualTo(LandingStatus.DUPLICATE);
        LandingOutcome conflict = LandingOutcome.conflict();
        assertThat(conflict.status()).isEqualTo(LandingStatus.CONFLICT);
        assertThat(conflict.reason()).isEqualTo(LandingReason.IDENTIFIER_CONFLICT);
        assertThat(conflict.errors()).hasSize(1);
        LandingOutcome rejected = LandingOutcome.rejected(List.of(new FieldError("a", "b")));
        assertThat(rejected.reason()).isEqualTo(LandingReason.VALIDATION_FAILED);
        assertThat(LandingOutcome.profileNotFound().reason()).isEqualTo(LandingReason.PROFILE_NOT_FOUND);
        assertThat(LandingOutcome.processingFailed().errors()).isEmpty();
        assertThat(LandingOutcome.pending().status()).isEqualTo(LandingStatus.PENDING);
    }

    @Test
    void eventProcessor_isWaitingOnlyForPending() {
        EventImportProcessor p = (row, now) -> LandingOutcome.pending();
        assertThat(p.isWaiting(LandingOutcome.pending())).isTrue();
        assertThat(p.isWaiting(LandingOutcome.profileNotFound())).isFalse();
    }

    @Test
    void properties_validOk_andEachInvalidFieldRejectedWithoutValue() {
        Duration s = Duration.ofSeconds(2);
        LandingProperties ok = new LandingProperties(s, 500, Duration.ZERO, s, 5, s, s);
        assertThat(ok.maxAttempts()).isEqualTo(5);
        assertThatThrownBy(() -> new LandingProperties(null, 500, s, s, 5, s, s)).hasMessageContaining("poll-interval");
        assertThatThrownBy(() -> new LandingProperties(Duration.ZERO, 500, s, s, 5, s, s)).hasMessageContaining("poll-interval");
        assertThatThrownBy(() -> new LandingProperties(s, 500, s, s.negated(), 5, s, s)).hasMessageContaining("profile-wait");
        assertThatThrownBy(() -> new LandingProperties(s, 500, s, s, 5, Duration.ZERO, s)).hasMessageContaining("retention");
        assertThatThrownBy(() -> new LandingProperties(s, 500, s, s, 5, s, null)).hasMessageContaining("failed-retention");
        assertThatThrownBy(() -> new LandingProperties(s, 500, s.negated(), s, 5, s, s)).hasMessageContaining("retry-interval");
        assertThatThrownBy(() -> new LandingProperties(s, 500, null, s, 5, s, s)).hasMessageContaining("retry-interval");
        assertThatThrownBy(() -> new LandingProperties(s, 0, s, s, 5, s, s)).hasMessageContaining("batch-size");
        assertThatThrownBy(() -> new LandingProperties(s, 1, s, s, 0, s, s)).hasMessageContaining("max-attempts");
    }
}
