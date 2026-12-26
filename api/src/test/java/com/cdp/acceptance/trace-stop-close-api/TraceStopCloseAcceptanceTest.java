package com.cdp.acceptance.tracestopcloseapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Method;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import com.cdp.acceptance.engine.EngineTestSupport;
import com.cdp.acceptance.engine.EngineTestSupport.MutableClock;
import com.cdp.acceptance.journeyaudienceapi.DictionarySetup;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;
import com.cdp.engine.runtime.AdvanceLoop;
import com.cdp.ingest.EventDispatcher;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * trace-stop-close-api（#354，journey-engine.md §4.5「旅程停止」）：停止旅程時補完原本未離開的那一列軌跡，
 * 不另加一列；沒有未離開的列才新增一列。引擎由 runOnce() 驅動。套件名不含連字號（Java 不允許）。
 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"cdp.engine.poll-interval=PT1H", "cdp.relay.poll-interval=PT1H"})
@ActiveProfiles("test")
@Import(EngineTestSupport.class)
class TraceStopCloseAcceptanceTest {

    private static final JsonMapper JSON = new JsonMapper();
    private static final String REASON = "活動取消";

    @LocalServerPort int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired MutableClock clock;
    @Autowired EventDispatcher dispatcher;
    @Autowired AdvanceLoop advanceLoop;
    @Autowired ApplicationContext ctx;

    @BeforeEach
    void resetClock() {
        clock.reset();
    }

    // ---------- 情境 ----------

    @Test
    void stop_waitingEnrollment_closesItsOpenRow_withoutAddingOne() throws Exception {
        String ev = "evt_tsc_" + uniq();
        String journey = publish(ev);
        String e = enroll(ev);
        List<Map<String, Object>> before = rows(e);
        assertThat(openRows(before)).as("停止前：等在 wait_1，恰有一列未離開").hasSize(1);
        Map<String, Object> open = openRows(before).get(0);
        assertThat(open.get("node_id")).isEqualTo("wait_1");

        clock.advance(Duration.ofMinutes(10));
        stop(journey);
        sweepUntilDone(journey);

        assertThat(status(e)).isEqualTo("ABORTED");
        List<Map<String, Object>> after = rows(e);
        assertThat(after).as("軌跡列數不增加").hasSize(before.size());
        assertThat(openRows(after)).as("沒有 exited_at 為 null 的列").isEmpty();
        assertClosedByStop(open, row(after, open.get("seq")));
        assertThat(after.stream().filter(r -> !r.get("seq").equals(open.get("seq"))).toList())
                .as("其他列不變")
                .isEqualTo(before.stream().filter(r -> !r.get("seq").equals(open.get("seq"))).toList());

        // 軌跡 API 看到的也一樣
        JsonNode trace = adminGet("/api/v1/enrollments/" + e).path("trace");
        assertThat(trace).hasSize(before.size());
        for (JsonNode t : trace) {
            assertThat(t.path("exited_at").isNull()).as(t.toString()).isFalse();
        }
        JsonNode last = trace.get(trace.size() - 1);
        assertThat(last.path("node_id").asString()).isEqualTo("wait_1");
        assertThat(last.path("out_port").isNull()).isTrue();
        assertThat(last.path("decision_reason").asString()).contains("停止").contains(REASON);

        // 重跑不重複處理
        assertRerunChangesNothing(e);
    }

    @Test
    void stop_waitingAfterSend_closesOnlyCurrentRow_andStillCancelsPendingMessage() throws Exception {
        String ev = "evt_tsc_" + uniq();
        String journey = publish(ev);
        String e = enroll(ev);
        clock.advance(Duration.ofHours(1).plusSeconds(1));
        advanceLoop.runOnce();
        assertThat(jdbc.queryForList("select status from effect_outbox where enrollment_id = ?", String.class, e))
                .as("訊息已排入、尚未送出")
                .containsExactly("PENDING");
        List<Map<String, Object>> before = rows(e);
        assertThat(openRows(before)).hasSize(1);
        Map<String, Object> open = openRows(before).get(0);
        assertThat(open.get("node_id")).isEqualTo("wait_2");

        clock.advance(Duration.ofMinutes(10));
        stop(journey);
        sweepUntilDone(journey);

        List<Map<String, Object>> after = rows(e);
        assertThat(after).hasSize(before.size());
        assertThat(openRows(after)).isEmpty();
        assertClosedByStop(open, row(after, open.get("seq")));
        assertThat(after.subList(0, after.size() - 1))
                .as("先前走過的列不變")
                .isEqualTo(before.subList(0, before.size() - 1));

        assertThat(jdbc.queryForList("select status from effect_outbox where enrollment_id = ?", String.class, e))
                .containsExactly("CANCELLED");
        JsonNode deliveries = adminGet("/api/v1/enrollments/" + e + "/deliveries").path("items");
        assertThat(deliveries).hasSize(1);
        assertThat(deliveries.get(0).path("status").asString()).isEqualTo("CANCELLED");
        assertThat(deliveries.get(0).path("cancel_reason").asString()).isEqualTo("JOURNEY_STOPPED");
    }

