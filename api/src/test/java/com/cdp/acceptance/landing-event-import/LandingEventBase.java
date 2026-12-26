package com.cdp.acceptance.landingeventimport;

import static com.cdp.acceptance.security.AuthHttp.ADMIN_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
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

import com.cdp.acceptance.journeyaudienceapi.DictionarySetup;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;
import com.cdp.acceptance.support.SharedContainers;
import com.cdp.ingest.EventDispatcher;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * landing-event-import 驗收共用：真實 HTTP＋Testcontainers＋真實時鐘；送件方用真的 DB 登入帳號（JDBC）。
 * 旅程派發由測試呼叫 {@code dispatcher.runOnce()} 驅動（引擎輪詢調成 1 小時），收件區取件用 0.2 秒輪詢。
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
@Import(LandingEventBase.Containers.class)
abstract class LandingEventBase {

    @TestConfiguration(proxyBeanMethods = false)
    static class Containers {
        @Bean
        DynamicPropertyRegistrar sharedContainers(Environment env) {
            return SharedContainers.registrar(false);
        }
    }

    protected static final JsonMapper JSON = new JsonMapper();
    protected static final String SENDER_PASSWORD = "sender-pw-" + UUID.randomUUID();
    private static final String ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

    @LocalServerPort protected int port;
    @Autowired protected JdbcTemplate jdbc;
    @Autowired protected Environment env;
    @Autowired protected EventDispatcher dispatcher;

    protected static String uniq() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    protected String createSender() {
        return createSender("etl_" + uniq());
    }

    protected String createSender(String name) {
        Integer n = jdbc.queryForObject("select count(*) from pg_roles where rolname = ?", Integer.class, name);
        if (n == 0) {
            jdbc.execute("CREATE ROLE " + name + " LOGIN PASSWORD '" + SENDER_PASSWORD + "' IN ROLE cdp_landing_sender");
        }
        return name;
    }

