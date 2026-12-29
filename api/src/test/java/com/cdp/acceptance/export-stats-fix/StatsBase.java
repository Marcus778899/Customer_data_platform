package com.cdp.acceptance.exportstatsfix;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;

import com.cdp.acceptance.exportcoreapi.ExportBase;

/**
 * export-stats-fix 驗收共用：關掉相關資料表的自動更新統計，之後看到的每一次 ANALYZE 都是平台（或測試）自己做的。
 * 出件區帳號的寫法比照 export-outbound-api 的 OutboundBase（它不是 public，這裡用不到）。
 */
abstract class StatsBase extends ExportBase {

    private static final String PASSWORD = "reader-pw-" + UUID.randomUUID();

    private static final List<String> TABLES =
            List.of("audience_export_member", "suppression", "profile", "profile_identifier");

    /** view 看資料庫的真實時間：測試時鐘固定在過去的話，名單一做好就到期。 */
    @BeforeEach
    void realTime() {
        clock.set(Instant.now().truncatedTo(ChronoUnit.SECONDS));
    }

    @BeforeEach
    void autoAnalyzeOff() {
        for (String table : TABLES) jdbc.execute("alter table " + table + " set (autovacuum_enabled = false)");
    }

    @AfterEach
    void autoAnalyzeBack() {
        for (String table : TABLES) jdbc.execute("alter table " + table + " reset (autovacuum_enabled)");
    }

    /** audience_export_member 被手動更新統計的累計次數。 */
    protected long analyzeCount() {
        return jdbc.queryForObject(
                "select analyze_count from pg_stat_all_tables where relid = 'audience_export_member'::regclass",
                Long.class);
    }

    /** 資料庫規劃查詢時認定的 audience_export_member 列數。 */
    protected long estimatedMemberRows() {
        return jdbc.queryForObject(
                "select reltuples::bigint from pg_class where oid = 'audience_export_member'::regclass", Long.class);
    }

    /** 一份還沒製作、有 people 人的名單。 */
    protected String pendingList(int people) throws Exception {
        String segment = bulkAudience("g" + uniq(), people, 1);
        return create(segment, List.of("MEMBER_ID"), List.of());
    }

    /** 名單做好後統計有更新（之後的「沒更新」斷言才有對照）。 */
    protected void assertReadyListUpdatesStats(int people) throws Exception {
        long before = analyzeCount();
        String id = pendingList(people);
        ready(id);
        assertThat(members(id)).isEqualTo(people);
        await("audience_export_member analyzed", () -> analyzeCount() > before);
        assertThat(estimatedMemberRows()).isEqualTo(count("select count(*) from audience_export_member"));
    }

    protected static List<String> warnLines(String output, String exportId) {
        List<String> out = new ArrayList<>();
        for (String line : output.split("\\R")) {
            if (line.contains(" WARN ") && line.contains(exportId)) out.add(line);
        }
        return out;
    }

    // ---------- 故障 ----------

    /**
     * 另開一條連線拿住「跟 ANALYZE 互斥、跟寫入和讀取不互斥」的表鎖；close 時回滾放開。
     */
    protected AutoCloseable blockStatisticsUpdate() throws SQLException {
        Connection c = DriverManager.getConnection(
                env.getProperty("spring.datasource.url"),
                env.getProperty("spring.datasource.username"),
                env.getProperty("spring.datasource.password"));
        execute(c, "set transaction_timeout = 0");
        execute(c, "set idle_in_transaction_session_timeout = '150s'");
        execute(c, "set lock_timeout = '10s'");
        c.setAutoCommit(false);
        execute(c, "lock table audience_export_member in share update exclusive mode");
        return () -> {
            try {
                c.rollback();
            } finally {
                c.close();
            }
        };
    }

    // ---------- 出件區 ----------

    protected String createReader() {
        String name = "rd_" + uniq();
        jdbc.execute("create role " + name + " login password '" + PASSWORD + "' in role cdp_outbound_reader");
        return name;
    }

    protected Connection connect(String role) throws SQLException {
        Connection c = DriverManager.getConnection(env.getProperty("spring.datasource.url"), role, PASSWORD);
        execute(c, "set statement_timeout = '30s'");
        return c;
    }

    protected static void execute(Connection c, String sql) throws SQLException {
        try (Statement st = c.createStatement()) {
            st.execute(sql);
        }
    }

    /** 帳號查 list_member 讀到的會員編號，依 row_no。 */
    protected static List<String> readIds(Connection c, String where) throws SQLException {
        List<String> out = new ArrayList<>();
        try (Statement st = c.createStatement();
                ResultSet rs = st.executeQuery(
                        "select identifiers ->> 'MEMBER_ID' from outbound.list_member where " + where
                                + " order by row_no")) {
            while (rs.next()) out.add(rs.getString(1));
        }
        return out;
    }

    protected void share(String exportId, String reader) throws Exception {
        ok(as(admin(), "PUT", "/api/v1/exports/" + exportId + "/readers/" + reader, null), 200);
    }
}
