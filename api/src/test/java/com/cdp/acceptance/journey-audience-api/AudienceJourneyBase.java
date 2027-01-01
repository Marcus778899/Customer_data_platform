package com.cdp.acceptance.journeyaudienceapi;

import static com.cdp.acceptance.security.AuthHttp.ADMIN_KEY;
import static com.cdp.acceptance.security.AuthHttp.INGEST_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.Statement;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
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
import com.cdp.engine.runtime.AdvanceLoop;
import com.cdp.ingest.EventDispatcher;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** journey-audience-api 驗收共用：真實 HTTP＋Testcontainers＋可調 Clock；引擎只由 runOnce() 驅動。 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "cdp.engine.poll-interval=PT1H",
            "cdp.relay.poll-interval=PT1H",
            "cdp.landing.poll-interval=PT1H",
            "spring.rabbitmq.listener.simple.auto-startup=false",
            "cdp.audience.query-timeout=PT2S",
            "CDP_AUDIENCE_ESTIMATE_TIMEOUT=PT2S"
        })
// 任何卡住都要變成失敗，不可讓 CI 一直等
@Timeout(value = 60, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
@ActiveProfiles("test")
@Import(EngineTestSupport.class)
abstract class AudienceJourneyBase {

    protected static final JsonMapper JSON = new JsonMapper();

    @LocalServerPort protected int port;
    @Autowired protected JdbcTemplate jdbc;
    @Autowired protected MutableClock clock;
    @Autowired protected EventDispatcher dispatcher;
    @Autowired protected AdvanceLoop advanceLoop;

    protected record Actor(String cookie) {}

    @BeforeEach
    void resetClock() {
        clock.reset();
    }

    // ---------- HTTP ----------

    protected Actor actor(String role) throws Exception {
        return new Actor(AuthHttp.loginNewUser(port, role));
    }

    protected Resp as(Actor a, String method, String path, Object body) throws Exception {
        return AuthHttp.session(port, method, path, a.cookie(), body == null ? null : JSON.writeValueAsString(body));
    }

    protected Resp key(String method, String path, Object body) throws Exception {
        return AuthHttp.bearer(port, method, path, ADMIN_KEY, body == null ? null : JSON.writeValueAsString(body));
    }

    protected static JsonNode ok(Resp r, int status) {
        assertThat(r.status()).as(r.body()).isEqualTo(status);
        return r.json();
    }

    protected static void assertProblem(Resp r, int status, String code) {
        assertThat(r.status()).as(r.body()).isEqualTo(status);
        assertThat(r.code()).as(r.body()).isEqualTo(code);
    }

    protected static String uniq() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    protected static Map<String, Object> obj(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    // ---------- 客戶與事件 ----------

    protected String person(Object... attributes) throws Exception {
        String id = EngineTestSupport.ulid();
        putAttributes(id, attributes);
        return id;
    }

    protected void putAttributes(String profileId, Object... attributes) throws Exception {
        Resp r = AuthHttp.bearer(
                port,
                "PUT",
                "/api/v1/profiles/" + profileId,
                INGEST_KEY,
                JSON.writeValueAsString(obj("attributes", obj(attributes))));
        assertThat(r.status()).as(r.body()).isEqualTo(200);
    }

    /** 只攝取、不派發。 */
    protected void ingest(String eventName, String profileId, Object... properties) throws Exception {
        Map<String, Object> e = obj(
                "event_id", EngineTestSupport.ulid(),
                "source_type", "CUSTOMER_BEHAVIOR",
                "source_id", "web-sdk@2.1.0",
                "name", eventName,
                "occurred_at", clock.instant().toString(),
                "identity", obj("profile_id", profileId),
                "properties", obj(properties));
        Resp r = AuthHttp.bearer(port, "POST", "/api/v1/events", INGEST_KEY, JSON.writeValueAsString(e));
        assertThat(r.status()).as(r.body()).isEqualTo(202);
    }

    /** 攝取、派發、推進一輪。 */
    protected void send(String eventName, String profileId, Object... properties) throws Exception {
        ingest(eventName, profileId, properties);
        dispatcher.runOnce();
        advanceLoop.runOnce();
    }

    protected void advance(Duration d) {
        clock.advance(d);
        advanceLoop.runOnce();
    }

    // ---------- 受眾 ----------

    protected static Map<String, Object> attr(String field, String operator, Object value) {
        Map<String, Object> m = obj("type", "attribute", "field", field, "operator", operator);
        if (value != null) m.put("value", value);
        return m;
    }

    /** 旅程與受眾條件裡的受眾葉節點。 */
    protected static Map<String, Object> segment(String segmentId, boolean isMember) {
        return obj("type", "segment", "segment_id", segmentId, "is_member", isMember);
    }

    protected static Map<String, Object> group(String op, Object... children) {
        return obj("op", op, "children", Arrays.asList(children));
    }

    protected static Map<String, Object> audienceDef(Object tree, String... excludedSegmentIds) {
        List<Object> exclusions = new ArrayList<>();
        for (String id : excludedSegmentIds) exclusions.add(obj("type", "segment", "segment_id", id));
        return obj("tree", tree, "exclusions", exclusions);
    }

    /** 建受眾，回傳 segment_id。 */
    protected String audience(Map<String, Object> definition) throws Exception {
        return ok(key("POST", "/api/v1/audiences",
                        obj("name", "受眾" + uniq(), "description", null, "definition", definition)), 201)
                .path("segment_id")
                .asString();
    }

    protected JsonNode getAudience(String segmentId) throws Exception {
        return ok(key("GET", "/api/v1/audiences/" + segmentId, null), 200);
    }

    protected void redefine(String segmentId, Map<String, Object> definition) throws Exception {
        JsonNode a = getAudience(segmentId);
        ok(key("PUT", "/api/v1/audiences/" + segmentId, obj(
                "version", a.path("version").asInt(),
                "name", a.path("name").asString(),
                "description", null,
                "definition", definition)), 200);
    }

    /** 啟用一個新的客戶屬性（代碼不重複），回傳代碼。 */
    protected String newProfileField(String dataType) throws Exception {
        String k = "f_" + uniq();
        DictionarySetup.enableField(port, null, k, dataType, "PUBLIC");
        return k;
    }

    // ---------- 旅程定義 ----------

    protected static Map<String, Object> node(
            String id, String type, Map<String, Object> config, Map<String, Object> outs) {
        Map<String, Object> n = new LinkedHashMap<>();
        n.put("id", id);
        n.put("type", type);
        n.put("name", null);
        n.put("config", config);
        n.put("outputs", outs);
        return n;
    }

    protected static Map<String, Object> start(String next) {
        return node("start", "StartNode", obj(), obj("next", next));
    }

    protected static Map<String, Object> source(String event, String next, Object... config) {
        Map<String, Object> c = obj("event_name", event);
        c.putAll(obj(config));
        return node("src_1", "EventSourceNode", c, obj("next", next));
    }

    protected static Map<String, Object> end(String id) {
        return node(id, "EndNode", obj(), obj());
    }

    @SafeVarargs
    protected static Map<String, Object> def(Map<String, Object> settings, Map<String, Object>... nodes) {
        return obj(
                "name", "受眾旅程-" + uniq(),
                "description", null,
                "settings", settings,
                "entry_node", "start",
                "nodes", new ArrayList<>(Arrays.asList(nodes)));
    }

    /** 事件觸發 → 等 1 小時 → 結束；filter 為 null = 不限定受眾。 */
    protected static Map<String, Object> waitJourney(String event, Object profileFilter) {
        Map<String, Object> src = profileFilter == null
                ? source(event, "wait_1")
                : source(event, "wait_1", "profile_filter", profileFilter);
        return def(obj(), start("src_1"), src,
                node("wait_1", "WaitDelayNode", obj("duration", "PT1H"), obj("next", "end_1")), end("end_1"));
    }

    /** 事件觸發 → 條件 → yes：end_yes／no：end_no。 */
    protected static Map<String, Object> conditionJourney(String event, Object condition) {
        return def(obj(), start("src_1"), source(event, "cond_1"),
                node("cond_1", "ConditionNode", obj("condition", condition), obj("yes", "end_yes", "no", "end_no")),
                end("end_yes"), end("end_no"));
    }

    // ---------- 草稿與審核 ----------

    protected String newDraft(Actor editor, Map<String, Object> definition) throws Exception {
        String id = ok(as(editor, "POST", "/api/v1/journeys/drafts", obj("name", definition.get("name"))), 201)
                .path("journey_id")
                .asString();
        save(editor, id, 1, definition);
        return id;
    }

    /** 回傳新的 revision。 */
    protected int save(Actor editor, String journeyId, int revision, Map<String, Object> definition)
            throws Exception {
        return ok(as(editor, "PUT", "/api/v1/journeys/" + journeyId + "/draft",
                        obj("revision", revision, "definition", definition, "layout", null)), 200)
                .path("revision")
                .asInt();
    }

    protected int revision(Actor a, String journeyId) throws Exception {
        return ok(as(a, "GET", "/api/v1/journeys/" + journeyId + "/draft", null), 200)
                .path("revision")
                .asInt();
    }

    protected Resp validateRaw(Actor a, String journeyId) throws Exception {
        return as(a, "POST", "/api/v1/journeys/" + journeyId + "/draft/validate", null);
    }

    protected Resp submitRaw(Actor a, String journeyId) throws Exception {
        return as(a, "POST", "/api/v1/journeys/" + journeyId + "/draft/submit",
                obj("revision", revision(a, journeyId)));
    }

    protected String submit(Actor a, String journeyId) throws Exception {
        return ok(submitRaw(a, journeyId), 201).path("review_id").asString();
    }

    protected Resp approveRaw(Actor admin, String journeyId, String reviewId) throws Exception {
        return as(admin, "POST", "/api/v1/journeys/" + journeyId + "/reviews/" + reviewId + "/approve", obj());
    }

    protected void approve(Actor admin, String journeyId, String reviewId) throws Exception {
        ok(approveRaw(admin, journeyId, reviewId), 200);
    }

    /** 建草稿、送審、核准；定義用到的事件與欄位要先啟用。回傳 journey_id。 */
    protected String publish(Map<String, Object> definition) throws Exception {
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, definition);
        approve(actor("ADMIN"), id, submit(editor, id));
        return id;
    }

    /** 對既有旅程發新版。 */
    protected void publishNext(String journeyId, Map<String, Object> definition) throws Exception {
        Actor editor = actor("EDITOR");
        save(editor, journeyId, 0, definition);
        approve(actor("ADMIN"), journeyId, submit(editor, journeyId));
    }

    protected JsonNode version(String journeyId, int version) throws Exception {
        return ok(key("GET", "/api/v1/journeys/" + journeyId + "/versions/" + version, null), 200);
    }

    /** 第一個指向該節點的 Issue；沒有回 null。 */
    protected static JsonNode errorAt(JsonNode report, String nodeId) {
        for (JsonNode e : report.path("errors")) {
            if (nodeId.equals(e.path("node_id").asString(null))) return e;
        }
        return null;
    }

    // ---------- 觀察 ----------

    protected List<String> enrollments(String journeyId, String profileId) {
        return jdbc.queryForList(
                "select enrollment_id from enrollment_record where journey_id = ? and profile_id = ?",
                String.class,
                journeyId,
                profileId);
    }

    protected String onlyEnrollment(String journeyId, String profileId) {
        List<String> ids = enrollments(journeyId, profileId);
        assertThat(ids).as("應恰有 1 筆旅程進度").hasSize(1);
        return ids.get(0);
    }

    protected String currentNode(String enrollmentId) {
        return jdbc.queryForObject(
                "select current_node_id from enrollment_record where enrollment_id = ?",
                String.class,
                enrollmentId);
    }

    protected String status(String enrollmentId) {
        return jdbc.queryForObject(
                "select status from enrollment_record where enrollment_id = ?", String.class, enrollmentId);
    }

    // ---------- 逾時 ----------

    /** 在另一條執行緒跑一輪；超過 30 秒代表查詢沒有逾時。 */
    protected static void returnsInTime(Runnable round, String what) throws Exception {
        try {
            CompletableFuture.runAsync(round).get(30, TimeUnit.SECONDS);
        } catch (java.util.concurrent.TimeoutException e) {
            throw new AssertionError("單人判斷沒有逾時：" + what + "被卡住超過 30 秒", e);
        }
    }

    /**
     * 持有 profile 表的獨占鎖：任何受眾查詢都會卡住，直到逾時或 close()。事件攝取也寫 profile 且沒有逾時，
     * 所以要攝取的事件一律在上鎖前送完。
     */
    protected AutoCloseable lockProfiles() throws Exception {
        Connection c = jdbc.getDataSource().getConnection();
        c.setAutoCommit(false);
        try (Statement st = c.createStatement()) {
            st.execute("set local lock_timeout = '10s'");
            st.execute("lock table profile in access exclusive mode");
        } catch (Exception e) {
            c.rollback();
            c.setAutoCommit(true);
            c.close();
            throw e;
        }
        return () -> {
            try {
                c.rollback();
                c.setAutoCommit(true);
            } finally {
                c.close();
            }
        };
    }
}
