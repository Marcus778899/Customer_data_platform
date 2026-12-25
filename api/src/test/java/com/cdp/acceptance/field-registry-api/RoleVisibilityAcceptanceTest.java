package com.cdp.acceptance.fieldregistryapi;

import static com.cdp.acceptance.security.AuthHttp.ADMIN_KEY;
import static com.cdp.acceptance.security.AuthHttp.INGEST_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** auth.md §2 的 v0.5.0 列、fields.md §2 的可見範圍、audience.md §2 的 GET /settings。 */
class RoleVisibilityAcceptanceTest extends FieldBase {

    private static final String ID = "01JXXXXXXXXXXXXXXXXXXXXXXX";

    private static final List<String> READERS = List.of("ADMIN_KEY", "VIEWER", "EDITOR", "ADMIN");
    private static final List<String> WRITERS = List.of("ADMIN_KEY", "EDITOR", "ADMIN");
    private static final List<String> ADMINS = List.of("ADMIN_KEY", "ADMIN");

    private record Api(String method, String path, List<String> allowed) {}

    private static final List<Api> MATRIX = List.of(
            new Api("GET", "/api/v1/fields", READERS),
            new Api("GET", "/api/v1/fields/" + ID + "/values", READERS),
            new Api("GET", "/api/v1/event-definitions", READERS),
            new Api("GET", "/api/v1/settings", READERS),
            new Api("GET", "/api/v1/audiences", READERS),
            new Api("GET", "/api/v1/audiences/" + ID, READERS),
            new Api("POST", "/api/v1/audiences", WRITERS),
            new Api("PUT", "/api/v1/audiences/" + ID, WRITERS),
            new Api("DELETE", "/api/v1/audiences/" + ID, WRITERS),
            new Api("POST", "/api/v1/audiences/estimate", WRITERS),
            new Api("POST", "/api/v1/audiences/sample", WRITERS),
            new Api("POST", "/api/v1/fields", ADMINS),
            new Api("PATCH", "/api/v1/fields/" + ID, ADMINS),
            new Api("POST", "/api/v1/event-definitions", ADMINS),
            new Api("PATCH", "/api/v1/event-definitions/nope", ADMINS),
            new Api("GET", "/api/v1/entry-holds", ADMINS),
            new Api("POST", "/api/v1/entry-holds/" + ID + "/release", ADMINS));

    @Test
    void roleMatrix() throws Exception {
        Map<String, Object> cookies = obj();
        for (String role : List.of("VIEWER", "EDITOR", "ADMIN")) cookies.put(role, AuthHttp.loginNewUser(port, role));
        for (Api api : MATRIX) {
            String body = "GET".equals(api.method()) || "DELETE".equals(api.method()) ? null : "{}";
            for (String cred : List.of("INGEST", "ADMIN_KEY", "VIEWER", "EDITOR", "ADMIN")) {
                Resp r = switch (cred) {
                    case "INGEST" -> AuthHttp.bearer(port, api.method(), api.path(), INGEST_KEY, body);
                    case "ADMIN_KEY" -> AuthHttp.bearer(port, api.method(), api.path(), ADMIN_KEY, body);
                    default -> AuthHttp.session(port, api.method(), api.path(), (String) cookies.get(cred), body);
                };
                String what = cred + " " + api.method() + " " + api.path() + " -> " + r.status() + " " + r.body();
                if (api.allowed().contains(cred)) {
                    assertThat(r.status()).as(what).isNotIn(401, 403);
                } else {
                    assertThat(r.status()).as(what).isEqualTo(403);
                    assertThat(r.code()).as(what).isEqualTo("FORBIDDEN");
                }
            }
            assertProblem(AuthHttp.sendRaw(port, api.method(), api.path(), null, body), 401, "UNAUTHENTICATED");
        }
    }

    @Test
    void activatedDefinitions_areVisibleToEditorAndViewer() throws Exception {
        String name = "evt_" + uniq();
        ingest(name, obj("amount", 9));
        awaitEvent(name);
        JsonNode amount = awaitField(name, "amount");
        ok(patchEvent(name, obj("status", "ACTIVE", "display_name", "事件" + uniq())), 200);
        ok(patchField(amount, obj("status", "ACTIVE", "display_name", "金額", "data_type", "NUMBER",
                "sensitivity", "PUBLIC")), 200);

        for (String role : List.of("EDITOR", "VIEWER")) {
            String c = AuthHttp.loginNewUser(port, role);
            assertThat(column(ok(as(c, "GET", "/api/v1/event-definitions", null), 200).path("items"), "event_name"))
                    .as(role).contains(name);
            assertThat(column(ok(as(c, "GET", "/api/v1/fields?scope=EVENT&event_name=" + name, null), 200)
                            .path("items"), "key"))
                    .as(role).containsExactly("amount");
        }
    }

    @Test
    void pendingIsAdminOnly() throws Exception {
        String admin = AuthHttp.loginNewUser(port, "ADMIN");
        for (String path : List.of("/api/v1/fields", "/api/v1/event-definitions")) {
            ok(as(admin, "GET", path + "?status=PENDING", null), 200);
        }
        for (String role : List.of("VIEWER", "EDITOR")) {
            String c = AuthHttp.loginNewUser(port, role);
            for (String path : List.of("/api/v1/fields", "/api/v1/event-definitions")) {
                assertProblem(as(c, "GET", path + "?status=PENDING", null), 403, "FORBIDDEN");
                assertProblem(as(c, "GET", path + "?status=ACTIVE,PENDING", null), 403, "FORBIDDEN");
                ok(as(c, "GET", path + "?status=ACTIVE,DISABLED", null), 200);
            }
        }
    }

    @Test
    void disabledNames_areVisibleToAllRoles_butNeverActivatedOnesAreHidden() throws Exception {
        JsonNode used = createField(null, "u_" + uniq(), "名" + uniq(), "STRING", "PUBLIC");
        ok(patchField(used, obj("status", "DISABLED")), 200);
        String never = "nv_" + uniq();
        putProfile(obj(never, 1));
        ok(patchField(awaitField(null, never), obj("status", "DISABLED")), 200);
        String usedEvent = "evt_" + uniq();
        createEvent(usedEvent, "事件" + uniq());
        ok(patchEvent(usedEvent, obj("status", "DISABLED")), 200);
        String neverEvent = "evt_" + uniq();
        ingest(neverEvent, obj("a", 1));
        awaitEvent(neverEvent);
        ok(patchEvent(neverEvent, obj("status", "DISABLED")), 200);

        for (String role : List.of("VIEWER", "EDITOR")) {
            String c = AuthHttp.loginNewUser(port, role);
            assertThat(column(ok(as(c, "GET", "/api/v1/fields?status=ACTIVE,DISABLED", null), 200).path("items"), "key"))
                    .as(role).contains(used.path("key").asString()).doesNotContain(never);
            assertThat(column(ok(as(c, "GET", "/api/v1/event-definitions?status=ACTIVE,DISABLED", null), 200)
                            .path("items"), "event_name"))
                    .as(role).contains(usedEvent).doesNotContain(neverEvent);
        }
        assertThat(column(items("/api/v1/fields?status=ACTIVE,DISABLED"), "key")).contains(never);
    }

    @Test
    void settings_returnsPlatformTimeZone() throws Exception {
        String viewer = AuthHttp.loginNewUser(port, "VIEWER");
        assertThat(ok(as(viewer, "GET", "/api/v1/settings", null), 200).path("time_zone").asString())
                .isEqualTo("Asia/Taipei");
    }
}
