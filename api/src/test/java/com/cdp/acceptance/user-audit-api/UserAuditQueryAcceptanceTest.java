package com.cdp.acceptance.useraudit;

import static com.cdp.acceptance.security.AuthHttp.INGEST_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** user-audit-api 驗收：auth.md §2 角色矩陣、§4.1 {@code GET /user-audit} 篩選、分頁、400。 */
class UserAuditQueryAcceptanceTest extends AuditBase {

    private void assertProblem(Resp r, int status, String code) {
        assertThat(r.status()).as(r.body()).isEqualTo(status);
        assertThat(r.headers().firstValue("Content-Type").orElse("")).startsWith("application/problem+json");
        assertThat(r.code()).isEqualTo(code);
    }

    private static List<JsonNode> items(JsonNode page) {
        List<JsonNode> out = new ArrayList<>();
        page.path("items").forEach(out::add);
        return out;
    }

    // ---- 權限 ----

    @Test
    void only_admin_session_and_admin_key_can_query() throws Exception {
        assertProblem(AuthHttp.sendRaw(port, "GET", "/api/v1/user-audit", null, null), 401, "UNAUTHENTICATED");
        for (String role : List.of("VIEWER", "EDITOR")) {
            Sess s = sessionFor(role);
            assertProblem(AuthHttp.session(port, "GET", "/api/v1/user-audit", s.cookie(), null), 403, "FORBIDDEN");
        }
        assertProblem(AuthHttp.bearer(port, "GET", "/api/v1/user-audit", INGEST_KEY, null), 403, "FORBIDDEN");

        Sess admin = sessionFor("ADMIN");
        Resp bySession = AuthHttp.session(port, "GET", "/api/v1/user-audit", admin.cookie(), null);
        assertThat(bySession.status()).as(bySession.body()).isEqualTo(200);
        assertThat(bySession.json().path("items").isArray()).isTrue();
        assertThat(auditRaw("").status()).isEqualTo(200);
    }

    @Test
    void auth_is_checked_before_input_validation() throws Exception {
        Sess viewer = sessionFor("VIEWER");
        assertProblem(
                AuthHttp.session(port, "GET", "/api/v1/user-audit?limit=0", viewer.cookie(), null), 403, "FORBIDDEN");
        assertProblem(AuthHttp.sendRaw(port, "GET", "/api/v1/user-audit?limit=0", null, null), 401, "UNAUTHENTICATED");
    }

    @Test
    void there_is_no_write_api() throws Exception {
        for (String m : List.of("POST", "PUT", "PATCH", "DELETE")) {
            Resp r = AuthHttp.bearer(port, m, "/api/v1/user-audit", AuthHttp.ADMIN_KEY, "{}");
            assertThat(r.status()).as(m + " " + r.body()).isIn(404, 405);
        }
    }

    // ---- 篩選 ----

    @Test
    void filters_by_user_id_actor_id_and_both_together() throws Exception {
        Sess a1 = sessionFor("ADMIN");
        Sess a2 = sessionFor("ADMIN");
        String u1 = createBy(a1, "U1", "VIEWER").path("user_id").asString();
        String u2 = createBy(a2, "U2", "VIEWER").path("user_id").asString();
        ok(patchBy(a2, u1, Map.of("role", "EDITOR")), 200); // a2 對 u1

        assertThat(actions(auditOf(u1))).containsExactly("ROLE_CHANGED", "USER_CREATED");

        JsonNode byActor1 = audit("?actor_id=" + a1.userId() + "&limit=100");
        for (JsonNode n : byActor1.path("items")) {
            assertThat(n.path("actor").path("user_id").asString()).isEqualTo(a1.userId());
        }
        assertThat(byActor1.path("items").valueStream().map(n -> n.path("user").path("user_id").asString()))
                .contains(u1)
                .doesNotContain(u2);

        JsonNode both = audit("?user_id=" + u1 + "&actor_id=" + a2.userId());
        assertThat(both.path("items")).hasSize(1);
        assertThat(both.path("items").get(0).path("action").asString()).isEqualTo("ROLE_CHANGED");

        assertThat(audit("?user_id=" + u1 + "&actor_id=" + a1.userId()).path("items"))
                .as("兩個篩選 = 都要符合")
                .hasSize(1);
        assertThat(audit("?user_id=" + u2 + "&actor_id=" + a1.userId()).path("items")).isEmpty();
    }

    @Test
    void unknown_ids_return_empty_items_not_404() throws Exception {
        JsonNode r = audit("?user_id=nosuchuser0001&actor_id=nosuchactor0001");
        assertThat(r.path("items").isArray()).isTrue();
        assertThat(r.path("items")).isEmpty();
        assertThat(r.path("next_cursor").isNull()).isTrue();
        assertThat(audit("?user_id=nosuchuser0001").path("items")).isEmpty();
        assertThat(audit("?actor_id=nosuchuser0001").path("items")).isEmpty();
    }

