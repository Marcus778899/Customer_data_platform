package com.cdp.acceptance.outboundreaderfix;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;

/**
 * 驗收 3、4：核心帳號（只有 {@code CREATEROLE} 的資料庫擁有者）跑建立與換密碼腳本；執行者或資料庫的
 * {@code client_min_messages} 是 {@code warning} 時仍顯示一次密碼，密碼不出現在輸出的別處與伺服器 log。
 * 資料庫層級的設定與 log 要自己的叢集。
 */
@Timeout(value = 5, unit = TimeUnit.MINUTES, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class ScriptNoticeLevelAcceptanceTest {

    private static final String CORE = "core_owner";
    private static final String DB = "coredb";
    private static final String CORE_PASSWORD = "core-pw-" + UUID.randomUUID();
    private static final String CREATE = "reader-create.sql";
    private static final String ROTATE = "reader-rotate.sql";

    private static PostgreSQLContainer pg;
    private static JdbcTemplate superuser;

    @BeforeAll
    static void startCluster() {
        pg = new PostgreSQLContainer("postgres:18-alpine");
        pg.start();
        JdbcTemplate bootstrap =
                new JdbcTemplate(new DriverManagerDataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword()));
        bootstrap.execute("create role " + CORE + " login createrole password '" + CORE_PASSWORD + "'");
        bootstrap.execute("create database " + DB + " owner " + CORE);
        Flyway.configure()
                .dataSource(url(), CORE, CORE_PASSWORD)
                .locations("classpath:db/migration")
                .load()
                .migrate();
        superuser = new JdbcTemplate(new DriverManagerDataSource(url(), pg.getUsername(), pg.getPassword()));
        for (String script : List.of(CREATE, ROTATE)) {
            pg.copyFileToContainer(MountableFile.forHostPath(repoFile("tools/outbound/" + script)), "/tmp/" + script);
        }
    }

    @AfterAll
    static void stopCluster() {
        if (pg != null) pg.stop();
    }

    @AfterEach
    void resetMessageLevel() {
        superuser.execute("alter role " + CORE + " reset client_min_messages");
        superuser.execute("alter database " + DB + " reset client_min_messages");
    }

    @Test
    void executorSetToWarning_stillShowsThePasswordOnce() throws Exception {
        superuser.execute("alter role " + CORE + " set client_min_messages = warning");
        assertCreateAndRotateShowThePassword();
    }

    @Test
    void databaseDefaultWarning_stillShowsThePasswordOnce() throws Exception {
        superuser.execute("alter database " + DB + " set client_min_messages = warning");
        assertCreateAndRotateShowThePassword();
    }

    private void assertCreateAndRotateShowThePassword() throws Exception {
        assertThat(superuser.queryForObject("select rolsuper from pg_roles where rolname = ?", Boolean.class, CORE))
                .isFalse();
        var level = pg.execInContainer("psql", "-X", "-tA", "-U", CORE, "-d", DB, "-c", "show client_min_messages");
        assertThat(level.getStdout().trim()).as("情境：psql 連進來就是 warning").isEqualTo("warning");
        String reader = "rd_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);

        String first = shownPassword(CREATE, reader);
        try (Connection c = DriverManager.getConnection(url(), reader, first)) {
            assertThat(c.isValid(5)).isTrue();
        }
        String second = shownPassword(ROTATE, reader);
        assertThat(second).isNotEqualTo(first);
        try (Connection c = DriverManager.getConnection(url(), reader, second)) {
            assertThat(c.isValid(5)).isTrue();
        }
        assertThatThrownBy(() -> DriverManager.getConnection(url(), reader, first).close())
                .isInstanceOf(SQLException.class);

        // 伺服器 log 要攔得到（先寫一個記號），而且沒有密碼
        String marker = "qa-marker-" + UUID.randomUUID();
        superuser.execute("do $$ begin raise warning '" + marker + "'; end $$");
        long deadline = System.currentTimeMillis() + 10_000;
        while (!pg.getLogs().contains(marker)) {
            assertThat(System.currentTimeMillis()).as("log 裡看不到記號").isLessThan(deadline);
            Thread.sleep(100);
        }
        assertThat(pg.getLogs()).doesNotContain(first, second);
    }

    /** 跑腳本成功，整個輸出裡密碼恰好出現一次、只有一行提到密碼值。 */
    private String shownPassword(String script, String reader) throws IOException, InterruptedException {
        var r = pg.execInContainer(
                "psql", "-X", "-v", "ON_ERROR_STOP=1", "-v", "reader=" + reader,
                "-U", CORE, "-d", DB, "-f", "/tmp/" + script);
        String out = r.getStdout() + r.getStderr();
        assertThat(r.getExitCode()).as(out).isZero();
        Matcher m = Pattern.compile("password=(\\S+)").matcher(out);
        assertThat(m.find()).as(script + " 沒有顯示密碼：" + out).isTrue();
        String password = m.group(1);
        assertThat(out.split(Pattern.quote(password), -1)).as("密碼只出現一次：" + script).hasSize(2);
        return password;
    }

    private static String url() {
        return "jdbc:postgresql://" + pg.getHost() + ":" + pg.getMappedPort(5432) + "/" + DB;
    }

    private static Path repoFile(String relative) {
        Path dir = Path.of("").toAbsolutePath();
        while (dir != null && !Files.exists(dir.resolve(relative))) dir = dir.getParent();
        assertThat(dir).as(relative).isNotNull();
        return dir.resolve(relative);
    }
}
