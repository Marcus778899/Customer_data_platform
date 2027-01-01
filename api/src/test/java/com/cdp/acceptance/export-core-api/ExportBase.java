package com.cdp.acceptance.exportcoreapi;

import static com.cdp.acceptance.security.AuthHttp.ADMIN_KEY;
import static com.cdp.acceptance.security.AuthHttp.INGEST_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.ApplicationContext;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistrar;
import org.springframework.test.context.TestPropertySource;

import com.cdp.CdpApplication;
import com.cdp.acceptance.engine.EngineTestSupport;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;
import com.cdp.acceptance.support.SharedContainers;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * export-core-api 驗收共用：真實 HTTP＋Testcontainers＋可調時鐘（export.md §1～§5）。
 *
 * <p>背景輪詢設成一小時，製作與清理由測試呼叫 {@code com.cdp.export.ExportLoop#runOnce()}（docs/design/export.md
 * 「設定」），以反射呼叫讓本目錄在實作前就能編譯。每個測試清空客戶、受眾、封鎖與匯出（字典保留）。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestPropertySource(properties = {
    "cdp.engine.poll-interval=PT1H",
    "cdp.relay.poll-interval=PT1H",
    "cdp.landing.poll-interval=PT1H",
    "cdp.audience.scan-interval=PT1H",
    "cdp.audience.query-timeout=PT2S",
    "CDP_AUDIENCE_ESTIMATE_TIMEOUT=PT2S",
    "cdp.export.timeout=PT1M",
    "cdp.phone.default-country-code=886",
    "spring.rabbitmq.listener.simple.auto-startup=false"
})
@ActiveProfiles("test")
@Import(ExportBase.Config.class)
@Timeout(value = 120, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
public abstract class ExportBase {

    /** 台北時間已是 6/16、UTC 還是 6/15：檔名日期用錯時區會失敗。 */
    protected static final Instant NOW = Instant.parse("2026-06-15T17:30:00Z");

    public static final class TestClock extends Clock {
        private volatile Instant now = NOW;

        public void set(Instant at) {
            now = at;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class Config {
        @Bean
        DynamicPropertyRegistrar sharedContainers(Environment env) {
            return SharedContainers.registrar(false);
        }

        @Bean
        @Primary
        TestClock exportTestClock() {
            return new TestClock();
        }
    }

    protected static final JsonMapper JSON = new JsonMapper();
    protected static final HttpClient HTTP =
            HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();
    protected static final String BOM = "\uFEFF";
    protected static final String GROUP_KEY = "export_grp";

    @LocalServerPort protected int port;
    @Autowired protected JdbcTemplate jdbc;
    @Autowired protected Environment env;
    @Autowired protected ApplicationContext ctx;
    @Autowired protected TestClock clock;

    private String admin;

    @BeforeEach
    protected void resetData() throws Exception {
        clock.set(NOW);
        admin = null;
        dropInjectedTriggers();
        for (String table : List.of(
                "audience_export_event", "audience_export_member", "audience_export",
                "suppression", "suppression_import", "suppression_rule",
                "audience_version", "audience", "profile_identifier", "profile", "event")) {
            if (jdbc.queryForObject("select to_regclass(?) is not null", Boolean.class, table)) {
                jdbc.execute("truncate table " + table + " cascade");
            }
        }
        ensureField(GROUP_KEY, "匯出測試分組", "STRING", "PUBLIC");
    }

    @AfterEach
    protected void dropInjectedTriggers() {
        for (String table : List.of("audience_export_member", "audience_export_event")) {
            if (jdbc.queryForObject("select to_regclass(?) is not null", Boolean.class, table)) {
                jdbc.execute("drop trigger if exists qa_fault on " + table);
            }
        }
    }

    // ---------- 一般工具 ----------

    protected static String uniq() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    protected static Map<String, Object> obj(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    protected int count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }

    protected static void await(String what, BooleanSupplier done) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 30_000;
        while (!done.getAsBoolean()) {
            assertThat(System.currentTimeMillis()).as("timed out waiting for " + what).isLessThan(deadline);
            Thread.sleep(50);
        }
    }

    /** 在另一條執行緒跑，呼叫端用有上限的 get 等。 */
    protected static CompletableFuture<Void> background(Runnable task) {
        ExecutorService pool = Executors.newSingleThreadExecutor();
        CompletableFuture<Void> future = CompletableFuture.runAsync(task, pool);
        pool.shutdown();
        return future;
    }

    // ---------- HTTP ----------

    protected Resp key(String method, String path, Object body) throws Exception {
        return AuthHttp.bearer(port, method, path, ADMIN_KEY, body == null ? null : JSON.writeValueAsString(body));
    }

    protected Resp as(String cookie, String method, String path, Object body) throws Exception {
        return AuthHttp.session(port, method, path, cookie, body == null ? null : JSON.writeValueAsString(body));
    }

    /** 本測試共用的管理員 session。 */
    protected String admin() throws Exception {
        if (admin == null) admin = AuthHttp.loginNewUser(port, "ADMIN");
        return admin;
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

    protected HttpResponse<byte[]> download(String exportId) throws Exception {
        return HTTP.send(csvRequest(exportId), HttpResponse.BodyHandlers.ofByteArray());
    }

    protected HttpResponse<InputStream> openDownload(String exportId) throws Exception {
        return HTTP.send(csvRequest(exportId), HttpResponse.BodyHandlers.ofInputStream());
    }

    private HttpRequest csvRequest(String exportId) throws Exception {
        return HttpRequest.newBuilder(URI.create(AuthHttp.url(port, "/api/v1/exports/" + exportId + "/csv")))
                .header("Cookie", admin())
                .timeout(java.time.Duration.ofSeconds(60))
                .build();
    }

    /** 下載成功的整個檔案（含 BOM）。 */
    protected String csv(String exportId) throws Exception {
        HttpResponse<byte[]> r = download(exportId);
        String body = new String(r.body(), StandardCharsets.UTF_8);
        assertThat(r.statusCode()).as(body).isEqualTo(200);
        return body;
    }

    /** 檔案的各列（去掉 BOM；每列後面都要有 CRLF）。只用在值裡沒有換行的資料。 */
    protected static List<String> lines(String csv) {
        assertThat(csv).startsWith(BOM).endsWith("\r\n");
        List<String> out = new ArrayList<>(Arrays.asList(csv.substring(1).split("\r\n", -1)));
        out.remove(out.size() - 1);
        return out;
    }

    // ---------- 字典、客戶、受眾 ----------

    /** 建立客戶屬性（已存在就沿用），回傳 field_id。 */
    protected String ensureField(String key, String displayName, String type, String sensitivity) throws Exception {
        for (JsonNode f : ok(key("GET", "/api/v1/fields?scope=PROFILE&status=ACTIVE,DISABLED,PENDING", null), 200)
                .path("items")) {
            if (key.equals(f.path("key").asString())) {
                if (!"PENDING".equals(f.path("status").asString())) return f.path("field_id").asString();
                ok(key("PATCH", "/api/v1/fields/" + f.path("field_id").asString(), obj(
                        "status", "ACTIVE", "display_name", displayName, "data_type", type,
                        "sensitivity", sensitivity)), 200);
                return f.path("field_id").asString();
            }
        }
        return ok(key("POST", "/api/v1/fields", obj(
                        "scope", "PROFILE", "key", key, "display_name", displayName, "data_type", type,
                        "sensitivity", sensitivity)), 201)
                .path("field_id")
                .asString();
    }

    protected static Map<String, Object> ident(String type, String value) {
        return obj("type", type, "value", value);
    }

    /** 建一位分在 group 的客戶；identifiers 可為空。 */
    @SafeVarargs
    protected final String person(String group, Map<String, Object> attributes, Map<String, Object>... identifiers)
            throws Exception {
        String id = EngineTestSupport.ulid();
        Map<String, Object> attrs = new LinkedHashMap<>(attributes);
        attrs.put(GROUP_KEY, group);
        put(id, obj("attributes", attrs, "identifiers", Arrays.asList(identifiers)));
        return id;
    }

    protected void put(String profileId, Object body) throws Exception {
        Resp r = AuthHttp.bearer(
                port, "PUT", "/api/v1/profiles/" + profileId, INGEST_KEY, JSON.writeValueAsString(body));
        assertThat(r.status()).as(r.body()).isEqualTo(200);
    }

    protected static Map<String, Object> groupIs(String group) {
        return obj("tree", obj("type", "attribute", "field", GROUP_KEY, "operator", "EQ", "value", group),
                "exclusions", List.of());
    }

    protected String audience(String name, Map<String, Object> definition) throws Exception {
        return ok(key("POST", "/api/v1/audiences", obj("name", name, "description", null, "definition", definition)),
                        201)
                .path("segment_id")
                .asString();
    }

    /** 「分組 = group」的受眾，版本 1。 */
    protected String audienceOf(String group) throws Exception {
        return audience("受眾" + uniq(), groupIs(group));
    }

    /**
     * 直接寫資料庫造大量客戶（MEMBER_ID = group-序號，屬性 export_blob = blobLength 個 x）；回傳受眾 ID。
     */
    protected String bulkAudience(String group, int people, int blobLength) throws Exception {
        String prefix = "B" + uniq();
        jdbc.update(
                "insert into profile (profile_id, attributes, created_at, updated_at)"
                        + " select ? || lpad(g::text, 13, '0'),"
                        + " jsonb_build_object('export_grp', ?::text, 'export_blob', repeat('x', ?)), now(), now()"
                        + " from generate_series(1, ?) g",
                prefix, group, blobLength, people);
        jdbc.update(
                "insert into profile_identifier (id_type, id_value, profile_id, created_at)"
                        + " select 'MEMBER_ID', ? || '-' || g, ? || lpad(g::text, 13, '0'), now()"
                        + " from generate_series(1, ?) g",
                group, prefix, people);
        assertThat(count("select count(*) from profile where attributes ->> 'export_grp' = ?", group))
                .isEqualTo(people);
        return audienceOf(group);
    }

    // ---------- 匯出 ----------

    protected Resp createRaw(String cookie, String segmentId, int version, List<String> identifiers,
            List<String> attributes) throws Exception {
        return as(cookie, "POST", "/api/v1/exports", obj(
                "segment_id", segmentId, "segment_version", version,
                "identifiers", identifiers, "attributes", attributes));
    }

    /** 建立匯出（版本 1），回傳 export_id。 */
    protected String create(String segmentId, List<String> identifiers, List<String> attributes) throws Exception {
        return ok(createRaw(admin(), segmentId, 1, identifiers, attributes), 201).path("export_id").asString();
    }

    protected JsonNode preview(String segmentId, List<String> identifiers) throws Exception {
        return ok(as(admin(), "POST", "/api/v1/exports/preview",
                obj("segment_id", segmentId, "identifiers", identifiers)), 200);
    }

    /** GET /exports/{id} 的整個回應。 */
    protected JsonNode detail(String exportId) throws Exception {
        return ok(as(admin(), "GET", "/api/v1/exports/" + exportId, null), 200);
    }

    protected JsonNode export(String exportId) throws Exception {
        return detail(exportId).path("export");
    }

    protected JsonNode events(String exportId) throws Exception {
        return ok(as(admin(), "GET", "/api/v1/exports/" + exportId + "/events", null), 200).path("items");
    }

    protected static void runLoopOn(ApplicationContext context) {
        try {
            Class<?> type = Class.forName("com.cdp.export.ExportLoop");
            var method = type.getMethod("runOnce");
            method.setAccessible(true);
            method.invoke(context.getBean(type));
        } catch (ReflectiveOperationException e) {
            throw new AssertionError("需要 com.cdp.export.ExportLoop#runOnce()", e);
        }
    }

    protected void runLoop() {
        runLoopOn(ctx);
    }

    /** 跑到這份匯出不再是 PREPARING（最多 5 輪）。 */
    protected JsonNode produce(String exportId) throws Exception {
        JsonNode e = export(exportId);
        for (int i = 0; i < 5 && "PREPARING".equals(e.path("status").asString()); i++) {
            runLoop();
            e = export(exportId);
        }
        return e;
    }

    protected JsonNode ready(String exportId) throws Exception {
        JsonNode e = produce(exportId);
        assertThat(e.path("status").asString()).as(e.toString()).isEqualTo("READY");
        return e;
    }

    protected static Instant time(JsonNode node, String field) {
        return OffsetDateTime.parse(node.path(field).asString()).toInstant();
    }

    protected String status(String exportId) {
        return jdbc.queryForObject("select status from audience_export where export_id = ?", String.class, exportId);
    }

    protected int attempts(String exportId) {
        return count("select attempts from audience_export where export_id = ?", exportId);
    }

    protected int members(String exportId) {
        return count("select count(*) from audience_export_member where export_id = ?", exportId);
    }

    // ---------- 故障與並行 ----------

    /** 在 table 的 operation 前丟指定的 SQLSTATE；訊息帶整列內容，用來檢查 log 不外洩。 */
    protected void injectFault(String table, String operation, String sqlState) {
        String row = "DELETE".equals(operation) ? "old" : "new";
        jdbc.execute("create or replace function qa_fault_" + sqlState + "() returns trigger language plpgsql as $$"
                + " begin raise exception using errcode = '" + sqlState + "', message = 'qa fault ' || "
                + row + "::text; end $$");
        jdbc.execute("create trigger qa_fault before " + operation + " on " + table
                + " for each row execute function qa_fault_" + sqlState + "()");
    }

    /** 另開一條不經連線池的連線持鎖；close 時未提交就回滾。 */
    protected final class Held implements AutoCloseable {
        private final Connection c;

        protected Held(String sql, Object... args) throws SQLException {
            c = DriverManager.getConnection(
                    env.getProperty("spring.datasource.url"),
                    env.getProperty("spring.datasource.username"),
                    env.getProperty("spring.datasource.password"));
            try (Statement st = c.createStatement()) {
                st.execute("set transaction_timeout = 0");
                st.execute("set idle_in_transaction_session_timeout = '90s'");
                st.execute("set lock_timeout = '10s'");
            }
            c.setAutoCommit(false);
            try (PreparedStatement ps = c.prepareStatement(sql)) {
                for (int i = 0; i < args.length; i++) ps.setObject(i + 1, args[i]);
                ps.execute();
            }
        }

        @Override
        public void close() throws SQLException {
            try {
                c.rollback();
            } finally {
                c.close();
            }
        }
    }

    /** 讓「算名單」停在讀封鎖名單那一步。 */
    protected Held blockProduction() throws SQLException {
        return new Held("lock table suppression in access exclusive mode");
    }

    protected boolean someoneWaitsForLock() {
        return count("select count(*) from pg_stat_activity where datname = current_database()"
                + " and wait_event_type = 'Lock'") > 0;
    }

    /** 同一個資料庫上的第二個執行個體（共用同一個時鐘）。呼叫端要關閉。 */
    protected ConfigurableApplicationContext secondInstance() throws InterruptedException {
        List<String> args = new ArrayList<>();
        for (String name : List.of(
                "spring.datasource.url", "spring.datasource.username", "spring.datasource.password",
                "spring.rabbitmq.host", "spring.rabbitmq.port", "spring.rabbitmq.username",
                "spring.rabbitmq.password", "spring.rabbitmq.virtual-host")) {
            args.add("--" + name + "=" + env.getProperty(name));
        }
        args.addAll(List.of(
                "--spring.profiles.active=test",
                "--cdp.engine.poll-interval=PT1H",
                "--cdp.relay.poll-interval=PT1H",
                "--cdp.landing.poll-interval=PT1H",
                "--cdp.audience.scan-interval=PT1H",
                "--cdp.export.timeout=PT1M",
                "--spring.rabbitmq.listener.simple.auto-startup=false"));
        TestClock shared = clock;
        ConfigurableApplicationContext second = new SpringApplicationBuilder(CdpApplication.class)
                .initializers(c -> ((GenericApplicationContext) c)
                        .registerBean("secondClock", Clock.class, () -> shared, bd -> bd.setPrimary(true)))
                .run(args.toArray(String[]::new));
        // 啟動時排程的第一輪是非同步的：等它跑完再回傳，呼叫端之後才造要測的情境
        Thread.sleep(3_000);
        return second;
    }
}
