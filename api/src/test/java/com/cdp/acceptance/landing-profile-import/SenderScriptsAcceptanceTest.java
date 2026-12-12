package com.cdp.acceptance.landingprofileimport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.testcontainers.DockerClientFactory;

import com.github.dockerjava.api.DockerClient;
import com.github.dockerjava.api.async.ResultCallback;
import com.github.dockerjava.api.model.Frame;

/**
 * 契約 §5、設計做法 #10：{@code tools/landing/sender-create.sql}、{@code sender-revoke.sql}、{@code sender-rotate.sql}
 * 以 psql {@code -v sender=<帳號>} 執行（在資料庫容器內以擁有者連線）。密碼由腳本隨機產生、只在 NOTICE 顯示一次，
 * 本測試不解析其格式：建立後由測試以擁有者重設已知密碼再登入，驗證其餘效果。
 */
class SenderScriptsAcceptanceTest extends LandingBase {

    private static Path script(String name) {
        Path dir = Path.of("").toAbsolutePath();
        while (dir != null && !Files.isDirectory(dir.resolve("tools/landing"))) dir = dir.getParent();
        assertThat(dir).as("tools/landing directory").isNotNull();
        return dir.resolve("tools/landing").resolve(name);
    }

    private record Out(long exit, String text) {}

    /** 找出提供目前資料庫的容器，在裡面用 psql（擁有者）執行腳本內容。 */
    private Out psql(String scriptName, String sender) throws Exception {
        String sql = Files.readString(script(scriptName), StandardCharsets.UTF_8);
        String url = jdbcUrl(); // jdbc:postgresql://host:port/db
        String rest = url.substring("jdbc:postgresql://".length());
        int mappedPort = Integer.parseInt(rest.substring(rest.indexOf(':') + 1, rest.indexOf('/')));
        String db = rest.substring(rest.indexOf('/') + 1);
        String owner = jdbc.queryForObject("select current_user", String.class);

        DockerClient docker = DockerClientFactory.lazyClient();
        String containerId =
                docker.listContainersCmd().exec().stream()
                        .filter(c -> java.util.Arrays.stream(c.getPorts()).anyMatch(p -> p.getPublicPort() != null && p.getPublicPort() == mappedPort))
                        .findFirst()
                        .orElseThrow(() -> new AssertionError("postgres container for port " + mappedPort))
                        .getId();
        String execId =
                docker.execCreateCmd(containerId)
                        .withAttachStdout(true)
                        .withAttachStderr(true)
                        .withEnv(List.of("SQL=" + sql))
                        .withCmd(
                                "sh",
                                "-c",
                                "printf '%s' \"$SQL\" | psql -X -v ON_ERROR_STOP=1 -v sender=" + sender + " -U " + owner + " -d " + db + " -f - 2>&1")
                        .exec()
                        .getId();
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        docker.execStartCmd(execId)
                .exec(
                        new ResultCallback.Adapter<Frame>() {
                            @Override
                            public void onNext(Frame f) {
                                buf.writeBytes(f.getPayload());
                            }
                        })
                .awaitCompletion();
        Long exit = docker.inspectExecCmd(execId).exec().getExitCodeLong();
        return new Out(exit == null ? -1 : exit, buf.toString(StandardCharsets.UTF_8));
    }

    private Connection tryConnect(String user, String password) throws SQLException {
        return DriverManager.getConnection(jdbcUrl(), user, password);
    }

    private Map<String, Object> role(String name) {
        return jdbc.queryForMap(
                "select rolcanlogin, rolconnlimit, coalesce(rolconfig::text, '') as cfg from pg_roles where rolname = ?", name);
    }

    @Test
    void create_makesLoginRoleWithLimits_andShowsPasswordOnce() throws Exception {
        String sender = "etl_" + uniq();
        Out out = psql("sender-create.sql", sender);
        assertThat(out.exit()).as(out.text()).isZero();

        Map<String, Object> r = role(sender);
        assertThat(r.get("rolcanlogin")).isEqualTo(true);
        assertThat(r.get("rolconnlimit")).isEqualTo(5);
        assertThat((String) r.get("cfg")).contains("statement_timeout=5min");
        assertThat(jdbc.queryForObject(
                        "select pg_has_role(?, 'cdp_landing_sender', 'MEMBER')", Boolean.class, sender))
                .isTrue();
        // 密碼只顯示一次：輸出裡有 NOTICE，且不是空的
        assertThat(out.text()).containsIgnoringCase("notice");

        // 建立出來的帳號權限等同送件帳號：以擁有者重設已知密碼後登入驗證
        jdbc.execute("ALTER ROLE " + sender + " PASSWORD '" + SENDER_PASSWORD + "'");
        try (Connection c = connect(sender)) {
            assertSqlDenied(c, "select 1 from public.profile");
            assertSqlDenied(c, "select 1 from landing.profile_upsert");
        }
        long seq = sendProfile(sender, "b1", List.of(ident("EMAIL", "script-" + uniq() + "@example.com")), null);
        assertThat(awaitResult(sender, seq).get("status")).isEqualTo("APPLIED");
    }

    @Test
    void revoke_blocksNewLogins_terminatesExistingConnections_andKeepsSubmittedRows() throws Exception {
        String sender = "etl_" + uniq();
        assertThat(psql("sender-create.sql", sender).exit()).isZero();
        jdbc.execute("ALTER ROLE " + sender + " PASSWORD '" + SENDER_PASSWORD + "'");

        Connection open = connect(sender);
        try {
            // 已寫入、尚未吸收的列：撤銷後照常吸收
            long seq = sendProfile(sender, "b1", List.of(ident("EMAIL", "rev-" + uniq() + "@example.com")), null);

            Out out = psql("sender-revoke.sql", sender);
            assertThat(out.exit()).as(out.text()).isZero();

            assertThat(role(sender).get("rolcanlogin")).isEqualTo(false);
            assertThatThrownBy(() -> tryConnect(sender, SENDER_PASSWORD).close()).isInstanceOf(SQLException.class);
            // 既有連線被中斷
            assertThatThrownBy(
                            () -> {
                                try (var st = open.createStatement()) {
                                    st.execute("select 1");
                                }
                            })
                    .isInstanceOf(SQLException.class);

            Map<String, Object> row =
                    await(
                            "row absorbed after revoke",
                            () -> {
                                Map<String, Object> m =
                                        jdbc.queryForMap("select status, source_id from landing.profile_upsert where seq = ?", seq);
                                return "PENDING".equals(m.get("status")) ? null : m;
                            });
            assertThat(row.get("status")).isEqualTo("APPLIED");
            assertThat(row.get("source_id")).isEqualTo(sender);
        } finally {
            try {
                open.close();
            } catch (SQLException ignored) {
            }
        }
    }

    @Test
    void rotate_invalidatesOldPasswordImmediately() throws Exception {
        String sender = "etl_" + uniq();
        assertThat(psql("sender-create.sql", sender).exit()).isZero();
        jdbc.execute("ALTER ROLE " + sender + " PASSWORD '" + SENDER_PASSWORD + "'");
        tryConnect(sender, SENDER_PASSWORD).close();

        Out out = psql("sender-rotate.sql", sender);
        assertThat(out.exit()).as(out.text()).isZero();
        assertThat(out.text()).containsIgnoringCase("notice");

        assertThatThrownBy(() -> tryConnect(sender, SENDER_PASSWORD).close()).isInstanceOf(SQLException.class);
        assertThat(role(sender).get("rolcanlogin")).isEqualTo(true);
    }
}