    @Test
    void nodeStats_doNotCountTheStopAsAnotherVisit() throws Exception {
        String ev = "evt_tsc_" + uniq();
        String journey = publish(ev);
        enroll(ev);
        enroll(ev);

        stop(journey);
        sweepUntilDone(journey);

        JsonNode wait = null;
        for (JsonNode n : adminGet("/api/v1/journeys/" + journey + "/versions/1/node-stats").path("items")) {
            if (n.path("node_id").asString().equals("wait_1")) wait = n;
        }
        assertThat(wait).isNotNull();
        assertThat(wait.path("entered").asInt()).isEqualTo(2);
        assertThat(wait.path("visits").asInt()).as("兩人各一次").isEqualTo(2);
        assertThat(wait.path("current").asInt()).isZero();
        assertThat(wait.path("out_ports")).isEmpty();
    }

    @Test
    void stop_enrollmentWithoutOpenRow_endsNormally_andRerunDoesNothing() throws Exception {
        String ev = "evt_tsc_" + uniq();
        String journey = publish(ev);
        String closed = enroll(ev);
        String empty = enroll(ev);
        // 正常流程不會出現「進行中但沒有未離開列」，直接改資料造出來
        jdbc.update(
                "update node_trace set exited_at = ? where enrollment_id = ? and exited_at is null",
                Timestamp.from(clock.instant()),
                closed);
        jdbc.update("delete from node_trace where enrollment_id = ?", empty);
        List<Map<String, Object>> before = rows(closed);
        assertThat(before).isNotEmpty();
        assertThat(openRows(before)).isEmpty();
        assertThat(rows(empty)).isEmpty();
        assertThat(status(closed)).isEqualTo("WAITING");
        assertThat(status(empty)).isEqualTo("WAITING");

        clock.advance(Duration.ofMinutes(10));
        stop(journey);
        sweepUntilDone(journey);

        assertThat(status(closed)).isEqualTo("ABORTED");
        assertThat(status(empty)).isEqualTo("ABORTED");
        List<Map<String, Object>> after = rows(closed);
        assertThat(after).as("沒有未離開列才新增一列").hasSize(before.size() + 1);
        assertThat(after.subList(0, before.size())).isEqualTo(before);
        assertStopRow(after.get(after.size() - 1));
        assertThat(rows(empty)).hasSize(1);
        assertStopRow(rows(empty).get(0));

        assertRerunChangesNothing(closed);
        assertRerunChangesNothing(empty);
    }

    // ---------- 斷言 ----------

    /** 原列補完：進入時間與節點不變，離開時間 = 停止時間、out_port 空、原因寫停止。 */
    private void assertClosedByStop(Map<String, Object> open, Map<String, Object> closed) {
        assertThat(closed.get("node_id")).isEqualTo(open.get("node_id"));
        assertThat(closed.get("node_type")).isEqualTo(open.get("node_type"));
        assertThat(closed.get("entered_at")).isEqualTo(open.get("entered_at"));
        assertStopRow(closed);
    }

    private void assertStopRow(Map<String, Object> r) {
        assertThat(r.get("node_type")).isEqualTo("WaitDelayNode");
        assertThat(r.get("exited_at")).isNotNull();
        assertThat(((Timestamp) r.get("exited_at")).toInstant().truncatedTo(ChronoUnit.MICROS))
                .isEqualTo(clock.instant().truncatedTo(ChronoUnit.MICROS));
        assertThat(r.get("out_port")).isNull();
        assertThat((String) r.get("decision_reason")).contains("停止").contains(REASON);
    }

    private void assertRerunChangesNothing(String enrollmentId) throws Exception {
        List<Map<String, Object>> rows = rows(enrollmentId);
        Instant terminatedAt = terminatedAt(enrollmentId);
        clock.advance(Duration.ofMinutes(5));
        assertThat(sweep()).as("沒有可處理的旅程進度").isZero();
        assertThat(rows(enrollmentId)).isEqualTo(rows);
        assertThat(terminatedAt(enrollmentId)).isEqualTo(terminatedAt);
    }

    // ---------- helpers ----------

    private List<Map<String, Object>> rows(String enrollmentId) {
        return jdbc.queryForList(
                "select seq, node_id, node_type, entered_at, exited_at, out_port, decision_reason"
                        + " from node_trace where enrollment_id = ? order by seq",
                enrollmentId);
    }

    private static List<Map<String, Object>> openRows(List<Map<String, Object>> rows) {
        return rows.stream().filter(r -> r.get("exited_at") == null).toList();
    }

    private static Map<String, Object> row(List<Map<String, Object>> rows, Object seq) {
        return rows.stream().filter(r -> r.get("seq").equals(seq)).findFirst().orElseThrow();
    }

    private String status(String enrollmentId) {
        return jdbc.queryForObject(
                "select status from enrollment_record where enrollment_id = ?", String.class, enrollmentId);
    }

