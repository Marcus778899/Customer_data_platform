package com.cdp.acceptance.useraudit;

import static com.cdp.acceptance.security.AuthHttp.PASSWORD;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** user-audit-api 驗收：auth.md §4.1 各動作何時寫、寫什麼、順序、操作者；不寫的情況。 */
class UserAuditRecordingAcceptanceTest extends AuditBase {

    // ---- USER_CREATED ----

    @Test
    void create_by_admin_key_writes_one_USER_CREATED_with_null_actor() throws Exception {
        JsonNode u = createByKey("EDITOR");
        List<JsonNode> rows = auditOf(u.path("user_id").asString());
        assertThat(rows).hasSize(1);
        JsonNode a = rows.get(0);
        assertThat(a.path("audit_id").asString()).matches(ULID);
        assertThat(a.path("action").asString()).isEqualTo("USER_CREATED");
        assertThat(a.path("old_value").isNull()).isTrue();
        assertThat(a.path("new_value").asString()).isEqualTo("EDITOR");
        assertThat(a.path("user").path("user_id").asString()).isEqualTo(u.path("user_id").asString());
        assertThat(a.path("user").path("display_name").asString()).isEqualTo("KEY EDITOR");
        assertThat(a.has("actor")).as("actor 欄位存在").isTrue();
        assertThat(a.path("actor").isNull()).as("管理金鑰操作者為 null").isTrue();
        // at = User.created_at
        assertThat(Instant.parse(a.path("at").asString())).isEqualTo(Instant.parse(u.path("created_at").asString()));
    }

    @Test
    void create_by_session_admin_records_that_admin_as_actor() throws Exception {
        Sess admin = sessionFor("ADMIN");
        JsonNode u = createBy(admin, "分身", "VIEWER");
        List<JsonNode> rows = auditOf(u.path("user_id").asString());
        assertThat(rows).hasSize(1);
        JsonNode actor = rows.get(0).path("actor");
        assertThat(actor.path("user_id").asString()).isEqualTo(admin.userId());
        assertThat(actor.path("display_name").asString()).isEqualTo("KEY ADMIN");
        assertThat(rows.get(0).path("new_value").asString()).isEqualTo("VIEWER");
    }

    // ---- ROLE_CHANGED / STATUS_CHANGED / PASSWORD_RESET ----

    @Test
    void role_change_writes_one_ROLE_CHANGED_with_old_and_new_and_updated_at() throws Exception {
        Sess admin = sessionFor("ADMIN");
        JsonNode u = createByKey("VIEWER");
        String id = u.path("user_id").asString();
        JsonNode after = ok(patchBy(admin, id, Map.of("role", "EDITOR")), 200);

        List<JsonNode> rows = auditOf(id);
        assertThat(actions(rows)).containsExactly("ROLE_CHANGED", "USER_CREATED");
        JsonNode a = rows.get(0);
        assertThat(a.path("old_value").asString()).isEqualTo("VIEWER");
        assertThat(a.path("new_value").asString()).isEqualTo("EDITOR");
        assertThat(a.path("actor").path("user_id").asString()).isEqualTo(admin.userId());
        assertThat(Instant.parse(a.path("at").asString()))
                .isEqualTo(Instant.parse(after.path("updated_at").asString()));
    }

    @Test
    void status_change_writes_STATUS_CHANGED_each_direction_and_disabled_user_is_still_queryable() throws Exception {
        String id = createByKey("EDITOR").path("user_id").asString();
        ok(patchKey(id, Map.of("status", "DISABLED")), 200);
        ok(patchKey(id, Map.of("status", "ACTIVE")), 200);

        List<JsonNode> rows = auditOf(id);
        assertThat(actions(rows)).containsExactly("STATUS_CHANGED", "STATUS_CHANGED", "USER_CREATED");
        assertThat(rows.get(1).path("old_value").asString()).isEqualTo("ACTIVE");
        assertThat(rows.get(1).path("new_value").asString()).isEqualTo("DISABLED");
        assertThat(rows.get(0).path("old_value").asString()).isEqualTo("DISABLED");
        assertThat(rows.get(0).path("new_value").asString()).isEqualTo("ACTIVE");
        assertThat(rows.get(0).path("actor").isNull()).isTrue();

        ok(patchKey(id, Map.of("status", "DISABLED")), 200);
        assertThat(auditOf(id)).as("帳號停用後紀錄照常查得到").hasSize(4);
    }

