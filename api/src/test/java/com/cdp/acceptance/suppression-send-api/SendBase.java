package com.cdp.acceptance.suppressionsendapi;

import static com.cdp.acceptance.security.AuthHttp.ADMIN_KEY;
import static com.cdp.acceptance.security.AuthHttp.INGEST_KEY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import com.cdp.acceptance.engine.EngineTestSupport;
import com.cdp.acceptance.engine.EngineTestSupport.MutableClock;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;
import com.cdp.delivery.relay.OutboxRelay;
import com.cdp.engine.runtime.AdvanceLoop;
import com.cdp.ingest.EventDispatcher;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * suppression-send-api 驗收共用：真實 HTTP＋Testcontainers＋可調 Clock。引擎與 relay 只由 runOnce() 驅動，
 * 所以「排入後、送出前」= advance 之後、relay.runOnce() 之前；consumer（@RabbitListener）照常自動啟動。
 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "cdp.engine.poll-interval=PT1H",
            "cdp.relay.poll-interval=PT1H",
            "cdp.relay.lease=PT10S",
            "cdp.landing.poll-interval=PT1H",
            "cdp.phone.default-country-code=886"
        })
// 任何卡住都要變成失敗，不可讓 CI 一直等
@Timeout(value = 90, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
@ActiveProfiles("test")
@Import(EngineTestSupport.class)
abstract class SendBase {

    protected static final JsonMapper JSON = new JsonMapper();
    protected static final Duration WAIT = Duration.ofSeconds(20);

    /** send() 的 messageType：config 裡完全沒有 message_type 這個鍵。 */
    protected static final Object OMIT = new Object();

    @LocalServerPort protected int port;
    @Autowired protected JdbcTemplate jdbc;
    @Autowired protected MutableClock clock;
    @Autowired protected EventDispatcher dispatcher;
    @Autowired protected AdvanceLoop advanceLoop;
    @Autowired protected OutboxRelay relay;

    @BeforeEach
    void resetClock() {
        clock.reset();
    }

    // ---------- HTTP ----------

    protected Resp key(String method, String path, Object body) throws Exception {
        return AuthHttp.bearer(port, method, path, ADMIN_KEY, body == null ? null : JSON.writeValueAsString(body));
    }

    protected Resp as(String cookie, String method, String path, Object body) throws Exception {
        return AuthHttp.session(port, method, path, cookie, body == null ? null : JSON.writeValueAsString(body));
    }

    protected static JsonNode ok(Resp r, int status) {
        assertThat(r.status()).as(r.body()).isEqualTo(status);
        return r.json();
    }

    protected static String uniq() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    protected static Map<String, Object> obj(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    // ---------- 旅程定義 ----------

    protected static Map<String, Object> node(
            String id, String type, Map<String, Object> config, Map<String, Object> outs) {
        return obj("id", id, "type", type, "name", null, "config", config, "outputs", outs);
    }

    protected static Map<String, Object> start() {
        return node("start", "StartNode", obj(), obj("next", "src_1"));
    }

    protected static Map<String, Object> src(String event, String next) {
        return node("src_1", "EventSourceNode", obj("event_name", event), obj("next", next));
    }

    protected static Map<String, Object> waitDelay(String id, String iso, String next) {
        return node(id, "WaitDelayNode", obj("duration", iso), obj("next", next));
    }

    protected static Map<String, Object> end(String id) {
        return node(id, "EndNode", obj(), obj());
    }

    protected static Map<String, Object> send(String id, Object messageType, Map<String, Object> outs) {
        return send(id, "tpl_a", "ch_a", messageType, outs);
    }

    protected static Map<String, Object> send(
            String id, String template, String channel, Object messageType, Map<String, Object> outs) {
        Map<String, Object> config = obj("template_id", template, "channel_id", channel);
        if (messageType != OMIT) config.put("message_type", messageType);
        return node(id, "SendMessageNode", config, outs);
    }

    @SafeVarargs
    protected static Map<String, Object> def(Map<String, Object> settings, Map<String, Object>... nodes) {
        return obj(
                "name", "封鎖發送-" + uniq(),
                "description", null,
                "settings", settings,
                "entry_node", "start",
                "nodes", new ArrayList<>(Arrays.asList(nodes)));
    }

    /** 事件 → 等 1 小時 → send_1 → end_1。 */
    protected static Map<String, Object> delayedSend(String event, Object messageType) {
        return def(obj(), start(), src(event, "wait_1"), waitDelay("wait_1", "PT1H", "send_1"),
                send("send_1", messageType, obj("sent", "end_1")), end("end_1"));
    }

    /** 以管理金鑰建立版本，回傳 journey_id。 */
    protected String create(Map<String, Object> definition) throws Exception {
        return ok(key("POST", "/api/v1/journeys", definition), 201).path("journey_id").asString();
    }

    protected void stopJourney(String journeyId) throws Exception {
        String editor = AuthHttp.loginNewUser(port, "EDITOR");
        ok(as(editor, "POST", "/api/v1/journeys/" + journeyId + "/stop", obj("reason", "停止測試")), 200);
    }

    // ---------- 客戶與封鎖 ----------

    protected static String email() {
        return "s" + uniq() + "@example.com";
    }

    protected static String phone() {
        return "+8869" + String.format("%08d", ThreadLocalRandom.current().nextInt(100_000_000));
    }

    protected static Map<String, Object> ident(String type, String value) {
        return obj("type", type, "value", value);
    }

    protected void putIdentifiers(String profileId, Object... identifiers) throws Exception {
        ok(AuthHttp.bearer(port, "PUT", "/api/v1/profiles/" + profileId, INGEST_KEY,
                JSON.writeValueAsString(obj("identifiers", Arrays.asList(identifiers)))), 200);
    }

    protected String customer() throws Exception {
        String id = EngineTestSupport.ulid();
        putIdentifiers(id, ident("EMAIL", email()));
        return id;
    }

    protected void suppress(String profileId) throws Exception {
        ok(key("POST", "/api/v1/suppressions", obj("profile_id", profileId)), 201);
        assertThat(ok(key("GET", "/api/v1/profiles/" + profileId + "/suppression", null), 200)
                        .path("suppressed").asBoolean())
                .isTrue();
    }

    protected void upload(String type, String value) throws Exception {
        ok(key("POST", "/api/v1/suppression-imports", obj("type", type, "values", List.of(value))), 201);
    }

    protected void liftAll(String profileId) throws Exception {
        JsonNode seen = ok(key("GET", "/api/v1/profiles/" + profileId + "/suppression", null), 200);
        String first = seen.path("active").get(0).path("suppression_id").asString();
        ok(key("POST", "/api/v1/suppressions/" + first + "/lift", obj(
                "active_count", seen.path("active_count").asInt(),
                "as_of", seen.path("as_of").asString(),
                "reason", "客戶要求恢復")), 200);
    }

    // ---------- 事件與推進 ----------

    /** 只攝取、不派發。 */
    protected void ingest(String eventName, String profileId) throws Exception {
        Map<String, Object> e = obj(
                "event_id", EngineTestSupport.ulid(),
                "source_type", "CUSTOMER_BEHAVIOR",
                "source_id", "web-sdk@2.1.0",
                "name", eventName,
                "occurred_at", clock.instant().toString(),
                "identity", obj("profile_id", profileId),
                "properties", obj());
        ok(AuthHttp.bearer(port, "POST", "/api/v1/events", INGEST_KEY, JSON.writeValueAsString(e)), 202);
    }

    /** 攝取、派發、推進一輪。 */
    protected void fire(String eventName, String profileId) throws Exception {
        ingest(eventName, profileId);
        dispatcher.runOnce();
        advanceLoop.runOnce();
    }

    protected void advance(Duration d) {
        clock.advance(d);
        advanceLoop.runOnce();
    }

    /** delayedSend 旅程：進入後等在 wait_1。 */
    protected String enter(String event, String profileId) throws Exception {
        fire(event, profileId);
        String id = enrollmentOf(profileId);
        assertThat(status(id)).isEqualTo("WAITING");
        return id;
    }

    /** delayedSend 旅程：走到訊息已排入 outbox、relay 未跑的狀態。 */
    protected String enqueue(String event, String profileId) throws Exception {
        String id = enter(event, profileId);
        advance(Duration.ofHours(1).plusSeconds(1));
        assertThat(outboxStatuses(id)).as("訊息已排入、尚未送出").containsExactly("PENDING");
        assertThat(tasks(id)).isEmpty();
        return id;
    }

    // ---------- 觀察 ----------

    protected String enrollmentOf(String profileId) {
        List<String> ids = jdbc.queryForList(
                "select enrollment_id from enrollment_record where profile_id = ?", String.class, profileId);
        assertThat(ids).as("應恰有 1 筆旅程進度").hasSize(1);
        return ids.get(0);
    }

    protected String status(String enrollmentId) {
        return jdbc.queryForObject(
                "select status from enrollment_record where enrollment_id = ?", String.class, enrollmentId);
    }

    protected String currentNode(String enrollmentId) {
        return jdbc.queryForObject(
                "select current_node_id from enrollment_record where enrollment_id = ?", String.class, enrollmentId);
    }

    protected List<String> outboxStatuses(String enrollmentId) {
        return jdbc.queryForList(
                "select status from effect_outbox where enrollment_id = ?", String.class, enrollmentId);
    }

    protected String outboxKey(String enrollmentId) {
        return jdbc.queryForObject(
                "select idempotency_key from effect_outbox where enrollment_id = ?", String.class, enrollmentId);
    }

    protected List<Map<String, Object>> tasks(String enrollmentId) {
        return jdbc.queryForList(
                "select * from delivery_task where enrollment_id = ? order by visit_seq", enrollmentId);
    }

    protected int sentCount(String enrollmentId) {
        return jdbc.queryForObject(
                "select count(*) from mock_channel_message where enrollment_id = ?", Integer.class, enrollmentId);
    }

    protected Map<String, Object> awaitTask(String enrollmentId, String status) {
        await().atMost(WAIT).untilAsserted(
                () -> assertThat(tasks(enrollmentId)).extracting(t -> t.get("status")).containsExactly(status));
        return tasks(enrollmentId).get(0);
    }

    protected JsonNode detail(String enrollmentId) throws Exception {
        return ok(key("GET", "/api/v1/enrollments/" + enrollmentId, null), 200);
    }

    protected JsonNode deliveries(String enrollmentId) throws Exception {
        return ok(key("GET", "/api/v1/enrollments/" + enrollmentId + "/deliveries", null), 200).path("items");
    }

    protected static JsonNode step(JsonNode detail, String nodeId) {
        for (JsonNode t : detail.path("trace")) {
            if (nodeId.equals(t.path("node_id").asString())) return t;
        }
        throw new AssertionError("軌跡沒有節點 " + nodeId + ": " + detail);
    }

    /** API 上的「因封鎖未發送」紀錄（journeys.md §4.4、journey-engine.md §4.1）。 */
    protected static void assertSuppressedDelivery(JsonNode d, String nodeId) {
        assertThat(d.path("status").asString()).as(d.toString()).isEqualTo("SKIPPED");
        assertThat(d.path("skip_reason").asString()).isEqualTo("SUPPRESSED");
        assertThat(d.path("message_type").asString()).isEqualTo("MARKETING");
        assertThat(d.path("cancel_reason").isNull()).isTrue();
        assertThat(d.path("delivery_id").isNull()).isTrue();
        assertThat(d.path("node_id").asString()).isEqualTo(nodeId);
        assertThat(d.path("template_id").asString()).isEqualTo("tpl_a");
        assertThat(d.path("channel_id").asString()).isEqualTo("ch_a");
        assertThat(d.path("channel_type").asString()).isEqualTo("MOCK");
        assertThat(d.path("idempotency_key").asString()).isNotBlank();
        assertThat(d.path("attempted_at").asString()).isNotBlank();
    }
}
