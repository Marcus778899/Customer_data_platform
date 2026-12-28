package com.cdp.acceptance.exportoutboundapi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;

/**
 * export.md §6「帳號動作」、spec 07「V22」：核心帳號是只有 {@code CREATEROLE} 的資料庫擁有者（不是超級使用者），
 * 由它跑 Flyway 與三支 {@code tools/outbound} 腳本（{@code psql -v reader=<帳號>}）。角色是整個叢集共用，
 * 每個測試用自己的 PostgreSQL 容器；檢查用另一個超級使用者 {@code ops_admin}。
 */
@Timeout(value = 5, unit = TimeUnit.MINUTES, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class OutboundScriptsAcceptanceTest {

    private static final String OPS = "ops_admin";
    private static final String CORE = "core_owner";
    private static final String DB = "coredb";
    private static final String OPS_PASSWORD = "ops-pw-" + UUID.randomUUID();
    private static final String CORE_PASSWORD = "core-pw-" + UUID.randomUUID();
    private static final String PASSWORD = "reader-pw-" + UUID.randomUUID();
    private static final String CREATE = "reader-create.sql";
    private static final String REVOKE = "reader-revoke.sql";
    private static final String ROTATE = "reader-rotate.sql";

    private PostgreSQLContainer pg;
    private JdbcTemplate ops;

    @BeforeEach
    void startCluster() {
        pg = new PostgreSQLContainer("postgres:18-alpine");
        pg.start();
        JdbcTemplate bootstrap =
                new JdbcTemplate(new DriverManagerDataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword()));
        bootstrap.execute("create role " + OPS + " superuser login password '" + OPS_PASSWORD + "'");
        bootstrap.execute("create role " + CORE + " login createrole password '" + CORE_PASSWORD + "'");
        bootstrap.execute("create database " + DB + " owner " + CORE);
        Flyway.configure()
                .dataSource(url(), CORE, CORE_PASSWORD)
                .locations("classpath:db/migration")
                .load()
                .migrate();
        ops = new JdbcTemplate(new DriverManagerDataSource(url(), OPS, OPS_PASSWORD));
        for (String script : List.of(CREATE, REVOKE, ROTATE)) {
            pg.copyFileToContainer(MountableFile.forHostPath(repoFile("tools/outbound/" + script)), "/tmp/" + script);
        }
    }

    @AfterEach
    void stopCluster() {
        if (pg != null) pg.stop();
    }

    private String url() {
        return "jdbc:postgresql://" + pg.getHost() + ":" + pg.getMappedPort(5432) + "/" + DB;
    }

    private static Path repoFile(String relative) {
        Path dir = Path.of("").toAbsolutePath();
        while (dir != null && !Files.exists(dir.resolve(relative))) dir = dir.getParent();
        assertThat(dir).as(relative).isNotNull();
        return dir.resolve(relative);
    }

    private record Out(int exit, String text) {}

    private Out psql(String script, String executor, String reader) throws IOException, InterruptedException {
        var r = pg.execInContainer(
                "psql", "-X", "-v", "ON_ERROR_STOP=1", "-v", "reader=" + reader,
                "-U", executor, "-d", DB, "-f", "/tmp/" + script);
        return new Out(r.getExitCode(), r.getStdout() + r.getStderr());
    }

    private static String shownPassword(Out out) {
        Matcher m = Pattern.compile("password=(\\S+)").matcher(out.text());
        assertThat(m.find()).as(out.text()).isTrue();
        String password = m.group(1);
        assertThat(out.text().split(Pattern.quote(password), -1)).as("密碼只顯示一次").hasSize(2);
        return password;
    }

    private static String uniq() {
        return "rd_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    private Connection connect(String user, String password) throws SQLException {
        return DriverManager.getConnection(url(), user, password);
    }

    private static List<String> lists(Connection c) throws SQLException {
        List<String> out = new ArrayList<>();
        try (Statement st = c.createStatement();
                ResultSet rs = st.executeQuery("select list_id from outbound.list")) {
            while (rs.next()) out.add(rs.getString(1));
        }
        return out;
    }

    private static String setting(Connection c, String name) throws SQLException {
        try (Statement st = c.createStatement();
                ResultSet rs = st.executeQuery("select current_setting('" + name + "')")) {
            rs.next();
            return rs.getString(1);
        }
    }

    /** 以核心帳號建好帳號，回傳腳本顯示的密碼。 */
    private String created(String reader) throws Exception {
        Out out = psql(CREATE, CORE, reader);
        assertThat(out.exit()).as(out.text()).isZero();
        return shownPassword(out);
    }

    private boolean exists(String role) {
        return ops.queryForObject("select count(*) from pg_roles where rolname = ?", Integer.class, role) == 1;
    }

    private boolean canLogin(String role) {
        return ops.queryForObject("select rolcanlogin from pg_roles where rolname = ?", Boolean.class, role);
    }

    private Map<String, Object> roleState(String role) {
        return ops.queryForMap("select rolcanlogin, rolpassword from pg_authid where rolname = ?", role);
    }

    private int connections(String role) {
        return ops.queryForObject("select count(*) from pg_stat_activity where usename = ?", Integer.class, role);
    }

    /** 直接寫一份放給 reader 的名單（不經核心服務）。 */
    private void shareList(String exportId, String reader) {
        ops.update("insert into audience_export (export_id, segment_id, segment_version, segment_name,"
                + " audience_versions, columns, status, members, suppressed, no_identifier, exported,"
                + " consent_unknown, identifier_counts, created_by, created_at, snapshot_at, csv_expires_at,"
                + " expires_at) values (?, 'SEG', 1, '腳本名單', '{}'::jsonb, '[]'::jsonb, 'READY', 1, 0, 0, 1, 0,"
                + " '[]'::jsonb, 'qa', now(), now(), now() + interval '1 day', now() + interval '2 days')", exportId);
        ops.update("insert into audience_export_member (export_id, row_no, profile_id, identifiers, attributes)"
                + " values (?, 1, 'P1', '{\"MEMBER_ID\":\"m1\"}'::jsonb, '{}'::jsonb)", exportId);
        ops.update("insert into audience_export_reader (export_id, reader, reader_oid, shared_by, shared_at)"
                + " select ?, rolname, oid, 'qa', now() from pg_roles where rolname = ?", exportId, reader);
    }

    @Test
    void v22_runsAsCreateroleOwner_andItsViewsWork() throws Exception {
        assertThat(ops.queryForObject("select rolsuper from pg_roles where rolname = ?", Boolean.class, CORE))
                .isFalse();
        assertThat(ops.queryForList("select viewname || ':' || viewowner from pg_views where schemaname = 'outbound'",
                        String.class))
                .containsExactlyInAnyOrder("list:" + CORE, "list_member:" + CORE);
        assertThat(ops.queryForObject("select rolcanlogin from pg_roles where rolname = 'cdp_outbound_reader'",
                        Boolean.class))
                .isFalse();

        String reader = uniq();
        String password = created(reader);
        shareList("EXP1", reader);
        try (Connection c = connect(reader, password)) {
            assertThat(lists(c)).containsExactly("EXP1");
        }
    }

    @Test
    void create_makesALimitedAccount_thatReadsNothingYet() throws Exception {
        String other = uniq();
        created(other);
        shareList("EXP1", other);
        String reader = uniq();
        String password = created(reader);

        Map<String, Object> role = ops.queryForMap(
                "select rolcanlogin, rolconnlimit, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls"
                        + " from pg_roles where rolname = ?", reader);
        assertThat(role).containsEntry("rolcanlogin", true).containsEntry("rolconnlimit", 5)
                .containsEntry("rolsuper", false).containsEntry("rolcreaterole", false)
                .containsEntry("rolcreatedb", false).containsEntry("rolreplication", false)
                .containsEntry("rolbypassrls", false);
        assertThat(ops.queryForList(
                        "select g.rolname from pg_auth_members a join pg_roles g on g.oid = a.roleid"
                                + " join pg_roles m on m.oid = a.member where m.rolname = ?", String.class, reader))
                .containsExactly("cdp_outbound_reader");
        try (Connection c = connect(reader, password)) {
            assertThat(setting(c, "statement_timeout")).isEqualTo("5min");
            assertThat(setting(c, "idle_in_transaction_session_timeout")).isEqualTo("5min");
            assertThat(setting(c, "default_transaction_read_only")).isEqualTo("on");
            assertThat(setting(c, "default_transaction_isolation")).isEqualTo("read committed");
            assertThat(lists(c)).isEmpty();
        }
    }

    @Test
    void create_refusesExistingNames_andBadNames() throws Exception {
        String reader = uniq();
        String password = created(reader);
        Object before = roleState(reader).get("rolpassword");
        String sender = "sn_" + uniq();
        ops.execute("create role " + sender + " login password '" + PASSWORD + "' in role cdp_landing_sender");

        for (String name : List.of(reader, sender, CORE)) {
            Object old = roleState(name).get("rolpassword");
            Out out = psql(CREATE, CORE, name);
            assertThat(out.exit()).as(out.text()).isNotZero();
            assertThat(out.text()).contains("ERROR:");
            assertThat(roleState(name).get("rolpassword")).isEqualTo(old);
        }
        assertThat(roleState(reader).get("rolpassword")).isEqualTo(before);
        connect(reader, password).close();
        assertThat(ops.queryForObject("select pg_has_role(?, 'cdp_outbound_reader', 'MEMBER')", Boolean.class, sender))
                .isFalse();

        for (String bad : List.of("ab", "1reader", "Reader_x", "a-b-c", "a".repeat(64))) {
            Out out = psql(CREATE, CORE, bad);
            assertThat(out.exit()).as(bad + " " + out.text()).isNotZero();
        }
        assertThat(ops.queryForObject(
                        "select count(*) from pg_auth_members a join pg_roles m on m.oid = a.member"
                                + " where a.roleid = 'cdp_outbound_reader'::regrole and not a.admin_option",
                        Integer.class))
                .isEqualTo(1);
    }

    @Test
    void create_refusesWhilePublicHasTemporary() throws Exception {
        ops.execute("grant temporary on database " + DB + " to public");
        String reader = uniq();

        Out out = psql(CREATE, CORE, reader);

        assertThat(out.exit()).as(out.text()).isNotZero();
        assertThat(out.text()).contains("ERROR:");
        assertThat(exists(reader)).isFalse();
    }

    @Test
    void rotate_replacesThePassword_keepsConnections_andNeverReEnables() throws Exception {
        String reader = uniq();
        String old = created(reader);
        try (Connection open = connect(reader, old)) {
            Out out = psql(ROTATE, CORE, reader);
            assertThat(out.exit()).as(out.text()).isZero();
            String fresh = shownPassword(out);

            assertThatThrownBy(() -> connect(reader, old).close()).isInstanceOf(SQLException.class);
            connect(reader, fresh).close();
            assertThat(lists(open)).isEmpty();

            ops.execute("alter role " + reader + " nologin");
            psql(ROTATE, CORE, reader);
            assertThat(canLogin(reader)).isFalse();
        }
    }

    /** 資料庫預設 md5 時，PostgreSQL 18 的警告會帶整句 SQL（含明文密碼）：腳本要固定用 scram。 */
    @Test
    void createAndRotate_storeScram_andLeakNothing_evenWhenTheDatabaseDefaultsToMd5() throws Exception {
        ops.execute("alter database " + DB + " set password_encryption = 'md5'");
        try (Connection c = connect(CORE, CORE_PASSWORD)) {
            assertThat(setting(c, "password_encryption")).as("情境：預設是 md5").isEqualTo("md5");
        }
        String reader = uniq();

        for (String script : List.of(CREATE, ROTATE)) {
            Out out = psql(script, CORE, reader);

            assertThat(out.exit()).as(out.text()).isZero();
            String password = shownPassword(out);
            assertThat(out.text()).as(script).doesNotContain("WARNING");
            assertThat(pg.getLogs()).as(script + " 的伺服器 log").doesNotContain(password);
            assertThat((String) roleState(reader).get("rolpassword")).as(script).startsWith("SCRAM-SHA-256$");
            connect(reader, password).close();
        }
    }

    @Test
    void revoke_withSignalPrivilege_leavesNoConnection_evenWhileTheAccountKeepsReconnecting() throws Exception {
        ops.execute("grant pg_signal_backend to " + CORE);
        String reader = uniq();
        String password = created(reader);
        String other = uniq();
        String otherPassword = created(other);

        AtomicBoolean stop = new AtomicBoolean();
        List<Connection> opened = new ArrayList<>();
        Thread reconnecting = new Thread(() -> {
            long deadline = System.currentTimeMillis() + 60_000;
            while (!stop.get() && System.currentTimeMillis() < deadline) {
                try {
                    if (opened.size() >= 4) opened.remove(0).close();
                    Thread.sleep(20);
                    opened.add(connect(reader, password));
                } catch (SQLException refused) {
                    // 撤銷後連不上；舊連線留著不主動關，交給腳本中斷
                } catch (InterruptedException e) {
                    return;
                }
            }
        });
        try (Connection kept = connect(other, otherPassword)) {
            reconnecting.start();
            long deadline = System.currentTimeMillis() + 30_000;
            while (connections(reader) < 3) {
                assertThat(System.currentTimeMillis()).isLessThan(deadline);
                Thread.sleep(20);
            }

            Out out = psql(REVOKE, CORE, reader);

            assertThat(out.exit()).as(out.text()).isZero();
            assertThat(canLogin(reader)).isFalse();
            // 中斷只是送訊號：給一點時間再確認
            Thread.sleep(1_000);
            assertThat(connections(reader)).isZero();
            assertThatThrownBy(() -> connect(reader, password).close()).isInstanceOf(SQLException.class);
            assertThat(canLogin(other)).isTrue();
            assertThat(lists(kept)).isEmpty();
        } finally {
            stop.set(true);
            reconnecting.join(10_000);
            for (Connection c : opened) {
                try {
                    c.close();
                } catch (SQLException ignored) {
                    // 已被中斷
                }
            }
        }
    }

    @Test
    void revoke_withoutSignalPrivilege_fails_butLoginAndNewQueriesAreAlreadyShut_andCanBeRerun() throws Exception {
        String reader = uniq();
        String password = created(reader);
        shareList("EXP1", reader);
        try (Connection open = connect(reader, password)) {
            assertThat(lists(open)).containsExactly("EXP1");

            Out out = psql(REVOKE, CORE, reader);

            assertThat(out.exit()).as(out.text()).isNotZero();
            assertThat(out.text()).contains("ERROR:");
            assertThat(canLogin(reader)).isFalse();
            assertThatThrownBy(() -> connect(reader, password).close()).isInstanceOf(SQLException.class);
            assertThat(lists(open)).isEmpty();
            assertThat(connections(reader)).isEqualTo(1);

            ops.execute("grant pg_signal_backend to " + CORE);
            Out again = psql(REVOKE, CORE, reader);
            assertThat(again.exit()).as(again.text()).isZero();
            Thread.sleep(500);
            assertThat(connections(reader)).isZero();
        }
    }

    @Test
    void revokeAndRotate_onlyAcceptOutboundReaderAccounts() throws Exception {
        String stranger = uniq();
        String sender = uniq();
        String superMember = uniq();
        String adminMember = uniq();
        String self = uniq();
        String reader = uniq();
        created(reader);
        String indirect = uniq();
        String login = " login password '" + PASSWORD + "'";
        ops.execute("create role " + stranger + login);
        ops.execute("create role " + sender + login + " in role cdp_landing_sender");
        ops.execute("create role " + superMember + " superuser" + login + " in role cdp_outbound_reader");
        ops.execute("create role " + adminMember + login);
        ops.execute("grant cdp_outbound_reader to " + adminMember + " with admin option");
        ops.execute("create role " + indirect + login + " in role " + reader);
        ops.execute("create role " + self + login + " createrole in role cdp_outbound_reader");

        for (String script : List.of(REVOKE, ROTATE)) {
            for (String target : List.of(stranger, sender, superMember, adminMember, indirect, CORE)) {
                assertRefused(script, OPS, target);
            }
            assertRefused(script, self, self);
        }
    }

    private void assertRefused(String script, String executor, String target) throws Exception {
        Map<String, Object> before = roleState(target);
        Out out = psql(script, executor, target);
        assertThat(out.exit()).as(script + " " + target + " " + out.text()).isNotZero();
        assertThat(out.text()).contains("ERROR:");
        Map<String, Object> after = roleState(target);
        assertThat(after.get("rolpassword")).isEqualTo(before.get("rolpassword"));
        assertThat(after.get("rolcanlogin")).isEqualTo(true);
    }

    @Test
    void readmeAndScriptHeaders_stateThePrerequisites() throws IOException {
        String readme = Files.readString(repoFile("tools/outbound/README.md"), StandardCharsets.UTF_8);
        assertThat(readme).containsIgnoringCase("read committed")
                .contains("postgres_fdw", "pg_signal_backend", "verify-full", CREATE, REVOKE, ROTATE);
        String header = Files.readString(repoFile("tools/outbound/" + REVOKE), StandardCharsets.UTF_8)
                .lines()
                .takeWhile(l -> l.startsWith("--") || l.isBlank())
                .reduce("", (a, b) -> a + b + "\n");
        assertThat(header).contains("pg_signal_backend");
    }
}
