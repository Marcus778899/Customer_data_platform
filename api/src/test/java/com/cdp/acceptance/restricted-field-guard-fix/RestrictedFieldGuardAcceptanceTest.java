package com.cdp.acceptance.restrictedfieldguardfix;

import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.attr;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.group;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.node;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.obj;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;

import com.cdp.acceptance.engine.EngineTestSupport;
import com.cdp.acceptance.journeyaudienceapi.DictionarySetup;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 主流程走 API（需要 Docker）：存草稿 → validate → 送審。組合的覆蓋在同目錄的其他測試。 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "cdp.engine.poll-interval=PT1H",
            "cdp.relay.poll-interval=PT1H",
            "cdp.landing.poll-interval=PT1H",
            "spring.rabbitmq.listener.simple.auto-startup=false"
        })
@Timeout(value = 60, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
@ActiveProfiles("test")
@Import(EngineTestSupport.class)
class RestrictedFieldGuardAcceptanceTest {

    private static final JsonMapper JSON = new JsonMapper();

    @LocalServerPort private int port;

    private static String uniq() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    private Resp as(String cookie, String method, String path, Object body) throws Exception {
        return AuthHttp.session(port, method, path, cookie, body == null ? null : JSON.writeValueAsString(body));
    }

    private String draft(String cookie, Map<String, Object> definition) throws Exception {
        Resp created = as(cookie, "POST", "/api/v1/journeys/drafts", obj("name", definition.get("name")));
        assertThat(created.status()).as(created.body()).isEqualTo(201);
        String id = created.json().path("journey_id").asString();
        // 存草稿不擋
        Resp saved = as(cookie, "PUT", "/api/v1/journeys/" + id + "/draft",
                obj("revision", 1, "definition", definition, "layout", null));
        assertThat(saved.status()).as(saved.body()).isEqualTo(200);
        return id;
    }

    private JsonNode validate(String cookie, String id) throws Exception {
        Resp r = as(cookie, "POST", "/api/v1/journeys/" + id + "/draft/validate", null);
        assertThat(r.status()).as(r.body()).isEqualTo(200);
        return r.json();
    }

    private Resp submit(String cookie, String id) throws Exception {
        Resp current = as(cookie, "GET", "/api/v1/journeys/" + id + "/draft", null);
        return as(cookie, "POST", "/api/v1/journeys/" + id + "/draft/submit",
                obj("revision", current.json().path("revision").asInt()));
    }

    private static boolean namesNode(JsonNode report, String nodeId) {
        for (JsonNode e : report.path("errors")) {
            if (java.util.Objects.equals(nodeId, e.path("node_id").asString(null))) {
                return true;
            }
        }
        return false;
    }

    private void assertRejected(String cookie, Map<String, Object> definition, String nodeId) throws Exception {
        String id = draft(cookie, definition);
        JsonNode report = validate(cookie, id);
        assertThat(report.path("valid").asBoolean()).as(report.toString()).isFalse();
        assertThat(namesNode(report, nodeId)).as(report.toString()).isTrue();
        Resp submitted = submit(cookie, id);
        assertThat(submitted.status()).as(submitted.body()).isEqualTo(400);
        assertThat(submitted.code()).isEqualTo("VALIDATION_FAILED");
    }

    private static Map<String, Object> withChildren(String field, Object children) {
        Map<String, Object> leaf = attr(field);
        leaf.put("children", children);
        return leaf;
    }

    private static Map<String, Object> journey(
            List<String> events, Object entryFilter, Object condition, Object exit) {
        Map<String, Object> d = GuardFixtures.entries(events, condition, exit);
        d.put("name", "敏感欄位-" + uniq());
        if (entryFilter != null) {
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> nodes = new ArrayList<>((List<Map<String, Object>>) d.get("nodes"));
            nodes.set(1, node("src_1", "EventSourceNode",
                    obj("event_name", events.get(0), "event_filter", entryFilter), obj("next", "cond_1")));
            d.put("nodes", nodes);
        }
        return d;
    }

    @Test
    void childrenOnALeaf_isRejectedEverywhere_forEditorAndAdmin() throws Exception {
        String event = "evt_g_" + uniq();
        String secret = "f_" + uniq();
        String plain = "f_" + uniq();
        DictionarySetup.enableField(port, null, secret, "STRING", "RESTRICTED");
        DictionarySetup.enableProfileField(port, plain);
        DictionarySetup.enableField(port, event, "secret", "STRING", "RESTRICTED");
        String editor = AuthHttp.loginNewUser(port, "EDITOR");
        String admin = AuthHttp.loginNewUser(port, "ADMIN");
        List<String> events = List.of(event);

        assertRejected(editor,
                journey(events, null, withChildren(secret, List.of()), null), "cond_1");
        assertRejected(editor,
                journey(events, null, group("AND", withChildren(secret, "x")), null), "cond_1");
        assertRejected(editor,
                journey(events, withChildren("properties.secret", List.of(attr("properties.secret"))),
                        attr(plain), null), "src_1");
        assertRejected(editor,
                journey(events, null, attr(plain), withChildren(secret, List.of())), null);
        assertRejected(admin,
                journey(events, null, withChildren(secret, List.of()), null), "cond_1");
    }

    @Test
    void restrictedPropertyOnEitherEntry_needsAnAdmin() throws Exception {
        String open = "evt_open_" + uniq();
        String closed = "evt_closed_" + uniq();
        DictionarySetup.enableEventField(port, open, "coupon");
        DictionarySetup.enableField(port, closed, "coupon", "STRING", "RESTRICTED");
        String editor = AuthHttp.loginNewUser(port, "EDITOR");
        String admin = AuthHttp.loginNewUser(port, "ADMIN");
        Map<String, Object> condition = attr("trigger.properties.coupon");

        assertRejected(editor, journey(List.of(open, closed), null, condition, null), "cond_1");
        assertRejected(editor, journey(List.of(closed, open), null, condition, null), "cond_1");

        String id = draft(admin, journey(List.of(open, closed), null, condition, null));
        assertThat(validate(admin, id).path("errors").toString()).isEqualTo("[]");
        Resp submitted = submit(admin, id);
        assertThat(submitted.status()).as(submitted.body()).isEqualTo(201);
    }

    @Test
    void ordinaryConditionsStillSubmit() throws Exception {
        String event = "evt_ok_" + uniq();
        String plain = "f_" + uniq();
        DictionarySetup.enableProfileField(port, plain);
        DictionarySetup.enableEventField(port, event, "coupon");
        String editor = AuthHttp.loginNewUser(port, "EDITOR");

        String id = draft(editor, journey(List.of(event), attr("properties.coupon"),
                group("AND", attr(plain), group("NOT", attr("trigger.properties.coupon"))), attr(plain)));

        assertThat(validate(editor, id).path("errors").toString()).isEqualTo("[]");
        Resp submitted = submit(editor, id);
        assertThat(submitted.status()).as(submitted.body()).isEqualTo(201);
    }
}
