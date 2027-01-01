package com.cdp.acceptance.audiencecounttimeoutfix;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import org.junit.jupiter.api.Test;

/** `.env.example` 有新設定與它的說明。不用 Docker。 */
class EstimateTimeoutEnvExampleTest {

    @Test
    void newSetting_isListedWithAnExplanation_andTheDocumentedDefault() throws IOException {
        Path dir = Path.of("").toAbsolutePath();
        while (!Files.exists(dir.resolve(".env.example"))) dir = dir.getParent();
        List<String> lines = Files.readAllLines(dir.resolve(".env.example"));

        int at = -1;
        for (int i = 0; i < lines.size(); i++) {
            if (lines.get(i).matches("(# )?CDP_AUDIENCE_ESTIMATE_TIMEOUT=.*")) at = i;
        }
        assertThat(at).as(".env.example 要列 CDP_AUDIENCE_ESTIMATE_TIMEOUT").isNotNegative();
        assertThat(lines.get(at - 1)).as("上一行是說明").startsWith("#");
        assertThat(lines.get(at).substring(lines.get(at).indexOf('=') + 1).strip())
                .as("範例值不可跟預設值不同")
                .isIn("", "PT45S");
    }
}
