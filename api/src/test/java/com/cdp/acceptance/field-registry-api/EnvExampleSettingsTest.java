package com.cdp.acceptance.fieldregistryapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import org.junit.jupiter.api.Test;

/** design/audience.md「設定」：本單一次加好本設計的設定。不用 Docker。 */
class EnvExampleSettingsTest {

    @Test
    void envExample_listsTheNewSettings() throws IOException {
        Path dir = Path.of("").toAbsolutePath();
        while (!Files.exists(dir.resolve(".env.example"))) dir = dir.getParent();
        String text = Files.readString(dir.resolve(".env.example"));
        for (String name : List.of(
                "CDP_TIME_ZONE",
                "CDP_FIELD_FLUSH_INTERVAL",
                "CDP_AUDIENCE_QUERY_TIMEOUT",
                "CDP_AUDIENCE_ESTIMATE_TIMEOUT",
                "CDP_AUDIENCE_QUERY_CONCURRENCY",
                "CDP_AUDIENCE_SCAN_INTERVAL",
                "CDP_AUDIENCE_SCAN_TIMEOUT",
                "CDP_AUDIENCE_ENTRY_HOLD_THRESHOLD")) {
            assertThat(text).as(name).containsPattern("(?m)^(# )?" + name + "=");
        }
    }
}
