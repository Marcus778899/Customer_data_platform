package com.cdp.acceptance.landinghardeningapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;

/** #363、#365：範例要求驗證憑證；憑證位置、各工具寫法與既有帳號的補收方式寫進說明。只讀檔案。 */
class SenderGuideAcceptanceTest {

    private static Path repo(String relative) {
        Path dir = Path.of("").toAbsolutePath();
        while (dir != null && !Files.exists(dir.resolve(relative))) dir = dir.getParent();
        assertThat(dir).as(relative).isNotNull();
        return dir.resolve(relative);
    }

    private static String read(Path p) throws IOException {
        return Files.readString(p, StandardCharsets.UTF_8);
    }

    @Test
    void dbtProfile_readsSslmodeFromEnv_andDefaultsToVerifyFull() throws Exception {
        String profiles = read(repo("examples/landing/dbt/profiles.yml"));
        assertThat(profiles)
                .containsPattern(Pattern.compile(
                        "(?m)^\\s*sslmode:\\s*[\"']\\{\\{\\s*env_var\\(\\s*['\"]DBT_SSLMODE['\"]\\s*,\\s*"
                                + "['\"]verify-full['\"]\\s*\\)\\s*\\}\\}[\"']"));
    }

    @Test
    void guide_tellsEachToolHowToVerifyTheServerCertificate() throws Exception {
        String g = read(repo("examples/landing/README.md"));
        assertThat(g).contains("verify-full").contains("DBT_SSLMODE").contains("PGSSLMODE");
        assertThat(g).containsIgnoringCase("airflow").contains("sslmode");
        assertThat(g).as("憑證位置").containsAnyOf("sslrootcert", "PGSSLROOTCERT", "root.crt");
    }

    @Test
    void toolsGuide_explainsHowToRestrictExistingSenderAccounts() throws Exception {
        List<Path> files;
        try (Stream<Path> s = Files.walk(repo("tools/landing"))) {
            files = s.filter(Files::isRegularFile).toList();
        }
        StringBuilder all = new StringBuilder();
        for (Path f : files) all.append(read(f)).append('\n');
        String text = all.toString();
        // 連別的資料庫由 hostssl＋pg_hba.conf 限定（landing.md §5）
        assertThat(text).contains("pg_hba").contains("hostssl");
        assertThat(text).as("既有帳號怎麼補收權限").containsAnyOf("既有帳號", "既有的帳號", "既有送件帳號", "現有帳號", "現有的帳號", "已建立的帳號");
    }
}
