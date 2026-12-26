package com.cdp.acceptance.landinge2e;

import static com.cdp.acceptance.security.AuthHttp.ADMIN_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.stream.Stream;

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
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.startupcheck.OneShotStartupCheckStrategy;
import org.testcontainers.images.builder.Transferable;

import com.cdp.acceptance.journeyaudienceapi.DictionarySetup;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;
import com.cdp.acceptance.support.SharedContainers;
import com.cdp.ingest.EventDispatcher;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * landing-e2e 驗收共用：真實 HTTP＋Testcontainers＋真實時鐘。
 *
 * <p>送件帳號照 {@code tools/landing/sender-create.sql} 的效果建立（群組角色成員、LOGIN）；密碼由測試設定。
 * 旅程派發由測試呼叫 {@code dispatcher.runOnce()} 驅動（引擎輪詢調成 1 小時），收件區取件用 0.2 秒輪詢。
 *
 * <p>範例檔約定（examples/landing/，由 worker 建；測試用字面取代把「範例資料」換成每個測試獨有的值）：
 * <ul>
 *   <li>{@code sql/*.sql}：照檔名排序在送件帳號連線上逐檔執行；內容含 {@link #SAMPLE_EMAIL}、{@link #SAMPLE_EVENT}
 *       的字面值（測試取代成唯一值）；事件至少兩筆：{@code properties.amount} 1580 一筆、300 一筆，
 *       {@code occurred_at} 用相對現在的時間（例 {@code now() - interval '1 minute'}），不可寫死日期</li>
 *   <li>{@code dbt/}：dbt 專案根（含 {@code dbt_project.yml}、{@code profiles.yml}）；連線只讀環境變數
 *       {@code DBT_HOST}、{@code DBT_PORT}、{@code DBT_DBNAME}、{@code DBT_USER}、{@code DBT_PASSWORD}；
 *       用 {@code dbt build} 執行；寫入的資料同 sql 範例（同一組字面值、同樣兩筆事件）</li>
 *   <li>{@code airflow/*.py}：DAG；{@code README.md}：送件指南</li>
 * </ul>
 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "cdp.engine.poll-interval=PT1H",
            "cdp.relay.poll-interval=PT1H",
            "spring.rabbitmq.listener.simple.auto-startup=false",
            "cdp.landing.poll-interval=PT0.2S",
            "cdp.landing.batch-size=50",
            "cdp.landing.retry-interval=PT0S",
            "cdp.landing.profile-wait=PT60S",
            "cdp.landing.max-attempts=3"
        })
@ActiveProfiles("test")
@Import(LandingE2eBase.Containers.class)
abstract class LandingE2eBase {

    @TestConfiguration(proxyBeanMethods = false)
    static class Containers {
        @Bean
        DynamicPropertyRegistrar sharedContainers(Environment env) {
            return SharedContainers.registrar(false);
        }
    }

    /** 範例檔裡的示範值，測試把它們取代成每個測試獨有的值。 */
    protected static final String SAMPLE_EMAIL = "amy.sample@example.com";

    protected static final String SAMPLE_EVENT = "order_completed";

    /** 固定版本的 dbt 容器映像（新增容器映像，回報列出）。 */
    protected static final String DBT_IMAGE = "ghcr.io/dbt-labs/dbt-postgres:1.9.0";

    protected static final JsonMapper JSON = new JsonMapper();
    protected static final String SENDER_PASSWORD = "sender-pw-" + UUID.randomUUID();

    @LocalServerPort protected int port;
    @Autowired protected JdbcTemplate jdbc;
    @Autowired protected Environment env;
    @Autowired protected EventDispatcher dispatcher;

    protected static String uniq() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    protected static String json(Object o) {
        return JSON.writeValueAsString(o);
    }

    // ---------- 檔案 ----------

    protected static Path examplesDir() {
        Path dir = Path.of("").toAbsolutePath();
        while (dir != null && !Files.isDirectory(dir.resolve("examples/landing"))) dir = dir.getParent();
        assertThat(dir).as("examples/landing directory (compose.yaml 的 test 服務要掛載 examples/)").isNotNull();
        return dir.resolve("examples/landing");
    }

    protected static List<Path> exampleFiles(Path root) throws IOException {
        try (Stream<Path> s = Files.walk(root)) {
            return s.filter(Files::isRegularFile).sorted().toList();
        }
    }

    protected static boolean isText(Path p) throws IOException {
        byte[] b = Files.readAllBytes(p);
        for (byte x : b) if (x == 0) return false;
        return true;
    }

    // ---------- 送件帳號 ----------

    protected String createSender() {
        String name = "etl_" + uniq();
        jdbc.execute("CREATE ROLE " + name + " LOGIN PASSWORD '" + SENDER_PASSWORD + "' IN ROLE cdp_landing_sender");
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

    // ---------- 執行範例 ----------

    /** 以送件帳號在 JDBC 連線上依檔名順序執行 sql/*.sql；回傳實際執行的檔名。 */
    protected List<String> runSqlExamples(String sender, String email, String eventName) throws Exception {
        Path dir = examplesDir().resolve("sql");
        assertThat(dir).as("examples/landing/sql").isDirectory();
        List<Path> files;
        try (Stream<Path> s = Files.list(dir)) {
            files = s.filter(p -> p.getFileName().toString().endsWith(".sql")).sorted().toList();
        }
        assertThat(files).as("examples/landing/sql/*.sql").isNotEmpty();
        List<String> ran = new ArrayList<>();
        String all = "";
        try (Connection c = connect(sender);
                Statement st = c.createStatement()) {
            for (Path f : files) {
                String raw = Files.readString(f, StandardCharsets.UTF_8);
                all += raw;
                st.execute(substitute(raw, email, eventName));
                ran.add(f.getFileName().toString());
            }
        }
        assertThat(all).as("sql 範例含示範 email").contains(SAMPLE_EMAIL);
        assertThat(all).as("sql 範例含示範事件名稱").contains(SAMPLE_EVENT);
        return ran;
    }

    protected static String substitute(String text, String email, String eventName) {
        return text.replace(SAMPLE_EMAIL, email).replace(SAMPLE_EVENT, eventName);
    }

    /** 複製 dbt 專案、取代示範值，起固定版本的 dbt-postgres 容器執行 dbt build；失敗時帶容器輸出。 */
    protected String runDbt(String sender, String email, String eventName) throws Exception {
        Path src = examplesDir().resolve("dbt");
        assertThat(src.resolve("dbt_project.yml")).as("examples/landing/dbt/dbt_project.yml").isRegularFile();
        assertThat(src.resolve("profiles.yml")).as("examples/landing/dbt/profiles.yml").isRegularFile();

        String rest = jdbcUrl().substring("jdbc:postgresql://".length());
        String mappedPort = rest.substring(rest.indexOf(':') + 1, rest.indexOf('/'));
        String db = rest.substring(rest.indexOf('/') + 1);
        int q = db.indexOf('?');
        if (q >= 0) db = db.substring(0, q);
        String host = System.getenv("TESTCONTAINERS_HOST_OVERRIDE");
        if (host == null || host.isBlank()) host = "host.docker.internal";

        String all = "";
        try (GenericContainer<?> dbt = new GenericContainer<>(DBT_IMAGE)) {
            dbt.withStartupCheckStrategy(new OneShotStartupCheckStrategy().withTimeout(Duration.ofMinutes(5)))
                    .withExtraHost("host.docker.internal", "host-gateway")
                    .withEnv("DBT_HOST", host)
                    .withEnv("DBT_PORT", mappedPort)
                    .withEnv("DBT_DBNAME", db)
                    .withEnv("DBT_USER", sender)
                    .withEnv("DBT_PASSWORD", SENDER_PASSWORD)
                    // 測試資料庫沒有 TLS；範例的預設是 verify-full（landing.md §5、#363）
                    .withEnv("DBT_SSLMODE", "disable")
                    .withEnv("DBT_SEND_ANONYMOUS_USAGE_STATS", "False")
                    .withCreateContainerCmdModifier(c -> c.withEntrypoint("sh"))
                    .withCommand("-c", "cd /dbt && dbt build --profiles-dir /dbt --project-dir /dbt 2>&1");
            for (Path f : exampleFiles(src)) {
                String rel = src.relativize(f).toString().replace('\\', '/');
                if (rel.startsWith("target/") || rel.startsWith("logs/") || rel.startsWith("dbt_packages/")) continue;
                byte[] bytes = Files.readAllBytes(f);
                if (isText(f)) {
                    String text = new String(bytes, StandardCharsets.UTF_8);
                    all += text;
                    bytes = substitute(text, email, eventName).getBytes(StandardCharsets.UTF_8);
                }
                dbt.withCopyToContainer(Transferable.of(bytes), "/dbt/" + rel);
            }
            assertThat(all).as("dbt 範例含示範 email").contains(SAMPLE_EMAIL);
            assertThat(all).as("dbt 範例含示範事件名稱").contains(SAMPLE_EVENT);
            try {
                dbt.start();
            } catch (RuntimeException e) {
                throw new AssertionError("dbt build failed:\n" + safeLogs(dbt), e);
            }
            String logs = dbt.getLogs();
            assertThat(logs).as("dbt build output")
                    .contains("Completed successfully")
                    .doesNotContainPattern("ERROR=[1-9]");
            return logs;
        }
    }

    private static String safeLogs(GenericContainer<?> c) {
        try {
            return c.getLogs();
        } catch (RuntimeException e) {
            return "(no logs: " + e.getMessage() + ")";
        }
    }

    // ---------- 結果（以送件帳號讀 view） ----------

    /** 該送件帳號各 kind 的批次彙整（跨批次加總）。 */
    protected Map<String, Map<String, Object>> summary(String sender) throws SQLException {
        Map<String, Map<String, Object>> out = new LinkedHashMap<>();
        try (Connection c = connect(sender);
                PreparedStatement ps =
                        c.prepareStatement(
                                "select kind, sum(total) total, sum(pending) pending, sum(applied) applied,"
                                        + " sum(duplicate) duplicate, sum(rejected) rejected, sum(conflict) conflict,"
                                        + " bool_and(complete) complete from landing.batch_summary group by kind");
                ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                Map<String, Object> m = new LinkedHashMap<>();
                for (String col : List.of("total", "pending", "applied", "duplicate", "rejected", "conflict")) {
                    m.put(col, rs.getLong(col));
                }
                m.put("complete", rs.getBoolean("complete"));
                out.put(rs.getString("kind"), m);
            }
        }
        return out;
    }

    /** 等到客戶列與事件列都完成（complete）且 EVENT 列數至少 minEventRows。 */
    protected Map<String, Map<String, Object>> awaitComplete(String sender, long minEventRows) throws Exception {
        return await("batch_summary complete", () -> {
            try {
                Map<String, Map<String, Object>> s = summary(sender);
                if (!s.containsKey("PROFILE") || !s.containsKey("EVENT")) return null;
                if (!(Boolean) s.get("PROFILE").get("complete") || !(Boolean) s.get("EVENT").get("complete")) return null;
                if ((Long) s.get("EVENT").get("total") < minEventRows) return null;
                return s;
            } catch (SQLException e) {
                throw new IllegalStateException(e);
            }
        });
    }

    protected List<String> resultProfileIds(String sender) throws SQLException {
        List<String> ids = new ArrayList<>();
        try (Connection c = connect(sender);
                PreparedStatement ps =
                        c.prepareStatement(
                                "select distinct profile_id from landing.profile_upsert_result where profile_id is not null");
                ResultSet rs = ps.executeQuery()) {
            while (rs.next()) ids.add(rs.getString(1));
        }
        return ids;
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

    /** 核心 event 表裡該送件帳號寫的事件（event_id 與 properties.amount）。 */
    protected List<Map<String, Object>> coreEvents(String sender) {
        return jdbc.queryForList(
                "select event_id, name, backfill, (properties->>'amount')::numeric as amount"
                        + " from event where source_id = ? order by amount, event_id",
                sender);
    }

    // ---------- 核心 API ----------

    protected JsonNode getOk(String path) throws Exception {
        Resp r = AuthHttp.bearer(port, "GET", path, ADMIN_KEY, null);
        assertThat(r.status()).as("GET %s -> %s", path, r.body()).isEqualTo(200);
        return r.json();
    }

    protected List<String> searchProfileIds(String q) throws Exception {
        JsonNode items = getOk("/api/v1/profiles/search?q="
                + java.net.URLEncoder.encode(q, StandardCharsets.UTF_8)).path("items");
        List<String> ids = new ArrayList<>();
        for (JsonNode n : items) ids.add(n.path("profile_id").asString());
        return ids;
    }

    protected JsonNode profile(String profileId) throws Exception {
        return getOk("/api/v1/profiles/" + profileId);
    }

    /** 軌跡 API：該客戶在指定旅程的旅程進度狀態清單。 */
    protected List<String> enrollmentStatuses(String profileId, String journeyId) throws Exception {
        List<String> out = new ArrayList<>();
        for (JsonNode n : getOk("/api/v1/enrollments?q=" + profileId + "&journey_id=" + journeyId).path("items")) {
            out.add(n.path("status").asString());
        }
        return out;
    }

    protected List<String> awaitEnrollments(String profileId, String journeyId, int expected) throws Exception {
        return await("enrollments of " + profileId, () -> {
            try {
                dispatcher.runOnce();
                List<String> s = enrollmentStatuses(profileId, journeyId);
                return s.size() >= expected ? s : null;
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        });
    }

    private static Map<String, Object> node(String id, String type, Map<String, Object> config, Map<String, Object> outs) {
        Map<String, Object> n = new LinkedHashMap<>();
        n.put("id", id);
        n.put("type", type);
        n.put("config", config);
        n.put("outputs", outs);
        return n;
    }

    /**
     * 縮減版場景一（D-046、D-085）：事件（properties.amount &gt; 500）→ 等 1 小時 → 發送 → 結束。
     * event_filter 只能走草稿流程（EDITOR 存草稿送審、ADMIN 核准）發佈；發佈後讀回版本 1 確認篩選存在。
     */
    protected String createScenarioOneJourney(String eventName) throws Exception {
        Map<String, Object> filter = new LinkedHashMap<>();
        filter.put("type", "attribute");
        filter.put("field", "properties.amount");
        filter.put("operator", "GT");
        filter.put("value", 500);
        Map<String, Object> srcCfg = new LinkedHashMap<>();
        srcCfg.put("event_name", eventName);
        srcCfg.put("event_filter", filter);
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("name", "landing-e2e-" + uniq());
        d.put("description", null);
        d.put("settings", Map.of());
        d.put("entry_node", "start_1");
        d.put("nodes", new ArrayList<>(List.of(
                node("start_1", "StartNode", Map.of(), Map.of("next", "src_1")),
                node("src_1", "EventSourceNode", srcCfg, Map.of("next", "wait_1")),
                node("wait_1", "WaitDelayNode", Map.of("duration", "PT1H"), Map.of("next", "send_1")),
                node("send_1", "SendMessageNode", Map.of("template_id", "tpl_a", "channel_id", "ch_a"),
                        Map.of("sent", "end_1")),
                node("end_1", "EndNode", Map.of(), Map.of()))));

        DictionarySetup.enableFor(port, d);
        String editor = AuthHttp.loginNewUser(port, "EDITOR");
        String admin = AuthHttp.loginNewUser(port, "ADMIN");
        String id = okSession("POST", "/api/v1/journeys/drafts", editor, json(Map.of("name", d.get("name"))), 201)
                .path("journey_id").asString();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("revision", 1);
        body.put("definition", d);
        body.put("layout", null);
        int rev = okSession("PUT", "/api/v1/journeys/" + id + "/draft", editor, json(body), 200)
                .path("revision").asInt();
        String reviewId = okSession("POST", "/api/v1/journeys/" + id + "/draft/submit", editor,
                json(Map.of("revision", rev)), 201).path("review_id").asString();
        okSession("POST", "/api/v1/journeys/" + id + "/reviews/" + reviewId + "/approve", admin, "{}", 200);

        boolean hasFilter = false;
        for (JsonNode n : getOk("/api/v1/journeys/" + id + "/versions/1").path("nodes")) {
            if ("EventSourceNode".equals(n.path("type").asString())
                    && !n.path("config").path("event_filter").isMissingNode()
                    && !n.path("config").path("event_filter").isNull()) hasFilter = true;
        }
        assertThat(hasFilter).as("發佈的旅程應含 event_filter").isTrue();
        return id;
    }

    private JsonNode okSession(String method, String path, String cookie, String body, int status) throws Exception {
        Resp r = AuthHttp.session(port, method, path, cookie, body);
        assertThat(r.status()).as("%s %s -> %s", method, path, r.body()).isEqualTo(status);
        return r.json();
    }
}
