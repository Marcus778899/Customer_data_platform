package com.cdp.acceptance.suppressioncoreapi;

import static com.cdp.acceptance.security.AuthHttp.ADMIN_KEY;
import static com.cdp.acceptance.security.AuthHttp.INGEST_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Future;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Timeout;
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

import com.cdp.acceptance.engine.EngineTestSupport;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;
import com.cdp.acceptance.support.SharedContainers;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * suppression-core-api 驗收共用：真實 HTTP＋Testcontainers。只打對外行為（suppression.md、fields.md §4）。
 *
 * <p>同一個 context 的測試共用一個資料庫，所以識別碼與欄位代碼一律隨機、全域計數只比差值，退訂欄位在每個測試後移除
 * （全部最多 10 條）。電話例子以國碼 886 為前提。
 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "cdp.engine.poll-interval=PT1H",
            "cdp.relay.poll-interval=PT1H",
            "spring.rabbitmq.listener.simple.auto-startup=false",
            "cdp.phone.default-country-code=886",
            "cdp.trace.plain-keys=name",
            "cdp.landing.poll-interval=PT0.2S",
            "cdp.landing.retry-interval=PT0S"
        })
// 任何卡住都要變成失敗，不可讓 CI 一直等
@Timeout(value = 90, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
@ActiveProfiles("test")
@Import(SuppressionBase.Containers.class)
abstract class SuppressionBase {

    @TestConfiguration(proxyBeanMethods = false)
    static class Containers {
        @Bean
        DynamicPropertyRegistrar sharedContainers(Environment env) {
            return SharedContainers.registrar(false);
        }
    }

    protected static final JsonMapper JSON = new JsonMapper();

    @LocalServerPort protected int port;
    @Autowired protected JdbcTemplate jdbc;
    @Autowired protected Environment env;

    @AfterEach
    void removeActiveRules() throws Exception {
        Resp r = key("GET", "/api/v1/suppression-rules", null);
        if (r.status() != 200) return;
        for (JsonNode rule : r.json().path("items")) {
            key("POST", "/api/v1/suppression-rules/" + rule.path("rule_id").asString() + "/remove", null);
        }
    }

    // ---------- 共用 ----------

    protected static String uniq() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    protected static String email() {
        return "s" + uniq() + "@example.com";
    }

    /** 台灣手機號碼，回傳 9 開頭的 9 碼（前面自行加 0 或 +886）。 */
    protected static String mobile() {
        return "9" + String.format("%08d", ThreadLocalRandom.current().nextInt(100_000_000));
    }

    protected static Map<String, Object> obj(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    protected static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }

    protected static <T> List<T> list(T[] items) {
        return Arrays.asList(items);
    }

    // ---------- HTTP ----------

    protected Resp key(String method, String path, Object body) throws Exception {
        return AuthHttp.bearer(
                port, method, path, ADMIN_KEY, body == null ? null : JSON.writeValueAsString(body));
    }

    protected Resp as(String cookie, String method, String path, Object body) throws Exception {
        return AuthHttp.session(
                port, method, path, cookie, body == null ? null : JSON.writeValueAsString(body));
    }

    private final Map<String, String> userIds = new HashMap<>();

    /** 建一個指定角色的新使用者並登入；回傳 cookie。 */
    protected String login(String role) throws Exception {
        String email = AuthHttp.uniqueEmail();
        String id = AuthHttp.createUserId(port, email, role);
        String cookie = AuthHttp.login(port, email, AuthHttp.PASSWORD);
        userIds.put(cookie, id);
        return cookie;
    }

    /** 不呼叫 /auth/me：它會換發 CSRF 權杖，讓手上的 cookie 失效。 */
    protected String userId(String cookie) {
        return userIds.get(cookie);
    }

    protected static JsonNode ok(Resp r, int status) {
        assertThat(r.status()).as(r.body()).isEqualTo(status);
        return r.json();
    }

    protected static void assertProblem(Resp r, int status, String code) {
        assertThat(r.status()).as(r.body()).isEqualTo(status);
        assertThat(r.headers().firstValue("Content-Type").orElse("")).startsWith("application/problem+json");
        assertThat(r.code()).as(r.body()).isEqualTo(code);
    }

    // ---------- 客戶 ----------

    protected static Map<String, Object> ident(String type, String value) {
        return obj("type", type, "value", value);
    }

    protected Resp putRaw(String profileId, Object body) throws Exception {
        return AuthHttp.bearer(
                port, "PUT", "/api/v1/profiles/" + profileId, INGEST_KEY, JSON.writeValueAsString(body));
    }

    protected void put(String profileId, Object body) throws Exception {
        ok(putRaw(profileId, body), 200);
    }

    @SafeVarargs
    protected final String customer(Map<String, Object>... identifiers) throws Exception {
        String id = EngineTestSupport.ulid();
        put(id, obj("identifiers", list(identifiers)));
        return id;
    }

    protected String withAttribute(String key, Object value) throws Exception {
        String id = EngineTestSupport.ulid();
        set(id, key, value);
        return id;
    }

    /** value 為 null = 刪除這個屬性。 */
    protected void set(String profileId, String key, Object value) throws Exception {
        put(profileId, obj("attributes", obj(key, value)));
    }

    // ---------- 封鎖 ----------

    protected JsonNode of(String profileId) throws Exception {
        return ok(key("GET", "/api/v1/profiles/" + profileId + "/suppression", null), 200);
    }

    protected void assertSuppressed(String profileId, int activeCount) throws Exception {
        JsonNode s = of(profileId);
        assertThat(s.path("active_count").asInt()).as(s.toString()).isEqualTo(activeCount);
        assertThat(s.path("suppressed").asBoolean()).as(s.toString()).isEqualTo(activeCount > 0);
    }

    protected JsonNode mark(String profileId, String note) throws Exception {
        return ok(key("POST", "/api/v1/suppressions", obj("profile_id", profileId, "note", note)), 201);
    }

    protected JsonNode upload(String type, String... values) throws Exception {
        return ok(key("POST", "/api/v1/suppression-imports", obj("type", type, "values", list(values))), 201);
    }

    protected static String importId(JsonNode uploaded) {
        return uploaded.path("import").path("import_id").asString();
    }

    protected JsonNode suppressions(String query) throws Exception {
        return ok(key("GET", "/api/v1/suppressions" + (query.isEmpty() ? "" : "?" + query), null), 200);
    }

    protected JsonNode suppression(String id) throws Exception {
        return ok(key("GET", "/api/v1/suppressions/" + id, null), 200);
    }

    protected static List<String> ids(JsonNode items) {
        List<String> out = new ArrayList<>();
        for (JsonNode n : items) out.add(n.path("suppression_id").asString());
        return out;
    }

    protected static Map<String, Object> liftBody(JsonNode seen, String reason) {
        return obj(
                "active_count", seen.path("active_count").asInt(),
                "as_of", seen.path("as_of").asString(),
                "reason", reason);
    }

    protected Resp liftRaw(String suppressionId, Object body) throws Exception {
        return key("POST", "/api/v1/suppressions/" + suppressionId + "/lift", body);
    }

    /** 依客戶頁看到的內容解除他全部的封鎖，回傳解除筆數。 */
    protected int liftAll(String profileId) throws Exception {
        JsonNode seen = of(profileId);
        String first = seen.path("active").get(0).path("suppression_id").asString();
        return ok(liftRaw(first, liftBody(seen, "客戶要求恢復")), 200).path("lifted_count").asInt();
    }

    // ---------- 欄位與退訂欄位 ----------

    /** 新增一個 ACTIVE 的客戶屬性，回傳欄位定義（key 不重複）。 */
    protected JsonNode field(String dataType) throws Exception {
        String k = "optout_" + uniq();
        Map<String, Object> body = obj(
                "scope", "PROFILE", "key", k, "display_name", k, "data_type", dataType, "sensitivity", "PUBLIC");
        if ("ENUM".equals(dataType)) body.put("allowed_values", List.of("IN", "OUT"));
        return ok(key("POST", "/api/v1/fields", body), 201);
    }

    protected static String fid(JsonNode field) {
        return field.path("field_id").asString();
    }

    protected static String fkey(JsonNode field) {
        return field.path("key").asString();
    }

    protected static Map<String, Object> ruleBody(JsonNode field, String... values) {
        return obj("field_id", fid(field), "values", values == null ? null : list(values));
    }

    protected Resp createRuleRaw(Object body) throws Exception {
        return key("POST", "/api/v1/suppression-rules", body);
    }

    /** values 傳 (String[]) null = 有值就算。 */
    protected String rule(JsonNode field, String... values) throws Exception {
        return ok(createRuleRaw(ruleBody(field, values)), 201).path("rule_id").asString();
    }

    protected Resp removeRaw(String ruleId) throws Exception {
        return key("POST", "/api/v1/suppression-rules/" + ruleId + "/remove", null);
    }

    protected JsonNode ruleView(String ruleId) throws Exception {
        for (String status : List.of("ACTIVE", "REMOVED")) {
            for (JsonNode r : ok(key("GET", "/api/v1/suppression-rules?status=" + status, null), 200)
                    .path("items")) {
                if (ruleId.equals(r.path("rule_id").asString())) return r;
            }
        }
        throw new AssertionError("找不到退訂欄位 " + ruleId);
    }

    // ---------- 收件區 ----------

    protected String createSender() {
        String name = "etl_" + uniq();
        jdbc.execute("CREATE ROLE " + name + " LOGIN PASSWORD 'pw-" + name + "' IN ROLE cdp_landing_sender");
        return name;
    }

    /** 以送件帳號寫一列客戶資料，等到處理完成（APPLIED）。 */
    protected void land(String sender, List<?> identifiers, Map<String, Object> attributes) throws Exception {
        String batch = "b" + uniq();
        try (Connection c = DriverManager.getConnection(
                        env.getProperty("spring.datasource.url"), sender, "pw-" + sender);
                PreparedStatement ps = c.prepareStatement(
                        "INSERT INTO landing.profile_upsert (batch_id, identifiers, attributes)"
                                + " VALUES (?, ?::jsonb, ?::jsonb)")) {
            ps.setString(1, batch);
            ps.setString(2, JSON.writeValueAsString(identifiers));
            ps.setString(3, attributes == null ? null : JSON.writeValueAsString(attributes));
            ps.executeUpdate();
        }
        long deadline = System.currentTimeMillis() + 20_000;
        String status = "PENDING";
        while ("PENDING".equals(status) && System.currentTimeMillis() < deadline) {
            Thread.sleep(100);
            status = jdbc.queryForObject(
                    "select status from landing.profile_upsert where batch_id = ?", String.class, batch);
        }
        assertThat(status).isEqualTo("APPLIED");
    }

    // ---------- 並行 ----------

    /** 另開一條連線持鎖的交易；close() 時未提交就回滾。 */
    protected final class Held implements AutoCloseable {
        private final Connection c;

        Held(String lockSql, Object... args) throws SQLException {
            c = jdbc.getDataSource().getConnection();
            c.setAutoCommit(false);
            try (Statement st = c.createStatement()) {
                st.execute("set local lock_timeout = '10s'");
                st.execute("set local idle_in_transaction_session_timeout = '40s'");
            }
            execute(lockSql, args);
        }

        void execute(String sql, Object... args) throws SQLException {
            try (PreparedStatement ps = c.prepareStatement(sql)) {
                for (int i = 0; i < args.length; i++) ps.setObject(i + 1, args[i]);
                ps.execute();
            }
        }

        void commit() throws SQLException {
            c.commit();
        }

        @Override
        public void close() throws SQLException {
            try {
                c.rollback();
                c.setAutoCommit(true);
            } finally {
                c.close();
            }
        }
    }

    /** 等到資料庫裡有 waiters 個在等鎖的連線，或 request 已經回應；最多 10 秒。 */
    protected void awaitBlocked(int waiters, Future<?> request) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 10_000;
        while (System.currentTimeMillis() < deadline && !request.isDone()) {
            Integer n = jdbc.queryForObject(
                    "select count(*) from pg_stat_activity where datname = current_database()"
                            + " and wait_event_type = 'Lock'",
                    Integer.class);
            if (n != null && n >= waiters) return;
            Thread.sleep(50);
        }
    }
}
