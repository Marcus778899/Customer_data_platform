package com.cdp.audience;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;

import org.junit.jupiter.api.Test;

class AudienceEntryPropertiesTest {

    @Test
    void emptyStringsMeanDefaults() {
        AudienceEntryProperties p = new AudienceEntryProperties("", " ", null);

        assertThat(p.interval()).isEqualTo(Duration.ofMinutes(5));
        assertThat(p.timeout()).isEqualTo(Duration.ofSeconds(60));
        assertThat(p.threshold()).isEqualTo(1000);
    }

    @Test
    void valuesAreRead() {
        AudienceEntryProperties p = new AudienceEntryProperties("PT1H", "8s", " 1 ");

        assertThat(p.interval()).isEqualTo(Duration.ofHours(1));
        assertThat(p.timeout()).isEqualTo(Duration.ofSeconds(8));
        assertThat(p.threshold()).isEqualTo(1);
    }

    @Test
    void badValuesStopStartup() {
        assertThatThrownBy(() -> new AudienceEntryProperties("soon", null, null))
                .hasMessageContaining("CDP_AUDIENCE_SCAN_INTERVAL");
        assertThatThrownBy(() -> new AudienceEntryProperties(null, "PT0S", null))
                .hasMessageContaining("CDP_AUDIENCE_SCAN_TIMEOUT");
        assertThatThrownBy(() -> new AudienceEntryProperties(null, null, "0"))
                .hasMessageContaining("CDP_AUDIENCE_ENTRY_HOLD_THRESHOLD");
        assertThatThrownBy(() -> new AudienceEntryProperties(null, null, "many"))
                .hasMessageContaining("CDP_AUDIENCE_ENTRY_HOLD_THRESHOLD");
    }
}
