package com.cdp.acceptance.landinge2e;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;

/** landing-e2e 驗收條件 4：送件指南寫清楚欄位、批次、重送、回填、查結果；範例沒有寫死的帳密或主機；DAG 只引用同一批 SQL。 */
class ExamplesContentAcceptanceTest extends LandingE2eBase {

    private String readme() throws IOException {
        Path p = examplesDir().resolve("README.md");
        assertThat(p).as("examples/landing/README.md（送件指南）").isRegularFile();
        return Files.readString(p, StandardCharsets.UTF_8);
    }

    @Test
    void guide_coversColumnsBatchResendBackfillAndResults() throws Exception {
        String g = readme();
        // 欄位（契約 §1）
        for (String col : List.of("batch_id", "external_key", "identifiers", "attributes", "properties", "occurred_at", "backfill")) {
            assertThat(g).as("指南提到欄位 " + col).contains(col);
        }
        assertThat(g).contains("landing.profile_upsert").contains("landing.event_import");
        // 批次與查結果（契約 §2）
        assertThat(g).contains("batch_summary").contains("complete");
        assertThat(g).contains("event_import_result").contains("profile_upsert_result");
        assertThat(g).containsAnyOf("rejected", "REJECTED");
        // 重送與回填
        assertThat(g).as("重送").containsAnyOf("重送", "重跑", "再送");
        assertThat(g).contains("DUPLICATE");
        assertThat(g).as("回填").contains("回填");
        // 出現的範例章節：純 SQL、dbt、Airflow
        assertThat(g).containsIgnoringCase("dbt").containsIgnoringCase("airflow");
    }

    @Test
    void examples_haveNoHardcodedCredentialsOrHosts() throws Exception {
        Path root = examplesDir();
        List<Path> files = exampleFiles(root);
        assertThat(files).isNotEmpty();
        Pattern host = Pattern.compile(
                "(?i)(localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0|host\\.docker\\.internal|jdbc:postgresql://|postgres(ql)?://[^\\s]*@"
                        + "|\\b\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}\\b|\\.rds\\.amazonaws\\.com|\\.postgres\\.database\\.azure\\.com)");
        // password / pass / pwd 後面直接接字面值（不是環境變數、變數或佔位符）
        Pattern pw = Pattern.compile(
                "(?im)^[^#\\n]*\\b(password|passwd|pwd)\\b\\s*[:=]\\s*['\"]?(?!\\s*$)(?!\\{\\{)(?!\\$)(?!<)(?!env_var)(?!os\\.|None|null|\\*)[A-Za-z0-9_!@#%^&*-]{3,}");
        for (Path f : files) {
            if (!isText(f)) continue;
            String rel = root.relativize(f).toString();
            String text = Files.readString(f, StandardCharsets.UTF_8);
            assertThat(host.matcher(text).find()).as("寫死的主機或位址：" + rel).isFalse();
            assertThat(pw.matcher(text).find()).as("寫死的密碼：" + rel).isFalse();
            assertThat(text).as("測試用密碼不應出現在範例：" + rel).doesNotContain("sender-pw-");
        }
    }

    @Test
    void airflowDag_exists_andReferencesTheSameSqlFiles() throws Exception {
        Path root = examplesDir();
        Path airflow = root.resolve("airflow");
        assertThat(airflow).as("examples/landing/airflow").isDirectory();
        List<Path> dags;
        try (Stream<Path> s = Files.list(airflow)) {
            dags = s.filter(p -> p.getFileName().toString().endsWith(".py")).toList();
        }
        assertThat(dags).as("DAG 檔").isNotEmpty();
        String dag = "";
        for (Path p : dags) dag += Files.readString(p, StandardCharsets.UTF_8);
        try (Stream<Path> s = Files.list(root.resolve("sql"))) {
            List<String> sqlFiles = s.map(p -> p.getFileName().toString()).filter(n -> n.endsWith(".sql")).toList();
            assertThat(sqlFiles).isNotEmpty();
            for (String n : sqlFiles) assertThat(dag).as("DAG 引用 sql/" + n).contains(n);
        }
    }
}