    protected Connection connect(String sender) throws SQLException {
        Connection c = DriverManager.getConnection(env.getProperty("spring.datasource.url"), sender, SENDER_PASSWORD);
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

    protected static String newEventName() {
        return "evt_" + uniq();
    }

    // ---------- 送件 ----------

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
                Long.class, sender, batch);
    }

    /** identifiers、properties 以原始 JSON 字串傳入（可測不合法形狀）；properties 可為 null。回傳 seq。 */
    protected long sendEventRaw(
            String sender,
            String batch,
            String externalKey,
            String name,
            OffsetDateTime occurredAt,
            String identifiersJson,
            String propertiesJson,
            boolean backfill)
            throws SQLException {
        try (Connection c = connect(sender);
                PreparedStatement ps =
                        c.prepareStatement(
                                "INSERT INTO landing.event_import"
                                        + " (batch_id, external_key, name, occurred_at, identifiers, properties, backfill)"
                                        + " VALUES (?, ?, ?, ?, ?::jsonb, ?::jsonb, ?)")) {
            ps.setString(1, batch);
            ps.setString(2, externalKey);
            ps.setString(3, name);
            ps.setObject(4, occurredAt);
            ps.setString(5, identifiersJson);
            ps.setString(6, propertiesJson);
            ps.setBoolean(7, backfill);
            ps.executeUpdate();
        }
        return jdbc.queryForObject(
                "select max(seq) from landing.event_import where source_id = ? and batch_id = ?",
                Long.class, sender, batch);
    }

    protected long sendEvent(
            String sender,
            String batch,
            String externalKey,
            String name,
            OffsetDateTime occurredAt,
            List<?> identifiers,
            Map<String, Object> properties,
            boolean backfill)
            throws SQLException {
        return sendEventRaw(
                sender, batch, externalKey, name, occurredAt, json(identifiers),
                properties == null ? null : json(properties), backfill);
    }

    protected long sendEvent(String sender, String batch, String externalKey, String name, List<?> identifiers)
            throws SQLException {
        return sendEvent(sender, batch, externalKey, name, OffsetDateTime.now().minusMinutes(1), identifiers, null, false);
    }

    // ---------- 結果 ----------

    protected Map<String, Object> eventResult(String sender, long seq) {
        try (Connection c = connect(sender);
                PreparedStatement ps =
                        c.prepareStatement(
                                "select seq, batch_id, external_key, backfill, status, reason, errors::text as errors,"
                                        + " profile_id, event_id, attempts, processed_at"
                                        + " from landing.event_import_result where seq = ?")) {
            ps.setLong(1, seq);
            try (ResultSet rs = ps.executeQuery()) {
                if (!rs.next()) return null;
                Map<String, Object> m = new LinkedHashMap<>();
                for (String col : List.of("seq", "batch_id", "external_key", "backfill", "status", "reason", "errors",
                        "profile_id", "event_id", "attempts", "processed_at")) {
                    m.put(col, rs.getObject(col));
                }
                return m;
            }
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    protected Map<String, Object> awaitEvent(String sender, long seq) throws Exception {
        return await("event_import_result seq=" + seq, () -> {
            Map<String, Object> r = eventResult(sender, seq);
            return r != null && !"PENDING".equals(r.get("status")) ? r : null;
        });
    }

    protected Map<String, Object> awaitProfile(String sender, long seq) throws Exception {
        return await("profile_upsert_result seq=" + seq, () -> {
            try (Connection c = connect(sender);
                    PreparedStatement ps =
                            c.prepareStatement(
                                    "select status, profile_id from landing.profile_upsert_result where seq = ?")) {
                ps.setLong(1, seq);
                try (ResultSet rs = ps.executeQuery()) {
                    if (!rs.next() || "PENDING".equals(rs.getString("status"))) return null;
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("status", rs.getString("status"));
                    m.put("profile_id", rs.getString("profile_id"));
                    return m;
                }
            } catch (SQLException e) {
                throw new IllegalStateException(e);
            }
        });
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

    /** 核心 event 表裡該送件帳號寫的事件。 */
    protected List<Map<String, Object>> coreEvents(String sender) {
        return jdbc.queryForList(
                "select event_id, name, source_type, source_id, occurred_at, received_at, identity::text as identity,"
                        + " context::text as context, backfill, dispatch_outcome, dispatched_at"
                        + " from event where source_id = ? order by received_at, event_id",
                sender);
    }

    protected static java.time.Instant instantOf(Object ts) {
        if (ts instanceof java.sql.Timestamp t) return t.toInstant();
        return ((OffsetDateTime) ts).toInstant();
    }

    /** 錯誤清單中有沒有該欄位路徑。 */
    protected static boolean hasField(Object errorsJson, String field) {
        JsonNode n = JSON.readTree(String.valueOf(errorsJson));
        for (JsonNode e : n) if (field.equals(e.path("field").asString())) return true;
        return false;
    }

    /** 契約 landing.md §4 的 event_id 推導（測試自備一份，獨立於實作）。 */
    protected static String expectedEventId(String sourceId, String externalKey) throws Exception {
        byte[] h = java.security.MessageDigest.getInstance("SHA-256")
                .digest((sourceId + "\u0000" + externalKey).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        java.math.BigInteger n = new java.math.BigInteger(1, java.util.Arrays.copyOf(h, 16));
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 26; i++) {
            sb.append(ALPHABET.charAt(n.and(java.math.BigInteger.valueOf(31)).intValue()));
            n = n.shiftRight(5);
        }
        return sb.reverse().toString();
    }

    // ---------- 核心 API ----------

    protected JsonNode getOk(String path) throws Exception {
        Resp r = AuthHttp.bearer(port, "GET", path, ADMIN_KEY, null);
        assertThat(r.status()).as("GET %s -> %s", path, r.body()).isEqualTo(200);
        return r.json();
    }

    protected String createCoreProfile(List<?> identifiers) throws Exception {
        String id = com.cdp.acceptance.engine.EngineTestSupport.ulid();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("identifiers", identifiers);
        Resp r = AuthHttp.bearer(port, "PUT", "/api/v1/profiles/" + id, AuthHttp.INGEST_KEY, json(body));
        assertThat(r.status()).as(r.body()).isEqualTo(200);
        return id;
    }

    protected JsonNode profile(String profileId) throws Exception {
        return getOk("/api/v1/profiles/" + profileId);
    }

    protected List<String> searchProfileIds(String q) throws Exception {
        JsonNode items = getOk("/api/v1/profiles/search?q="
                + java.net.URLEncoder.encode(q, java.nio.charset.StandardCharsets.UTF_8)).path("items");
        List<String> ids = new ArrayList<>();
        for (JsonNode n : items) ids.add(n.path("profile_id").asString());
        return ids;
    }

    /** 軌跡 API：該客戶的旅程進度（journey_id → status）。 */
    protected Map<String, String> enrollments(String profileId) throws Exception {
        Map<String, String> m = new LinkedHashMap<>();
        for (JsonNode n : getOk("/api/v1/enrollments?q=" + profileId).path("items")) {
            m.put(n.path("journey_id").asString(), n.path("status").asString());
        }
        return m;
    }

    private static Map<String, Object> node(String id, String type, Map<String, Object> config, Map<String, Object> outs) {
        Map<String, Object> n = new LinkedHashMap<>();
        n.put("id", id);
        n.put("type", type);
        n.put("config", config);
        n.put("outputs", outs);
        return n;
    }

    private String postJourney(List<Map<String, Object>> nodes) throws Exception {
        Map<String, Object> j = new LinkedHashMap<>();
        j.put("name", "landing-event");
        j.put("settings", Map.of());
        j.put("entry_node", "start_1");
        j.put("nodes", nodes);
        Resp r = AuthHttp.bearer(port, "POST", "/api/v1/journeys", ADMIN_KEY, json(j));
        assertThat(r.status()).as(r.body()).isEqualTo(201);
        return r.json().path("journey_id").asString();
    }

    /** 事件 → 等 1 小時 → 發送 → 結束；進入後停在 WAITING。回傳 journey_id。 */
    protected String createDelayJourney(String eventName) throws Exception {
        return postJourney(List.of(
                node("start_1", "StartNode", Map.of(), Map.of("next", "src_1")),
                node("src_1", "EventSourceNode", Map.of("event_name", eventName), Map.of("next", "wait_1")),
                node("wait_1", "WaitDelayNode", Map.of("duration", "PT1H"), Map.of("next", "send_1")),
                node("send_1", "SendMessageNode", Map.of("template_id", "tpl_a", "channel_id", "ch_a"),
                        Map.of("sent", "end_1")),
                node("end_1", "EndNode", Map.of(), Map.of())));
    }

    /**
     * 事件 A → 等事件 B（逾時 1 小時）→ 結束。等到 B 時 WAITING 變 COMPLETED。
     * POST /journeys 只收 v0.1.0 五種節點，等事件節點只能走草稿流程（EDITOR 存草稿送審、ADMIN 核准）發佈；
     * 發佈後讀回版本 1，確認真的含 WaitForEventNode。
     */
    protected String createWaitForEventJourney(String startEvent, String waitEvent) throws Exception {
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("name", "landing-event-" + uniq());
        d.put("description", null);
        d.put("settings", Map.of());
        d.put("entry_node", "start_1");
        d.put("nodes", new ArrayList<>(List.of(
                node("start_1", "StartNode", Map.of(), Map.of("next", "src_1")),
                node("src_1", "EventSourceNode", Map.of("event_name", startEvent), Map.of("next", "wait_1")),
                node("wait_1", "WaitForEventNode", Map.of("event_name", waitEvent, "timeout", "PT1H"),
                        Map.of("occurred", "end_1", "timeout", "end_2")),
                node("end_1", "EndNode", Map.of(), Map.of()),
                node("end_2", "EndNode", Map.of(), Map.of()))));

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

        boolean hasWait = false;
        for (JsonNode n : getOk("/api/v1/journeys/" + id + "/versions/1").path("nodes")) {
            if ("WaitForEventNode".equals(n.path("type").asString())) hasWait = true;
        }
        assertThat(hasWait).as("發佈的旅程應含 WaitForEventNode").isTrue();
        return id;
    }

    private JsonNode okSession(String method, String path, String cookie, String body, int status) throws Exception {
        Resp r = AuthHttp.session(port, method, path, cookie, body);
        assertThat(r.status()).as("%s %s -> %s", method, path, r.body()).isEqualTo(status);
        return r.json();
    }
}
