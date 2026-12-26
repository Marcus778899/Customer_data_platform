package com.cdp.audience;

import static com.cdp.acceptance.security.AuthHttp.ADMIN_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.Statement;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import com.cdp.acceptance.engine.EngineTestSupport;
import com.cdp.acceptance.engine.EngineTestSupport.MutableClock;
import com.cdp.acceptance.journeyaudienceapi.DictionarySetup;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.json.JsonMapper;

/** 受眾寫入鎖與試算名額不被「進入受眾就觸發」占住。用資料表鎖製造「查詢進行中」，不對 bean 打樁。 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "cdp.engine.poll-interval=PT1H",
            "cdp.relay.poll-interval=PT1H",
            "cdp.landing.poll-interval=PT1H",
            "spring.rabbitmq.listener.simple.auto-startup=false",
            "cdp.audience.scan-interval=PT1H",
            "cdp.audience.scan-timeout=PT20S",
            "cdp.audience.query-timeout=PT20S",
            "cdp.audience.query-concurrency=1"
        })
@Timeout(value = 90, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
@ActiveProfiles("test")
@Import(EngineTestSupport.class)
class EntryEngineIntegrationTest {

    private static final JsonMapper JSON = new JsonMapper();

    @LocalServerPort private int port;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private MutableClock clock;
    @Autowired private AudienceEntryLoop loop;

    private static Map<String, Object> obj(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    private Resp key(String method, String path, Object body) throws Exception {
        return AuthHttp.bearer(port, method, path, ADMIN_KEY, body == null ? null : JSON.writeValueAsString(body));
    }

    private static String uniq() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    private String audience(Object tree) throws Exception {
        Resp r = key("POST", "/api/v1/audiences", obj(
                "name", "受眾" + uniq(),
                "description", null,
                "definition", obj("tree", tree, "exclusions", List.of())));
        assertThat(r.status()).as(r.body()).isEqualTo(201);
        return r.json().path("segment_id").asString();
    }

    private String attributeAudience() throws Exception {
        String field = "f_" + uniq();
        assertThat(key("POST", "/api/v1/fields", obj(
                                "scope", "PROFILE",
                                "key", field,
                                "display_name", "欄位" + field,
                                "data_type", "STRING",
                                "sensitivity", "PUBLIC"))
                        .status())
                .isEqualTo(201);
        return audience(obj("type", "attribute", "field", field, "operator", "EQ", "value", "in"));
    }

    private static Map<String, Object> journey(String segmentId) {
        return obj(
                "name", "旅程" + uniq(),
                "description", null,
                "settings", obj(),
                "entry_node", "start",
                "nodes", List.of(
                        obj("id", "start", "type", "StartNode", "name", null, "config", obj(),
                                "outputs", obj("next", "asrc_1")),
                        obj("id", "asrc_1", "type", "AudienceSourceNode", "name", null,
                                "config", obj("segment_id", segmentId), "outputs", obj("next", "end_1")),
                        obj("id", "end_1", "type", "EndNode", "name", null, "config", obj(), "outputs", obj())));
    }

    private AutoCloseable lockTable(String table) throws Exception {
        Connection c = jdbc.getDataSource().getConnection();
        c.setAutoCommit(false);
        try (Statement st = c.createStatement()) {
            st.execute("set local lock_timeout = '10s'");
            st.execute("lock table " + table + " in access exclusive mode");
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

    private void awaitLockWaiter() throws Exception {
        long deadline = System.nanoTime() + Duration.ofSeconds(10).toNanos();
        while (jdbc.queryForObject("select count(*) from pg_locks where not granted", Integer.class) == 0) {
            assertThat(System.nanoTime()).as("應有查詢在等鎖").isLessThan(deadline);
            Thread.sleep(50);
        }
    }

    private static <T> CompletableFuture<T> async(java.util.concurrent.Callable<T> work) {
        return CompletableFuture.supplyAsync(() -> {
            try {
                return work.call();
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        });
    }

    @Test
    void deletingTheAudienceWhileApprovalRecordsMembers_isRefusedWithoutWaiting() throws Exception {
        String segment = attributeAudience();
        String editor = AuthHttp.loginNewUser(port, "EDITOR");
        String admin = AuthHttp.loginNewUser(port, "ADMIN");
        Map<String, Object> definition = journey(segment);
        Resp created = AuthHttp.session(port, "POST", "/api/v1/journeys/drafts", editor,
                JSON.writeValueAsString(obj("name", definition.get("name"))));
        String id = created.json().path("journey_id").asString();
        AuthHttp.session(port, "PUT", "/api/v1/journeys/" + id + "/draft", editor,
                JSON.writeValueAsString(obj("revision", 1, "definition", definition, "layout", null)));
        Resp submitted = AuthHttp.session(port, "POST", "/api/v1/journeys/" + id + "/draft/submit", editor,
                JSON.writeValueAsString(obj("revision", 2)));
        assertThat(submitted.status()).as(submitted.body()).isEqualTo(201);
        String review = submitted.json().path("review_id").asString();

        CompletableFuture<Resp> approval;
        try (AutoCloseable lock = lockTable("profile")) {
            approval = async(() -> AuthHttp.session(
                    port, "POST", "/api/v1/journeys/" + id + "/reviews/" + review + "/approve", admin, "{}"));
            awaitLockWaiter();
            Resp delete = async(() -> key("DELETE", "/api/v1/audiences/" + segment, null))
                    .get(10, TimeUnit.SECONDS);
            assertThat(delete.status()).as(delete.body()).isEqualTo(409);
            assertThat(delete.code()).isEqualTo("AUDIENCE_IN_USE");
        }
        assertThat(approval.get(30, TimeUnit.SECONDS).status()).isEqualTo(200);
        key("POST", "/api/v1/journeys/" + id + "/stop", obj("reason", "測試結束"));
    }

    @Test
    void recomputeDoesNotNeedAnEstimatePermit() throws Exception {
        String segment = attributeAudience();
        Resp published = key("POST", "/api/v1/journeys", journey(segment));
        assertThat(published.status()).as(published.body()).isEqualTo(201);
        String id = published.json().path("journey_id").asString();
        String event = "evt_" + uniq();
        DictionarySetup.enableEvent(port, event);
        Object bought = obj("type", "behavior", "event", event, "occurrence", "ANY");
        clock.advance(Duration.ofHours(2));

        CompletableFuture<Resp> estimate;
        try (AutoCloseable lock = lockTable("event")) {
            // 唯一的試算名額被一個等事件表的試算占住
            estimate = async(() -> key("POST", "/api/v1/audiences/estimate",
                    obj("definition", obj("tree", bought, "exclusions", List.of()))));
            awaitLockWaiter();
            async(loop::runOnce).get(10, TimeUnit.SECONDS);
            assertThat(estimate).isNotDone();
            assertThat(jdbc.queryForObject(
                            "select scan_failures from audience_watch where journey_id = ?", Integer.class, id))
                    .isZero();
        }
        estimate.get(30, TimeUnit.SECONDS);
        key("POST", "/api/v1/journeys/" + id + "/stop", obj("reason", "測試結束"));
    }
}
