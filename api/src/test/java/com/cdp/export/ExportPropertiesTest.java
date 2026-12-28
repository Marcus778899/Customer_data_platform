package com.cdp.export;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class ExportPropertiesTest {

    @Test
    void blankAndUnsetUseDefaults() {
        for (ExportProperties p : new ExportProperties[] {
            new ExportProperties(null, null, null), new ExportProperties("", " ", "")
        }) {
            assertThat(p.csvKeep()).isEqualTo(Duration.ofDays(7));
            assertThat(p.keep()).isEqualTo(Duration.ofDays(180));
            assertThat(p.productionTimeout()).isEqualTo(Duration.ofMinutes(5));
        }
    }

    @Test
    void boundariesAreAccepted() {
        ExportProperties p = new ExportProperties("PT1S", "P1DT1S", "PT1H");
        assertThat(p.csvKeep()).isEqualTo(Duration.ofSeconds(1));
        assertThat(p.keep()).isEqualTo(Duration.ofSeconds(86401));
        assertThat(p.productionTimeout()).isEqualTo(Duration.ofHours(1));
    }

    @ParameterizedTest
    @CsvSource({
        "PT0S,,,CDP_EXPORT_CSV_RETENTION",
        "P7DT1S,,,CDP_EXPORT_CSV_RETENTION",
        "seven days,,,CDP_EXPORT_CSV_RETENTION",
        "604800,,,CDP_EXPORT_CSV_RETENTION",
        ",15552000,,CDP_EXPORT_RETENTION",
        ",,+300000,CDP_EXPORT_TIMEOUT",
        ",P180DT1S,,CDP_EXPORT_RETENTION",
        ",P7DT23H,,CDP_EXPORT_RETENTION",
        ",abc,,CDP_EXPORT_RETENTION",
        ",,PT0S,CDP_EXPORT_TIMEOUT",
        ",,PT1H1S,CDP_EXPORT_TIMEOUT",
        ",,5m please,CDP_EXPORT_TIMEOUT"
    })
    void outOfRangeNamesTheVariable(String csv, String keep, String timeout, String variable) {
        assertThatThrownBy(() -> new ExportProperties(csv, keep, timeout)).hasMessageContaining(variable);
    }
}
