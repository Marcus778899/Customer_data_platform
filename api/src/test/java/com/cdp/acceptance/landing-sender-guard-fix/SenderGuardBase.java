package com.cdp.acceptance.landingsenderguardfix;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;

/**
 * 派工單 landing-sender-guard-fix：{@code sender-revoke.sql}、{@code sender-rotate.sql} 只能作用在送件帳號。
 * 角色是整個叢集共用、且失敗的實作會改掉核心帳號，所以每個測試用自己的 PostgreSQL 容器。
 * 腳本在容器內以 psql（本機 socket）執行；檢查一律用另一個超級使用者 {@code ops_admin}（核心帳號被停用也查得到）。
 * 繼承的測試驗「一般送件帳號行為不變」，在兩種核心帳號下各跑一次。
 */
abstract class SenderGuardBase {

    protected static final String OPS = "ops_admin";
    protected static final String OPS_PASSWORD = "ops-pw-" + UUID.randomUUID();
    protected static final String CORE_PASSWORD = "core-pw-" + UUID.randomUUID();
    private static final String SENDER_PASSWORD = "sender-pw-" + UUID.randomUUID();
    private static final List<String> SCRIPTS = List.of("sender-create.sql", "sender-revoke.sql", "sender-rotate.sql");

    protected PostgreSQLContainer pg;
    /** 以 {@code ops_admin} 連核心資料庫。 */
    protected JdbcTemplate jdbc;

    /** 執行 Flyway 的核心帳號。 */
    protected String core;

    protected String coreLoginPassword;
    protected String database;

    /** 建好核心帳號與資料庫，設定 {@code core}、{@code coreLoginPassword}、{@code database}。 */
    protected abstract void prepareCore(JdbcTemplate admin);

    /** 一般送件帳號維運時的執行者。 */
    protected abstract String maintainer();