    @Test
    void items_are_newest_first_by_at() throws Exception {
        String id = createByKey("VIEWER").path("user_id").asString();
        Thread.sleep(5);
        ok(patchKey(id, Map.of("role", "EDITOR")), 200);
        Thread.sleep(5);
        ok(patchKey(id, Map.of("status", "DISABLED")), 200);
        JsonNode all = audit("?limit=100");
        Instant prev = null;
        for (JsonNode n : all.path("items")) {
            Instant at = Instant.parse(n.path("at").asString());
            if (prev != null) assertThat(at).isBeforeOrEqualTo(prev);
            prev = at;
        }
        assertThat(actions(auditOf(id))).containsExactly("STATUS_CHANGED", "ROLE_CHANGED", "USER_CREATED");
    }

    @Test
    void user_and_actor_names_are_current_names() throws Exception {
        Sess admin = sessionFor("ADMIN");
        JsonNode u = createBy(admin, "舊名", "VIEWER");
        String id = u.path("user_id").asString();
        ok(patchKey(admin.userId(), Map.of("display_name", "新的管理員名")), 200);
        ok(patchKey(id, Map.of("display_name", "新名")), 200);
        JsonNode a = auditOf(id).get(0);
        assertThat(a.path("user").path("display_name").asString()).isEqualTo("新名");
        assertThat(a.path("actor").path("display_name").asString()).isEqualTo("新的管理員名");
    }

    // ---- 分頁 ----

    @Test
    void pages_with_limit_and_cursor_without_gaps_or_duplicates() throws Exception {
        String id = createByKey("VIEWER").path("user_id").asString();
        ok(patchKey(id, Map.of("role", "EDITOR")), 200);
        ok(patchKey(id, Map.of("role", "ADMIN")), 200);
        ok(patchKey(id, Map.of("status", "DISABLED", "password", NEW_PASSWORD)), 200);
        // 共 5 筆：USER_CREATED、ROLE x2、STATUS、PASSWORD
        List<String> expected = auditOf(id).stream().map(n -> n.path("audit_id").asString()).toList();
        assertThat(expected).hasSize(5);

        List<String> seen = new ArrayList<>();
        String cursor = null;
        int pages = 0;
        do {
            JsonNode p = audit("?user_id=" + id + "&limit=2" + (cursor == null ? "" : "&cursor=" + enc(cursor)));
            assertThat(p.path("items").size()).isLessThanOrEqualTo(2);
            p.path("items").forEach(n -> seen.add(n.path("audit_id").asString()));
            cursor = p.path("next_cursor").isNull() ? null : p.path("next_cursor").asString();
            pages++;
        } while (cursor != null && pages < 10);
        assertThat(pages).isEqualTo(3);
        assertThat(seen).containsExactlyElementsOf(expected);
        assertThat(new HashSet<>(seen)).hasSameSizeAs(seen);
    }

    @Test
    void same_at_rows_page_in_stable_order_across_page_boundary() throws Exception {
        String id = createByKey("VIEWER").path("user_id").asString();
        ok(patchKey(id, Map.of("role", "EDITOR", "status", "DISABLED", "password", NEW_PASSWORD)), 200);
        // 同一個 at 的三筆在第 1、2 頁之間被切開
        JsonNode p1 = audit("?user_id=" + id + "&limit=2");
        assertThat(actions(items(p1))).containsExactly("PASSWORD_RESET", "STATUS_CHANGED");
        String cursor = p1.path("next_cursor").asString();
        JsonNode p2 = audit("?user_id=" + id + "&limit=2&cursor=" + enc(cursor));
        assertThat(actions(items(p2))).containsExactly("ROLE_CHANGED", "USER_CREATED");
        assertThat(p2.path("next_cursor").isNull()).isTrue();
    }

    @Test
    void default_limit_is_20_and_limit_bounds_1_and_100_are_accepted() throws Exception {
        for (int i = 0; i < 21; i++) createByKey("VIEWER");
        JsonNode def = audit("");
        assertThat(def.path("items")).hasSize(20);
        assertThat(def.path("next_cursor").isNull()).isFalse();
        assertThat(audit("?limit=1").path("items")).hasSize(1);
        assertThat(audit("?limit=100").path("items").size()).isBetween(21, 100);
    }

    // ---- 400 ----

    @Test
    void invalid_parameters_are_400_validation_failed() throws Exception {
        String[] bad = {
            "?user_id=",
            "?actor_id=",
            "?user_id=has%20space",
            "?user_id=a-b",
            "?actor_id=bad!",
            "?user_id=" + "a".repeat(65),
            "?actor_id=" + "a".repeat(65),
            "?limit=0",
            "?limit=101",
            "?limit=-1",
            "?limit=abc",
            "?cursor=garbage"
        };
        for (String q : bad) {
            assertProblem(auditRaw(q), 400, "VALIDATION_FAILED");
        }
        // 邊界：64 個英數字元合法（查無 = 空）
        assertThat(audit("?user_id=" + "a".repeat(64)).path("items")).isEmpty();
        assertThat(audit("?actor_id=" + "A1".repeat(32)).path("items")).isEmpty();
    }
}
