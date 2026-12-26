package com.cdp.acceptance.useraudit;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.journeyaudienceapi.DictionarySetup;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/**
 * user-audit-api 驗收（端到端）：D-098 只留紀錄、不擋。三種分身情境的旅程核准都仍 {@code 200}，
 * 再依 auth.md §4.1 的三步用 {@code /user-audit} 查得到關聯。旅程走 journeys.md §3 草稿 → 送審 → 核准。
 */
class JourneyApprovalTraceAcceptanceTest extends AuditBase {

    private static Map<String, Object> node(String id, String type, Map<String, Object> config, Map<String, Object> outs) {
        Map<String, Object> n = new LinkedHashMap<>();
        n.put("id", id);
        n.put("type", type);
        n.put("name", null);
        n.put("config", config);
        n.put("outputs", outs);
        return n;
    }

    private static Map<String, Object> definition(String name) {
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("name", name);
        d.put("description", null);
        d.put("settings", Map.of());
        d.put("entry_node", "start");
        d.put(
                "nodes",
                List.of(
                        node("start", "StartNode", Map.of(), Map.of("next", "src_1")),
                        node("src_1", "EventSourceNode", Map.of("event_name", "evt_" + uniq()), Map.of("next", "wait_1")),
                        node("wait_1", "WaitDelayNode", Map.of("duration", "PT1H"), Map.of("next", "end_1")),
                        node("end_1", "EndNode", Map.of(), Map.of())));
        return d;
    }

    private static String uniq() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    /** submitter 建草稿、存檔、送審；回傳 {journey_id, review_id}。 */
    private String[] submit(Sess submitter) throws Exception {
        String name = "稽核-" + uniq();
        String journeyId = ok(
                        AuthHttp.session(
                                port,
                                "POST",
                                "/api/v1/journeys/drafts",
                                submitter.cookie(),
                                js(Map.of("name", name))),
                        201)
                .path("journey_id")
                .asString();
        Map<String, Object> save = new LinkedHashMap<>();
        save.put("revision", 1);
        Map<String, Object> definition = definition(name);
        DictionarySetup.enableFor(port, definition);
        save.put("definition", definition);
        save.put("layout", null);
        JsonNode saved = ok(
                AuthHttp.session(
                        port, "PUT", "/api/v1/journeys/" + journeyId + "/draft", submitter.cookie(), js(save)),
                200);
        String reviewId = ok(
                        AuthHttp.session(
                                port,
                                "POST",
                                "/api/v1/journeys/" + journeyId + "/draft/submit",
                                submitter.cookie(),
                                js(Map.of("revision", saved.path("revision").asInt()))),
                        201)
                .path("review_id")
                .asString();
        return new String[] {journeyId, reviewId};
    }

    private Resp approve(Sess approver, String journeyId, String reviewId) throws Exception {
        return AuthHttp.session(
                port,
                "POST",
                "/api/v1/journeys/" + journeyId + "/reviews/" + reviewId + "/approve",
                approver.cookie(),
                "{}");
    }

    /** 核准後從 /reviews 取出 S（送審者）與 D（核准者）。 */
    private String[] submitterAndDecider(String journeyId, String reviewId) throws Exception {
        JsonNode items = ok(AuthHttp.bearer(port, "GET", "/api/v1/journeys/" + journeyId + "/reviews", AuthHttp.ADMIN_KEY, null), 200)
                .path("items");
        for (JsonNode r : items) {
            if (r.path("review_id").asString().equals(reviewId)) {
                assertThat(r.path("status").asString()).isEqualTo("APPROVED");
                return new String[] {
                    r.path("submitted_by").path("user_id").asString(), r.path("decided_by").path("user_id").asString()
                };
            }
        }
        throw new AssertionError("review not found " + reviewId);
    }

    private JsonNode query(String q) throws Exception {
        return audit(q).path("items");
    }

    private List<String> actorIds(String userId) throws Exception {
        List<String> out = new ArrayList<>();
        for (JsonNode n : auditOf(userId)) {
            out.add(n.path("actor").isNull() ? null : n.path("actor").path("user_id").asString());
        }
        return out;
    }