    @Test
    void password_reset_writes_PASSWORD_RESET_with_null_values() throws Exception {
        Sess admin = sessionFor("ADMIN");
        String id = createByKey("VIEWER").path("user_id").asString();
        ok(patchBy(admin, id, Map.of("password", NEW_PASSWORD)), 200);

        List<JsonNode> rows = auditOf(id);
        assertThat(actions(rows)).containsExactly("PASSWORD_RESET", "USER_CREATED");
        assertThat(rows.get(0).path("old_value").isNull()).isTrue();
        assertThat(rows.get(0).path("new_value").isNull()).isTrue();
        assertThat(rows.get(0).path("actor").path("user_id").asString()).isEqualTo(admin.userId());
        assertThat(rows.get(0).toString()).doesNotContain(NEW_PASSWORD);
    }

    @Test
    void admin_resetting_own_password_is_recorded_with_self_as_user_and_actor() throws Exception {
        Sess admin = sessionFor("ADMIN");
        ok(patchBy(admin, admin.userId(), Map.of("password", NEW_PASSWORD)), 200);
        JsonNode a = auditOf(admin.userId()).get(0);
        assertThat(a.path("action").asString()).isEqualTo("PASSWORD_RESET");
        assertThat(a.path("user").path("user_id").asString()).isEqualTo(admin.userId());
        assertThat(a.path("actor").path("user_id").asString()).isEqualTo(admin.userId());
    }

    @Test
    void multi_change_patch_writes_one_row_per_change_with_same_at_in_contract_order() throws Exception {
        String id = createByKey("VIEWER").path("user_id").asString();
        JsonNode after = ok(
                patchKey(
                        id,
                        Map.of(
                                "display_name", "改名",
                                "role", "ADMIN",
                                "status", "DISABLED",
                                "password", NEW_PASSWORD)),
                200);

        List<JsonNode> rows = auditOf(id);
        assertThat(actions(rows))
                .as("新到舊；同一次 PATCH 的順序 PASSWORD_RESET、STATUS_CHANGED、ROLE_CHANGED")
                .containsExactly("PASSWORD_RESET", "STATUS_CHANGED", "ROLE_CHANGED", "USER_CREATED");
        Instant updated = Instant.parse(after.path("updated_at").asString());
        for (int i = 0; i < 3; i++) {
            assertThat(Instant.parse(rows.get(i).path("at").asString())).isEqualTo(updated);
        }
        assertThat(rows.get(1).path("old_value").asString()).isEqualTo("ACTIVE");
        assertThat(rows.get(1).path("new_value").asString()).isEqualTo("DISABLED");
        assertThat(rows.get(2).path("old_value").asString()).isEqualTo("VIEWER");
        assertThat(rows.get(2).path("new_value").asString()).isEqualTo("ADMIN");
        // display_name 不記
        assertThat(rows.get(0).path("user").path("display_name").asString()).as("名稱為目前名稱").isEqualTo("改名");
    }

    // ---- 不寫 ----

    @Test
    void unchanged_values_and_display_name_only_write_nothing() throws Exception {
        String id = createByKey("EDITOR").path("user_id").asString();
        long before = auditCount(id);
        assertThat(before).isEqualTo(1);

        ok(patchKey(id, Map.of("role", "EDITOR", "status", "ACTIVE")), 200);
        ok(patchKey(id, Map.of("role", "EDITOR")), 200);
        ok(patchKey(id, Map.of("display_name", "只改名稱")), 200);
        assertThat(auditCount(id)).isEqualTo(before);
        assertThat(auditOf(id).get(0).path("user").path("display_name").asString()).isEqualTo("只改名稱");
    }

    @Test
    void user_changing_own_password_via_auth_password_writes_nothing() throws Exception {
        Sess s = sessionFor("EDITOR");
        long before = auditCount(s.userId());
        Resp r = AuthHttp.session(
                port,
                "POST",
                "/api/v1/auth/password",
                s.cookie(),
                js(Map.of("current_password", PASSWORD, "new_password", NEW_PASSWORD)));
        assertThat(r.status()).as(r.body()).isIn(200, 204);
        assertThat(auditCount(s.userId())).isEqualTo(before);
    }