    @BeforeEach
    void startCluster() {
        pg = new PostgreSQLContainer("postgres:18-alpine");
        pg.start();
        JdbcTemplate bootstrap =
                new JdbcTemplate(new DriverManagerDataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword()));
        bootstrap.execute("CREATE ROLE " + OPS + " SUPERUSER LOGIN PASSWORD '" + OPS_PASSWORD + "'");
        prepareCore(bootstrap);
        Flyway.configure()
                .dataSource(url(), core, coreLoginPassword)
                .locations("classpath:db/migration")
                .load()
                .migrate();
        jdbc = new JdbcTemplate(new DriverManagerDataSource(url(), OPS, OPS_PASSWORD));
        for (String script : SCRIPTS) {
            pg.copyFileToContainer(MountableFile.forHostPath(repoFile("tools/landing/" + script)), "/tmp/" + script);
        }
    }

    @AfterEach
    void stopCluster() {
        if (pg != null) pg.stop();
    }

    protected String url() {
        return "jdbc:postgresql://" + pg.getHost() + ":" + pg.getMappedPort(5432) + "/" + database;
    }

    protected static Path repoFile(String relative) {
        Path dir = Path.of("").toAbsolutePath();
        while (dir != null && !Files.exists(dir.resolve(relative))) dir = dir.getParent();
        assertThat(dir).as(relative).isNotNull();
        return dir.resolve(relative);
    }

    protected record Out(int exit, String text) {}

    protected Out psql(String script, String executor, String sender) throws IOException, InterruptedException {
        var r = pg.execInContainer(
                "psql", "-X", "-v", "ON_ERROR_STOP=1", "-v", "sender=" + sender,
                "-U", executor, "-d", database, "-f", "/tmp/" + script);
        return new Out(r.getExitCode(), r.getStdout() + r.getStderr());
    }

    protected Connection connect(String user, String password) throws SQLException {
        return DriverManager.getConnection(url(), user, password);
    }

    protected static int backendPid(Connection c) throws SQLException {
        try (Statement st = c.createStatement();
                ResultSet rs = st.executeQuery("select pg_backend_pid()")) {
            rs.next();
            return rs.getInt(1);
        }
    }

    protected Map<String, Object> roleState(String name) {
        return jdbc.queryForMap(
                "select rolcanlogin, rolpassword, rolconnlimit, coalesce(rolconfig::text, '') as cfg"
                        + " from pg_authid where rolname = ?",
                name);
    }

    /** 腳本要拒絕該帳號：以錯誤結束，密碼、LOGIN、現有連線都不變。 */
    protected void assertRefusedAndUntouched(String script, String executor, String target, String password)
            throws Exception {
        Map<String, Object> before = roleState(target);
        assertThat(before.get("rolcanlogin")).isEqualTo(true);
        assertThat(before.get("rolpassword")).isNotNull();
        try (Connection open = connect(target, password)) {
            int pid = backendPid(open);

            Out out = psql(script, executor, target);

            assertThat(out.exit()).as(out.text()).isNotZero();
            assertThat(out.text()).contains("ERROR:");
            Map<String, Object> after = roleState(target);
            assertThat(after.get("rolpassword")).as("password of %s", target).isEqualTo(before.get("rolpassword"));
            assertThat(after.get("rolcanlogin")).as("LOGIN of %s", target).isEqualTo(true);
            // pg_terminate_backend 只送訊號：等一下再確認連線仍在
            Thread.sleep(500);
            assertThat(backendPid(open)).as("existing connection of %s", target).isEqualTo(pid);
        }
        connect(target, password).close();
    }

    // ---------- 一般送件帳號行為不變 ----------

    private String createSender() throws Exception {
        String sender = "etl_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        Out out = psql("sender-create.sql", maintainer(), sender);
        assertThat(out.exit()).as(out.text()).isZero();
        jdbc.execute("ALTER ROLE " + sender + " PASSWORD '" + SENDER_PASSWORD + "'");
        return sender;
    }

    @Test
    void sender_rotate_replacesPassword_andKeepsExistingConnection() throws Exception {
        String sender = createSender();
        try (Connection open = connect(sender, SENDER_PASSWORD)) {
            int pid = backendPid(open);

            Out out = psql("sender-rotate.sql", maintainer(), sender);

            assertThat(out.exit()).as(out.text()).isZero();
            Matcher m = Pattern.compile("password=(\\S+)").matcher(out.text());
            assertThat(m.find()).as(out.text()).isTrue();
            assertThatThrownBy(() -> connect(sender, SENDER_PASSWORD).close()).isInstanceOf(SQLException.class);
            connect(sender, m.group(1)).close();
            assertThat(backendPid(open)).isEqualTo(pid);
            assertThat(roleState(sender).get("rolcanlogin")).isEqualTo(true);
        }
    }

    @Test
    void sender_revoke_disablesLogin_andTerminatesOnlyThatSender() throws Exception {
        String sender = createSender();
        String other = createSender();
        Connection revoked = connect(sender, SENDER_PASSWORD);
        try (Connection kept = connect(other, SENDER_PASSWORD)) {
            int keptPid = backendPid(kept);

            Out out = psql("sender-revoke.sql", maintainer(), sender);

            assertThat(out.exit()).as(out.text()).isZero();
            assertThat(roleState(sender).get("rolcanlogin")).isEqualTo(false);
            Thread.sleep(500);
            assertThatThrownBy(() -> backendPid(revoked)).isInstanceOf(SQLException.class);
            assertThatThrownBy(() -> connect(sender, SENDER_PASSWORD).close()).isInstanceOf(SQLException.class);
            assertThat(backendPid(kept)).isEqualTo(keptPid);
            assertThat(roleState(other).get("rolcanlogin")).isEqualTo(true);
        } finally {
            try {
                revoked.close();
            } catch (SQLException ignored) {
                // 已被中斷
            }
        }
        // 已撤銷的帳號換密碼不會被重新啟用
        Out rotate = psql("sender-rotate.sql", maintainer(), sender);
        assertThat(rotate.exit()).as(rotate.text()).isZero();
        assertThat(roleState(sender).get("rolcanlogin")).isEqualTo(false);
    }

    @Test
    void nonSenderAccount_isStillRefused() throws Exception {
        String password = "plain-pw-" + UUID.randomUUID();
        jdbc.execute("CREATE ROLE plain_user LOGIN PASSWORD '" + password + "'");
        assertRefusedAndUntouched("sender-rotate.sql", maintainer(), "plain_user", password);
        assertRefusedAndUntouched("sender-revoke.sql", maintainer(), "plain_user", password);
    }
}