    @Test
    void case1_alias_submits_original_admin_approves_is_still_200_and_found_by_step_1() throws Exception {
        Sess me = sessionFor("ADMIN"); // 本人（管理金鑰建立）
        JsonNode aliasUser = createBy(me, "分身-1", "EDITOR");
        Sess alias = login(aliasUser);

        String[] j = submit(alias);
        Resp r = approve(me, j[0], j[1]);
        assertThat(r.status()).as("D-098 不擋：" + r.body()).isEqualTo(200);

        String[] sd = submitterAndDecider(j[0], j[1]);
        assertThat(sd[0]).isEqualTo(alias.userId());
        assertThat(sd[1]).isEqualTo(me.userId());

        // 步驟 1：?user_id=S&actor_id=D
        JsonNode hit = query("?user_id=" + sd[0] + "&actor_id=" + sd[1]);
        assertThat(hit).isNotEmpty();
        assertThat(hit.get(0).path("action").asString()).isEqualTo("USER_CREATED");
        // 步驟 2 方向不成立
        assertThat(query("?user_id=" + sd[1] + "&actor_id=" + sd[0])).isEmpty();
    }

    @Test
    void case2_original_admin_submits_upgraded_alias_approves_is_still_200_and_found_by_step_2() throws Exception {
        Sess me = sessionFor("ADMIN");
        JsonNode aliasUser = createBy(me, "分身-2", "VIEWER");
        ok(patchBy(me, aliasUser.path("user_id").asString(), Map.of("role", "ADMIN")), 200); // 升權
        Sess alias = login(aliasUser);

        String[] j = submit(me);
        Resp r = approve(alias, j[0], j[1]);
        assertThat(r.status()).as("D-098 不擋：" + r.body()).isEqualTo(200);

        String[] sd = submitterAndDecider(j[0], j[1]);
        assertThat(sd[0]).isEqualTo(me.userId());
        assertThat(sd[1]).isEqualTo(alias.userId());

        // 步驟 1 方向沒有結果；步驟 2：?user_id=D&actor_id=S
        assertThat(query("?user_id=" + sd[0] + "&actor_id=" + sd[1])).isEmpty();
        JsonNode hit = query("?user_id=" + sd[1] + "&actor_id=" + sd[0]);
        assertThat(actions(items(hit))).containsExactly("ROLE_CHANGED", "USER_CREATED");
    }

    @Test
    void case3_two_aliases_of_same_admin_are_linked_by_walking_up_actors() throws Exception {
        Sess me = sessionFor("ADMIN");
        Sess editorAlias = login(createBy(me, "分身-3a", "EDITOR"));
        Sess adminAlias = login(createBy(me, "分身-3b", "ADMIN"));

        String[] j = submit(editorAlias);
        Resp r = approve(adminAlias, j[0], j[1]);
        assertThat(r.status()).as("D-098 不擋：" + r.body()).isEqualTo(200);

        String[] sd = submitterAndDecider(j[0], j[1]);
        assertThat(sd[0]).isEqualTo(editorAlias.userId());
        assertThat(sd[1]).isEqualTo(adminAlias.userId());

        // 步驟 1、2 都沒有（兩者之間沒有直接的建立關係）
        assertThat(query("?user_id=" + sd[0] + "&actor_id=" + sd[1])).isEmpty();
        assertThat(query("?user_id=" + sd[1] + "&actor_id=" + sd[0])).isEmpty();
        // 步驟 3：兩邊的操作者是同一人
        assertThat(actorIds(sd[0])).containsExactly(me.userId());
        assertThat(actorIds(sd[1])).containsExactly(me.userId());
        // 再往上查：本人由管理金鑰建立 → actor 為 null，鏈在此結束
        assertThat(actorIds(me.userId())).containsExactly((String) null);
    }

    private static List<JsonNode> items(JsonNode arr) {
        List<JsonNode> out = new ArrayList<>();
        arr.forEach(out::add);
        return out;
    }

    @Test
    void self_approval_rule_is_unchanged() throws Exception {
        Sess me = sessionFor("ADMIN");
        String[] j = submit(me);
        Resp r = approve(me, j[0], j[1]);
        assertThat(r.status()).as(r.body()).isEqualTo(403);
        assertThat(r.code()).isEqualTo("SELF_APPROVAL_FORBIDDEN");
    }
}
