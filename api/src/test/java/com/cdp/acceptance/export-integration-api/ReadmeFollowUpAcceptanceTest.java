package com.cdp.acceptance.exportoutboundapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.jupiter.api.Test;

/** #470：{@code tools/outbound/README.md} 的三處小修。SQL 區塊照抄下來跑（只換佔位字）。 */
class ReadmeFollowUpAcceptanceTest extends ExportFlowBase {

    private static String readme() throws IOException {
        return Files.readString(repoFile("tools/outbound/README.md"), StandardCharsets.UTF_8);
    }

    /** 內容含 marker 的 sql 區塊（去掉清單縮排不影響 SQL）；要恰好一個。 */
    private static String sqlBlock(String marker) throws IOException {
        Matcher block = Pattern.compile("(?ms)^[ \\t]*```sql[ \\t]*\\r?\\n(.*?)^[ \\t]*```").matcher(readme());
        List<String> found = new ArrayList<>();
        while (block.find()) {
            if (block.group(1).contains(marker)) found.add(block.group(1));
        }
        assertThat(found).as("README 裡含「%s」的 sql 區塊", marker).hasSize(1);
        return found.get(0);
    }

    private static final String ADVISORY = "select count(*) from pg_proc where pronamespace ="
            + " 'pg_catalog'::regnamespace and proname ~ '^pg_(try_)?advisory_(xact_)?lock'";

    /** 收回區塊只影響跑它的那個資料庫：另開一個乾淨的跑，不碰其他測試共用的。 */
    @Test
    void revokeBlock_takesAwayLockAcquiringFunctions_butNotUnlockAll() throws Exception {
        String database = "readme_" + uniq();
        String core = "core_" + uniq();
        String sender = "sn_" + uniq();
        Reader reader = createReaderByScript();
        jdbc.execute("create database " + database);
        jdbc.execute("create role " + core + " login");
        jdbc.execute("create role " + sender + " login password 'pw-" + sender + "' in role cdp_landing_sender");
        String url = env.getProperty("spring.datasource.url").replaceFirst("/[^/?]+(\\?.*)?$", "/" + database);
        String block = sqlBlock("REVOKE EXECUTE ON FUNCTION").replace("<核心帳號>", core);

        try (Connection su = DriverManager.getConnection(
                url,
                env.getProperty("spring.datasource.username"),
                env.getProperty("spring.datasource.password"))) {
            assertThat(rows(su, "select current_database() as d").get(0).get("d")).isEqualTo(database);
            execute(su, block);

            String total = rows(su, ADVISORY).get(0).values().iterator().next();
            assertThat(Integer.parseInt(total)).isGreaterThanOrEqualTo(8);
            for (String role : List.of(reader.name(), sender)) {
                assertThat(rows(su, ADVISORY + " and has_function_privilege('" + role + "', oid, 'EXECUTE')")
                                .get(0).values())
                        .as("%s 不能取 advisory lock", role)
                        .containsExactly("0");
                assertThat(rows(su, "select count(*) from pg_proc where pronamespace = 'pg_catalog'::regnamespace"
                                        + " and proname in ('lo_creat', 'lo_create', 'lo_from_bytea')"
                                        + " and has_function_privilege('" + role + "', oid, 'EXECUTE')")
                                .get(0).values())
                        .as("%s 不能建 large object", role)
                        .containsExactly("0");
            }
            assertThat(rows(su, ADVISORY + " and has_function_privilege('" + core + "', oid, 'EXECUTE')")
                            .get(0).values())
                    .as("核心帳號要授權回去")
                    .containsExactly(total);

            for (Reader account : List.of(reader, new Reader(sender, "pw-" + sender))) {
                try (Connection c = connect(account, url)) {
                    assertNoPermission(c, "select pg_advisory_lock(1)");
                    assertNoPermission(c, "select pg_try_advisory_lock(1)");
                    assertNoPermission(c, "select pg_advisory_xact_lock(1, 2)");
                    assertNoPermission(c, "select pg_try_advisory_xact_lock_shared(1)");
                    execute(c, "select pg_advisory_unlock_all()");
                }
            }
        } finally {
            jdbc.execute("drop database " + database + " with (force)");
            jdbc.execute("drop role " + sender);
            jdbc.execute("drop role " + core);
        }
    }

    @Test
    void listingAccounts_leavesOutACoreAccountThatAlsoHasAGrantWithoutAdmin() throws Exception {
        String core = "core_" + uniq();
        String grantor = "gr_" + uniq();
        Reader reader = createReaderByScript();
        String query = sqlBlock("pg_auth_members");
        jdbc.execute("create role " + core + " login createrole");
        jdbc.execute("create role " + grantor);
        try {
            jdbc.execute("grant cdp_outbound_reader to " + grantor + " with admin option");
            jdbc.execute("grant cdp_outbound_reader to " + core + " with admin option");
            jdbc.execute("grant cdp_outbound_reader to " + core + " with admin false granted by " + grantor);
            assertThat(jdbc.queryForList(
                            "select admin_option from pg_auth_members where roleid = 'cdp_outbound_reader'::regrole"
                                    + " and member = cast(? as regrole) order by 1",
                            Boolean.class,
                            core))
                    .as("造出來的情境：一筆帶 ADMIN、一筆不帶")
                    .containsExactly(false, true);

            List<String> listed = new ArrayList<>(jdbc.queryForList(query.strip().replaceAll(";$", ""), String.class));

            assertThat(listed).contains(reader.name()).doesNotContain(core, grantor).doesNotHaveDuplicates();
        } finally {
            revoke(core, grantor);
            revoke(core, null);
            revoke(grantor, null);
            jdbc.execute("drop role " + core);
            jdbc.execute("drop role " + grantor);
        }
    }

    /** 跟撤銷、換密碼腳本同一個判斷：執行者本身不算出件區帳號。 */
    @Test
    void listingAccounts_leavesOutTheAccountRunningTheQuery() throws Exception {
        String runner = "run_" + uniq();
        Reader reader = createReaderByScript();
        String query = sqlBlock("pg_auth_members").strip().replaceAll(";$", "");
        jdbc.execute("create role " + runner + " login password 'pw-" + runner + "'");
        try {
            jdbc.execute("grant cdp_outbound_reader to " + runner);
            assertThat(jdbc.queryForList(query, String.class))
                    .as("別人來查時它是一般成員、列得出來：授權不帶 ADMIN 的情境成立")
                    .contains(runner, reader.name());

            try (Connection c = connect(new Reader(runner, "pw-" + runner))) {
                assertThat(rows(c, "select current_user as u, session_user as s").get(0).values())
                        .containsExactly(runner, runner);
                assertThat(rows(c, query).stream().map(r -> r.values().iterator().next()).toList())
                        .contains(reader.name())
                        .doesNotContain(runner);
            }
        } finally {
            revoke(runner, null);
            jdbc.execute("drop role " + runner);
        }
    }

    private void revoke(String member, String grantor) throws SQLException {
        jdbc.execute("revoke cdp_outbound_reader from " + member + (grantor == null ? "" : " granted by " + grantor)
                + " cascade");
    }

    @Test
    void slowReadingWithoutTheSetting_mentionsReadingTheWholeList() throws Exception {
        String readme = readme();
        int start = readme.indexOf("## 已建立的帳號");
        assertThat(start).as("「已建立的帳號」那一節").isNotNegative();
        int end = readme.indexOf("\n## ", start + 3);
        assertThat(readme.substring(start, end < 0 ? readme.length() : end))
                .as("沒設定的帳號，讀整份一樣會慢")
                .contains("整份");
    }
}
