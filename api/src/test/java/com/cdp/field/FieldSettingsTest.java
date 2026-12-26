package com.cdp.field;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;

import org.junit.jupiter.api.Test;

import com.cdp.common.web.PlatformProperties;

class FieldSettingsTest {

    @Test
    void blankValuesFallBackToDefaults() {
        assertThat(new FieldProperties(null).interval()).isEqualTo(Duration.ofSeconds(5));
        assertThat(new FieldProperties("").interval()).isEqualTo(Duration.ofSeconds(5));
        assertThat(new FieldProperties("PT0.2S").interval()).isEqualTo(Duration.ofMillis(200));
        assertThat(new PlatformProperties(null).timeZone()).isEqualTo("Asia/Taipei");
        assertThat(new PlatformProperties("").zone().getId()).isEqualTo("Asia/Taipei");
        assertThat(new PlatformProperties("Europe/Paris").timeZone()).isEqualTo("Europe/Paris");
    }

    @Test
    void invalidValuesFailAndNameTheVariable() {
        for (String zone : new String[] {"Mars/Olympus", "+08:00", "Z"}) {
            assertThatThrownBy(() -> new PlatformProperties(zone)).hasMessageContaining("CDP_TIME_ZONE");
        }
        for (String interval : new String[] {"abc", "PT0S", "-PT1S"}) {
            assertThatThrownBy(() -> new FieldProperties(interval))
                    .hasMessageContaining("CDP_FIELD_FLUSH_INTERVAL");
        }
    }
}
