package com.cdp.acceptance.outboundreaderfix;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

/**
 * 驗收 5：{@code tools/outbound/README.md} 裡查 {@code outbound} 的 SQL 區塊照抄跑得動（只把 {@code <list_id>} 換掉），
 * 三種讀法都有，前後查 {@code shared_at} 的順序照 export.md §7；兩項補救與 #455 第 2、3 點寫到。
 */
class ReadmeSqlAcceptanceTest extends ReaderBase {

    private static String readme() throws IOException {
        return Files.readString(repoFile("tools/outbound/README.md"), StandardCharsets.UTF_8);
    }

    /** 所有提到 outbound.list 的 sql 區塊，依出現順序拆成一句一句（去掉註解、壓成一行、小寫）。 */
    private static List<String> readingStatements() throws IOException {
        Matcher block = Pattern.compile("(?ms)^[ \\t]*```sql[ \\t]*\\r?\\n(.*?)^[ \\t]*```").matcher(readme());
        List<String> out = new ArrayList<>();
        while (block.find()) {
            if (!block.group(1).contains("outbound.list")) continue;
            for (String s : block.group(1).replaceAll("--[^\\n]*", "").split(";")) {
                String one = s.replaceAll("\\s+", " ").trim();
                if (!one.isEmpty()) out.add(one);
            }
        }
        return out;
    }

    private static boolean fromMembers(String sql) {
        return sql.toLowerCase(Locale.ROOT).startsWith("select")
                && sql.toLowerCase(Locale.ROOT).contains("outbound.list_member");
    }

    private static boolean byRange(String sql) {
        String s = sql.toLowerCase(Locale.ROOT);
        return fromMembers(sql) && s.contains(" where ") && s.substring(s.indexOf(" where ")).contains("row_no");
    }

    private static boolean whole(String sql) {
        return fromMembers(sql) && !byRange(sql) && !sql.toLowerCase(Locale.ROOT).contains("max(");
    }

    private static boolean sharedAt(String sql) {
        String s = sql.toLowerCase(Locale.ROOT);
        return s.matches(".*\\boutbound\\.list\\b.*") && s.contains("shared_at");
    }

    @Test
    void readmeHasAllThreeWaysToRead_andTheCompletenessQueries() throws Exception {
        List<String> statements = readingStatements();
        assertThat(statements).as("讀法 1：一個查詢讀完整份").anyMatch(ReadmeSqlAcceptanceTest::whole);
        assertThat(statements).as("讀法 2：cursor").anyMatch(s -> s.toLowerCase(Locale.ROOT).startsWith("declare "));
        assertThat(statements).as("讀法 2：FETCH").anyMatch(s -> s.toLowerCase(Locale.ROOT).startsWith("fetch "));
        assertThat(statements).as("讀法 3：row_no 區間").anyMatch(ReadmeSqlAcceptanceTest::byRange);

        List<Integer> sharedAt = IntStream.range(0, statements.size())
                .filter(i -> sharedAt(statements.get(i)))
                .boxed()
                .toList();
        int firstMax = IntStream.range(0, statements.size())
                .filter(i -> statements.get(i).toLowerCase(Locale.ROOT).contains("max(row_no)"))
                .findFirst()
                .orElseThrow(() -> new AssertionError("讀法 3 要先取 max(row_no)：" + statements));
        int lastRange = IntStream.range(0, statements.size())
                .filter(i -> byRange(statements.get(i)))
                .reduce((a, b) -> b)
                .orElseThrow();
        assertThat(sharedAt).as("開始讀之前先記下 shared_at：%s", statements).anyMatch(i -> i < firstMax);
        assertThat(sharedAt).as("讀完後再查一次 shared_at：%s", statements).anyMatch(i -> i > lastRange);
    }

    @Test
    void readmeSql_runsAsAReaderAccount() throws Exception {
        String list = create(bulkAudience("g" + uniq(), 3, 1), List.of("MEMBER_ID"), List.of());
        ready(list);
        Reader reader = createReaderByScript();
        share(list, reader);
        List<String> statements = readingStatements();
        assertThat(statements).isNotEmpty();

        int rangeRows = 0;
        try (Connection c = connect(reader)) {
            execute(c, "set statement_timeout = '30s'");
            for (String statement : statements) {
                String sql = statement.replace("<list_id>", list).replaceAll("01J[0-9A-Z]{23}", list);
                int rows = run(c, sql);
                // 查名單內容與 shared_at 的句子要真的讀到東西（佔位字沒換到的話會是 0 列）
                if (byRange(sql)) rangeRows += rows;
                else if (fromMembers(sql) || sharedAt(sql)) assertThat(rows).as(sql).isPositive();
            }
        }
        assertThat(rangeRows).as("讀法 3 的區間讀到列").isPositive();
    }

    /** 回傳讀到幾列；沒有結果集的句子是 0。 */
    private static int run(Connection c, String sql) throws SQLException {
        int rows = 0;
        try (Statement st = c.createStatement()) {
            if (st.execute(sql)) {
                try (ResultSet rs = st.getResultSet()) {
                    while (rs.next()) rows++;
                }
            }
        }
        return rows;
    }

    @Test
    void readmeStatesTheTwoRemedies_andTheAdvisoryLockCaveats() throws IOException {
        String readme = readme();
        assertThat(readme)
                .as("之前建立的帳號要補跑的設定")
                .containsPattern("(?i)ALTER\\s+ROLE\\s+\\S+\\s+SET\\s+enable_nestloop\\s*(=|TO)\\s*off");
        assertThat(readme)
                .as("更新統計失敗時的手動補救")
                .containsPattern("(?i)ANALYZE\\s+(public\\.)?audience_export_member");
        assertThat(readme)
                .as("#455：非超級使用者跑收回區塊只出警告，代表沒生效")
                .contains("no privileges could be revoked");
        assertThat(readme).as("#455：也收回了 pg_advisory_unlock_all 的副作用").contains("pg_advisory_unlock_all");
    }
}
