package com.cdp.acceptance.landingprofileimport;

import static com.cdp.acceptance.security.AuthHttp.ADMIN_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistrar;

import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;
import com.cdp.acceptance.support.SharedContainers;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * landing-profile-import 驗收共用：真實 HTTP＋Testcontainers＋真實時鐘（收件區時間以 DB now() 為準）。
 * 設定名稱由 .env 變數名推得（{@code CDP_LANDING_POLL_INTERVAL} = {@code cdp.landing.poll-interval} 等）。
 * 送件方一律用真的 DB 登入帳號（JDBC）連線，不借用應用程式的資料來源。
 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "cdp.engine.poll-interval=PT1H",
            "cdp.relay.poll-interval=PT1H",
            "spring.rabbitmq.listener.simple.auto-startup=false",
            "cdp.trace.plain-keys=email,member_id,name,tier,city,note",
            "cdp.landing.poll-interval=PT0.2S",
            "cdp.landing.batch-size=50",
            "cdp.landing.retry-interval=PT0S",
            "cdp.landing.max-attempts=3"
        })
@ActiveProfiles("test")
@Import(LandingBase.Containers.class)
abstract class LandingBase {

    @TestConfiguration(proxyBeanMethods = false)
    static class Containers {
        @Bean
        DynamicPropertyRegistrar sharedContainers(Environment env) {
            return SharedContainers.registrar(false);
        }
    }

    protected static final JsonMapper JSON = new JsonMapper();
    protected static final String SENDER_PASSWORD = "sender-pw-" + UUID.randomUUID();

    @LocalServerPort protected int port;
    @Autowired protected JdbcTemplate jdbc;
    @Autowired protected Environment env;

    // ---------- 送件帳號 ----------

    protected static String uniq() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    /** 以資料庫擁有者建立一個送件帳號（群組角色成員），回傳帳號名稱。 */
    protected String createSender() {
        String name = "etl_" + uniq();
        jdbc.execute(
                "CREATE ROLE " + name + " LOGIN PASSWORD '" + SENDER_PASSWORD + "' IN ROLE cdp_landing_sender");
        return name;
    }

    protected String jdbcUrl() {
        return env.getProperty("spring.datasource.url");
    }

    protected Connection connect(String sender) throws SQLException {
        Connection c = DriverManager.getConnection(jdbcUrl(), sender, SENDER_PASSWORD);
        c.setAutoCommit(true);
        return c;
    }

    protected static String json(Object o) {
        return JSON.writeValueAsString(o);
    }

    protected static Map<String, Object> ident(String type, String value) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", type);
        m.put("value", value);
        return m;
    }

    /** 以送件帳號寫一列客戶列，回傳 seq。attributes 可為 null。 */
    protected long sendProfile(String sender, String batch, List<?> identifiers, Map<String, Object> attributes)
            throws SQLException {
        try (Connection c = connect(sender);
                PreparedStatement ps =
                        c.prepareStatement(
                                "INSERT INTO landing.profile_upsert (batch_id, identifiers, attributes)"
                                        + " VALUES (?, ?::jsonb, ?::jsonb)")) {
            ps.setString(1, batch);
            ps.setString(2, json(identifiers));
            ps.setString(3, attributes == null ? null : json(attributes));
            ps.executeUpdate();
        }
        return jdbc.queryForObject(
                "select max(seq) from landing.profile_upsert where source_id = ? and batch_id = ?",
                Long.class,
                sender,
                batch);
    }

    /** 等到該列離開 PENDING，回傳結果列（以送件帳號從結果 view 讀，欄位名同契約 §2）。 */
    protected Map<String, Object> awaitResult(String sender, long seq) throws Exception {
        return await(
                "profile_upsert_result seq=" + seq,
                () -> {
                    Map<String, Object> r = result(sender, seq);
                    return r != null && !"PENDING".equals(r.get("status")) ? r : null;
                });
    }

    protected Map<String, Object> result(String sender, long seq) {
        try (Connection c = connect(sender);
                PreparedStatement ps =
                        c.prepareStatement(
                                "select seq, batch_id, status, reason, errors::text as errors, profile_id, attempts,"
                                        + " processed_at from landing.profile_upsert_result where seq = ?")) {
            ps.setLong(1, seq);
            try (ResultSet rs = ps.executeQuery()) {
                if (!rs.next()) return null;
                Map<String, Object> m = new LinkedHashMap<>();
                for (String col : List.of("seq", "batch_id", "status", "reason", "errors", "profile_id", "attempts", "processed_at")) {
                    m.put(col, rs.getObject(col));
                }
                return m;
            }
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    protected static <T> T await(String what, Supplier<T> probe) throws Exception {
        long deadline = System.currentTimeMillis() + 20_000;
        while (System.currentTimeMillis() < deadline) {
            T v = probe.get();
            if (v != null) return v;
            Thread.sleep(100);
        }
        throw new AssertionError("timeout waiting for " + what);
    }

    protected static void assertSqlDenied(Connection c, String sql) {
        try (Statement st = c.createStatement()) {
            st.execute(sql);
            throw new AssertionError("expected permission denied: " + sql);
        } catch (SQLException e) {
            assertThat(e.getMessage()).as(sql).containsIgnoringCase("permission denied");
        }
    }

    // ---------- 核心 API ----------

    protected JsonNode getOk(String path) throws Exception {
        Resp r = AuthHttp.bearer(port, "GET", path, ADMIN_KEY, null);
        assertThat(r.status()).as("GET %s -> %s", path, r.body()).isEqualTo(200);
        return r.json();
    }

    protected List<String> searchProfileIds(String q) throws Exception {
        JsonNode items =
                getOk("/api/v1/profiles/search?q=" + java.net.URLEncoder.encode(q, java.nio.charset.StandardCharsets.UTF_8))
                        .path("items");
        List<String> ids = new ArrayList<>();
        for (JsonNode n : items) ids.add(n.path("profile_id").asString());
        return ids;
    }

    protected JsonNode profile(String profileId) throws Exception {
        return getOk("/api/v1/profiles/" + profileId);
    }

    protected String createCoreProfile(Map<String, Object> attributes, List<?> identifiers) throws Exception {
        String id = com.cdp.acceptance.engine.EngineTestSupport.ulid();
        Map<String, Object> body = new LinkedHashMap<>();
        if (attributes != null) body.put("attributes", attributes);
        body.put("identifiers", identifiers);
        Resp r = AuthHttp.bearer(port, "PUT", "/api/v1/profiles/" + id, AuthHttp.INGEST_KEY, json(body));
        assertThat(r.status()).as(r.body()).isEqualTo(200);
        return id;
    }
}
