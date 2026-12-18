package com.cdp.acceptance.useraudit;

import static com.cdp.acceptance.security.AuthHttp.ADMIN_KEY;
import static com.cdp.acceptance.security.AuthHttp.PASSWORD;
import static org.assertj.core.api.Assertions.assertThat;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import com.cdp.acceptance.engine.EngineTestSupport;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** user-audit-api 驗收共用：真實 HTTP（隨機 port）＋Testcontainers；帳號一律經 {@code /users} API 建立。 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"cdp.engine.poll-interval=PT1H", "cdp.relay.poll-interval=PT1H", "cdp.relay.lease=PT10S"})
@ActiveProfiles("test")
@Import(EngineTestSupport.class)
abstract class AuditBase {

    protected static final JsonMapper JSON = new JsonMapper();
    protected static final String ULID = "[0-9A-HJKMNP-TV-Z]{26}";
    protected static final String NEW_PASSWORD = "another-long-password-9";

    @LocalServerPort protected int port;
    @Autowired protected JdbcTemplate jdbc;

    /** 登入中的使用者。 */
    protected record Sess(String cookie, String userId, String email) {}

    protected static String js(Map<String, ?> m) {
        return JSON.writeValueAsString(m);
    }

    protected static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }

    protected JsonNode ok(Resp r, int status) {
        assertThat(r.status()).as(r.body()).isEqualTo(status);
        return r.json();
    }

    // ---- 帳號 ----

    /** 以管理金鑰建立帳號（audit 的 actor = null）。 */
    protected JsonNode createByKey(String role) throws Exception {
        return ok(AuthHttp.createUser(port, AuthHttp.uniqueEmail(), "KEY " + role, role, PASSWORD), 201);
    }

    /** 以 session 建立帳號。 */
    protected JsonNode createBy(Sess admin, String name, String role) throws Exception {
        Resp r = AuthHttp.session(
                port,
                "POST",
                "/api/v1/users",
                admin.cookie(),
                AuthHttp.userBody(AuthHttp.uniqueEmail(), name, role, PASSWORD));
        return ok(r, 201);
    }

    /** 管理金鑰建立指定角色的帳號並登入。 */
    protected Sess sessionFor(String role) throws Exception {
        JsonNode u = createByKey(role);
        String email = u.path("email").asString();
        return new Sess(AuthHttp.login(port, email, PASSWORD), u.path("user_id").asString(), email);
    }

    protected Sess login(JsonNode user) throws Exception {
        String email = user.path("email").asString();
        return new Sess(AuthHttp.login(port, email, PASSWORD), user.path("user_id").asString(), email);
    }

    protected Resp patchKey(String userId, Map<String, ?> body) throws Exception {
        return AuthHttp.bearer(port, "PATCH", "/api/v1/users/" + userId, ADMIN_KEY, js(body));
    }

    protected Resp patchBy(Sess admin, String userId, Map<String, ?> body) throws Exception {
        return AuthHttp.session(port, "PATCH", "/api/v1/users/" + userId, admin.cookie(), js(body));
    }

    // ---- 稽核查詢 ----

    protected Resp auditRaw(String query) throws Exception {
        return AuthHttp.bearer(port, "GET", "/api/v1/user-audit" + query, ADMIN_KEY, null);
    }

    protected JsonNode audit(String query) throws Exception {
        return ok(auditRaw(query), 200);
    }

    /** 某帳號的全部紀錄（新到舊）。 */
    protected List<JsonNode> auditOf(String userId) throws Exception {
        JsonNode page = audit("?user_id=" + userId + "&limit=100");
        List<JsonNode> out = new ArrayList<>();
        page.path("items").forEach(out::add);
        return out;
    }

    protected static List<String> actions(List<JsonNode> rows) {
        return rows.stream().map(n -> n.path("action").asString()).toList();
    }

    protected long auditCount(String userId) {
        Long n = jdbc.queryForObject("select count(*) from app_user_audit where user_id = ?", Long.class, userId);
        return n == null ? 0 : n;
    }

    protected long auditTotal() {
        Long n = jdbc.queryForObject("select count(*) from app_user_audit", Long.class);
        return n == null ? 0 : n;
    }
}