    private Instant terminatedAt(String enrollmentId) {
        return jdbc.queryForObject(
                        "select terminated_at from enrollment_record where enrollment_id = ?",
                        Timestamp.class,
                        enrollmentId)
                .toInstant();
    }

    private int sweep() throws Exception {
        Object sweeper = ctx.getBean(Class.forName("com.cdp.engine.runtime.JourneyStopSweeper"));
        Method run = sweeper.getClass().getMethod("runOnce");
        return (int) run.invoke(sweeper);
    }

    private void sweepUntilDone(String journeyId) throws Exception {
        for (int i = 0; i < 20; i++) {
            sweep();
            Integer open = jdbc.queryForObject(
                    "select count(*) from enrollment_record where journey_id = ?"
                            + " and status in ('PENDING','ACTIVE','WAITING','SUSPENDED')",
                    Integer.class,
                    journeyId);
            if (open == 0) return;
        }
    }

    private static String uniq() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    private static Map<String, Object> node(
            String id, String type, Map<String, Object> config, Map<String, Object> outs) {
        Map<String, Object> n = new LinkedHashMap<>();
        n.put("id", id);
        n.put("type", type);
        n.put("name", null);
        n.put("config", config);
        n.put("outputs", outs);
        return n;
    }

    private JsonNode ok(Resp r, int status) {
        assertThat(r.status()).as(r.body()).isEqualTo(status);
        return r.json();
    }

    private String login(String role) throws Exception {
        String email = AuthHttp.uniqueEmail();
        AuthHttp.createUserId(port, email, role);
        return AuthHttp.login(port, email, AuthHttp.PASSWORD);
    }

    private Resp session(String cookie, String method, String path, Object body) throws Exception {
        return AuthHttp.session(port, method, path, cookie, JSON.writeValueAsString(body));
    }

    private JsonNode adminGet(String path) throws Exception {
        return ok(AuthHttp.bearer(port, "GET", path, AuthHttp.ADMIN_KEY, null), 200);
    }

    /** start, src_1, wait_1(PT1H), send_1, wait_2(P1D), end_1；草稿 → 送審 → 他人核准。 */
    private String publish(String event) throws Exception {
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("name", "trace-stop-" + uniq());
        d.put("description", null);
        d.put("settings", Map.of());
        d.put("entry_node", "start");
        d.put(
                "nodes",
                new ArrayList<>(List.of(
                        node("start", "StartNode", Map.of(), Map.of("next", "src_1")),
                        node("src_1", "EventSourceNode", Map.of("event_name", event), Map.of("next", "wait_1")),
                        node("wait_1", "WaitDelayNode", Map.of("duration", "PT1H"), Map.of("next", "send_1")),
                        node(
                                "send_1",
                                "SendMessageNode",
                                Map.of("template_id", "tpl_a", "channel_id", "ch_a"),
                                Map.of("sent", "wait_2")),
                        node("wait_2", "WaitDelayNode", Map.of("duration", "P1D"), Map.of("next", "end_1")),
                        node("end_1", "EndNode", Map.of(), Map.of()))));

        DictionarySetup.enableFor(port, d);
        String editor = login("EDITOR");
        String admin = login("ADMIN");
        String id = ok(session(editor, "POST", "/api/v1/journeys/drafts", Map.of("name", d.get("name"))), 201)
                .path("journey_id")
                .asString();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("revision", 1);
        body.put("definition", d);
        body.put("layout", null);
        int rev = ok(session(editor, "PUT", "/api/v1/journeys/" + id + "/draft", body), 200)
                .path("revision")
                .asInt();
        String review = ok(session(editor, "POST", "/api/v1/journeys/" + id + "/draft/submit", Map.of("revision", rev)), 201)
                .path("review_id")
                .asString();
        ok(session(admin, "POST", "/api/v1/journeys/" + id + "/reviews/" + review + "/approve", Map.of()), 200);
        return id;
    }

    /** 送一筆事件、派發、推進一輪，回傳新的 enrollment_id（等在 wait_1）。 */
    private String enroll(String event) throws Exception {
        String profile = EngineTestSupport.ulid();
        Map<String, Object> e = new LinkedHashMap<>();
        e.put("event_id", EngineTestSupport.ulid());
        e.put("source_type", "CUSTOMER_BEHAVIOR");
        e.put("source_id", "web-sdk@2.1.0");
        e.put("name", event);
        e.put("occurred_at", clock.instant().toString());
        e.put("identity", Map.of("profile_id", profile));
        e.put("properties", Map.of());
        Resp r = AuthHttp.bearer(port, "POST", "/api/v1/events", AuthHttp.INGEST_KEY, JSON.writeValueAsString(e));
        assertThat(r.status()).as(r.body()).isEqualTo(202);
        dispatcher.runOnce();
        advanceLoop.runOnce();
        return jdbc.queryForObject(
                "select enrollment_id from enrollment_record where profile_id = ?", String.class, profile);
    }

    private void stop(String journeyId) throws Exception {
        ok(session(login("EDITOR"), "POST", "/api/v1/journeys/" + journeyId + "/stop", Map.of("reason", REASON)), 200);
    }
}
