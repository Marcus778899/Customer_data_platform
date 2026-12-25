package com.cdp.acceptance.landingsenderguardfix;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.List;

import org.junit.jupiter.api.Test;

/** {@code tools/landing/README.md} 的三項補充說明。只讀檔案；以 {@code ##} 章節為單位比對，不限定標題與措辭。 */
class SenderGuardGuideAcceptanceTest {

    private static List<String> sections() throws IOException {
        String readme = Files.readString(
                SenderGuardBase.repoFile("tools/landing/README.md"), StandardCharsets.UTF_8);
        return List.of(readme.split("(?m)^(?=##)"));
    }

    @Test
    void guide_statesWhichAccountMayRunFlyway() throws Exception {
        assertThat(sections()).anySatisfy(s -> assertThat(s)
                .contains("Flyway", "V15", "擁有者", "成員", "超級使用者")
                .containsAnyOf("中止", "失敗"));
    }

    @Test
    void guide_explainsHugeJsonbRowsRollingBackTheUpgrade() throws Exception {
        assertThat(sections()).anySatisfy(s -> assertThat(s)
                .contains("jsonb", "升級")
                .containsAnyOf("回滾", "rollback"));
    }

    @Test
    void guide_tellsToTerminateSenderConnectionsAfterReloadingPgHba() throws Exception {
        assertThat(sections()).anySatisfy(s -> assertThat(s)
                .contains("pg_hba", "pg_reload_conf")
                .containsAnyOf("中斷", "斷線", "pg_terminate_backend"));
    }
}