    @Test
    void failed_requests_write_nothing() throws Exception {
        String id = createByKey("EDITOR").path("user_id").asString();
        long total = auditTotal();

        // 400：role 非法、同一次請求另有合法的 status 變更也不能留下紀錄
        Resp bad = patchKey(id, Map.of("role", "SUPERUSER", "status", "DISABLED"));
        assertThat(bad.status()).isEqualTo(400);
        // 404
        Resp missing = patchKey("01JXXXXXXXXXXXXXXXXXXXXXXX", Map.of("role", "ADMIN"));
        assertThat(missing.status()).isEqualTo(404);
        assertThat(missing.code()).isEqualTo("USER_NOT_FOUND");
        // 409 EMAIL_TAKEN（建立）
        String email = AuthHttp.uniqueEmail();
        ok(AuthHttp.createUser(port, email, "first", "VIEWER", PASSWORD), 201);
        long afterFirst = auditTotal();
        assertThat(afterFirst).isEqualTo(total + 1);
        Resp dup = AuthHttp.createUser(port, email.toUpperCase(), "dup", "ADMIN", PASSWORD);
        assertThat(dup.status()).isEqualTo(409);
        assertThat(dup.code()).isEqualTo("EMAIL_TAKEN");
        // 400（建立）
        Resp badCreate = AuthHttp.createUser(port, "not-an-email", "x", "VIEWER", PASSWORD);
        assertThat(badCreate.status()).isEqualTo(400);

        assertThat(auditTotal()).isEqualTo(afterFirst);
        assertThat(auditOf(id)).hasSize(1);
        assertThat(ok(AuthHttp.bearer(port, "GET", "/api/v1/users", AuthHttp.ADMIN_KEY, null), 200)
                        .path("items")
                        .valueStream()
                        .filter(n -> n.path("user_id").asString().equals(id))
                        .findFirst()
                        .orElseThrow()
                        .path("status")
                        .asString())
                .as("400 時帳號也沒被改")
                .isEqualTo("ACTIVE");
    }

    @Test
    void last_admin_conflict_writes_nothing() throws Exception {
        // 同 LastAdminAcceptanceTest：清空 app_user 後只留一位啟用中的 ADMIN（稽核表不設外鍵，不受影響）
        jdbc.update("delete from app_user");
        String admin = createByKey("ADMIN").path("user_id").asString();
        long total = auditTotal();

        Resp demote = patchKey(admin, Map.of("role", "EDITOR"));
        assertThat(demote.status()).isEqualTo(409);
        assertThat(demote.code()).isEqualTo("LAST_ADMIN");
        Resp disable = patchKey(admin, Map.of("status", "DISABLED", "password", NEW_PASSWORD));
        assertThat(disable.status()).isEqualTo(409);
        assertThat(disable.code()).isEqualTo("LAST_ADMIN");

        assertThat(auditTotal()).isEqualTo(total);
        assertThat(auditOf(admin)).hasSize(1);
    }

    // ---- 不含個資 ----

    @Test
    void response_has_exactly_the_contract_fields_and_no_email_or_secret() throws Exception {
        Sess admin = sessionFor("ADMIN");
        JsonNode u = createBy(admin, "Alice", "VIEWER");
        String id = u.path("user_id").asString();
        patchBy(admin, id, Map.of("password", NEW_PASSWORD, "role", "EDITOR"));

        Resp r = auditRaw("?user_id=" + id);
        assertThat(r.status()).isEqualTo(200);
        JsonNode body = r.json();
        assertThat(body.has("items")).isTrue();
        assertThat(body.has("next_cursor")).isTrue();
        for (JsonNode a : body.path("items")) {
            assertThat(a.propertyNames())
                    .containsExactlyInAnyOrder("audit_id", "at", "action", "user", "actor", "old_value", "new_value");
            assertThat(a.path("user").propertyNames()).containsExactlyInAnyOrder("user_id", "display_name");
            assertThat(a.path("actor").propertyNames())
                    .containsExactlyInAnyOrder("user_id", "display_name");
        }
        String text = r.body().toLowerCase();
        assertThat(text).doesNotContain(u.path("email").asString().toLowerCase());
        assertThat(text).doesNotContain(admin.email().toLowerCase());
        assertThat(text).doesNotContain(NEW_PASSWORD).doesNotContain(PASSWORD);
        // action 值 PASSWORD_RESET 是契約規定的合法內容，先移除再檢查其餘文字
        String withoutAction = text.replace("password_reset", "");
        assertThat(withoutAction).doesNotContain("password").doesNotContain("hash").doesNotContain("email");
    }

    @Test
    void table_has_no_email_password_or_hash_column_and_rows_contain_none() throws Exception {
        Sess admin = sessionFor("ADMIN");
        JsonNode u = createBy(admin, "Bob", "VIEWER");
        patchBy(admin, u.path("user_id").asString(), Map.of("password", NEW_PASSWORD));

        List<String> cols = jdbc.queryForList(
                "select column_name from information_schema.columns where table_name = 'app_user_audit'",
                String.class);
        assertThat(cols)
                .containsExactlyInAnyOrder(
                        "audit_id", "seq", "at", "action", "user_id", "actor_id", "old_value", "new_value");

        List<String> rows = jdbc.queryForList("select t::text from app_user_audit t", String.class);
        assertThat(rows).isNotEmpty();
        for (String row : rows) {
            assertThat(row.toLowerCase())
                    .doesNotContain("@example.com")
                    .doesNotContain("$2a$")
                    .doesNotContain("$2b$")
                    .doesNotContain(NEW_PASSWORD)
                    .doesNotContain(PASSWORD);
        }
    }
}
