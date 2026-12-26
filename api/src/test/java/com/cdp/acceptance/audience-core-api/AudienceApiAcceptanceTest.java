package com.cdp.acceptance.audiencecoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** audience.md §1、§2：建立、讀取、修改與版本、列表、刪除、角色。 */
class AudienceApiAcceptanceTest extends AudienceBase {

    private static final Map<String, Object> SIMPLE = def(attr("city", "EQ", "台北"));

    @Test
    void createReturnsFullAudience() throws Exception {
        JsonNode a = create("台北客", SIMPLE);
        String id = a.path("segment_id").asString();
        assertThat(id).isNotBlank();
        assertThat(a.path("name").asString()).isEqualTo("台北客");
        assertThat(a.path("description").isNull()).isTrue();
        assertThat(a.path("version").asInt()).isEqualTo(1);
        assertThat(a.path("created_by").isNull()).isTrue();
        assertThat(a.path("updated_by").isNull()).isTrue();
        assertThat(Instant.parse(a.path("created_at").asString())).isEqualTo(NOW);
        assertThat(Instant.parse(a.path("updated_at").asString())).isEqualTo(NOW);
        assertThat(a.path("definition").path("tree").path("field").asString()).isEqualTo("city");
        assertThat(a.path("definition").path("tree").path("value").asString()).isEqualTo("台北");
        assertThat(a.path("references").isArray()).isTrue();
        assertThat(a.path("references").size()).isZero();
        assertThat(a.path("used_by").path("audiences").size()).isZero();
        assertThat(a.path("used_by").path("journeys").isArray()).isTrue();
        assertThat(a.path("used_by").path("journeys").size()).isZero();
        assertThat(a.path("used_by_count").path("audiences").asInt()).isZero();
        assertThat(a.path("used_by_count").path("journeys").asInt()).isZero();
        assertThat(get(id)).isEqualTo(a);
    }

    @Test
    void versionIncrementsOnlyWhenDefinitionChanges() throws Exception {
        String id = create("版本", SIMPLE).path("segment_id").asString();
        clock.set(NOW.plusSeconds(60));

        JsonNode renamed = ok(key("PUT", "/api/v1/audiences/" + id,
                obj("version", 1, "name", "版本二", "description", "說明", "definition", SIMPLE)), 200);
        assertThat(renamed.path("version").asInt()).isEqualTo(1);
        assertThat(renamed.path("name").asString()).isEqualTo("版本二");
        assertThat(renamed.path("description").asString()).isEqualTo("說明");
        assertThat(Instant.parse(renamed.path("updated_at").asString())).isEqualTo(NOW.plusSeconds(60));
        assertThat(Instant.parse(renamed.path("created_at").asString())).isEqualTo(NOW);

        clock.set(NOW.plusSeconds(120));
        Map<String, Object> changed = def(attr("city", "EQ", "高雄"));
        JsonNode v2 = ok(update(id, 1, "版本二", changed), 200);
        assertThat(v2.path("version").asInt()).isEqualTo(2);
        assertThat(v2.path("definition").path("tree").path("value").asString()).isEqualTo("高雄");

        assertProblem(update(id, 1, "版本三", SIMPLE), 409, "AUDIENCE_CONFLICT");
        assertThat(get(id).path("name").asString()).isEqualTo("版本二");

        JsonNode v1 = ok(key("GET", "/api/v1/audiences/" + id + "/versions/1", null), 200);
        assertThat(v1.path("segment_id").asString()).isEqualTo(id);
        assertThat(v1.path("name").asString()).isNotBlank();
        assertThat(v1.path("version").asInt()).isEqualTo(1);
        assertThat(v1.path("definition").path("tree").path("value").asString()).isEqualTo("台北");
        assertThat(Instant.parse(v1.path("created_at").asString())).isEqualTo(NOW);
        assertThat(v1.has("created_by")).isTrue();
        assertThat(ok(key("GET", "/api/v1/audiences/" + id + "/versions/2", null), 200)
                .path("definition").path("tree").path("value").asString()).isEqualTo("高雄");
        assertProblem(key("GET", "/api/v1/audiences/" + id + "/versions/3", null), 404, "AUDIENCE_NOT_FOUND");
    }

    @Test
    void unknownIdIsNotFoundEverywhere() throws Exception {
        assertGone("01JF0SEGMENT00000000000ZZ");
    }

    @Test
    void deletedAudienceIsNotFoundEverywhere() throws Exception {
        String id = createId(SIMPLE);
        assertThat(key("DELETE", "/api/v1/audiences/" + id, null).status()).isEqualTo(204);
        assertGone(id);
        assertThat(ok(key("GET", "/api/v1/audiences", null), 200).path("items").size()).isZero();
        assertInvalid("deleted ref", def(segment(id, true)), "definition.tree");
    }

    private void assertGone(String id) throws Exception {
        String base = "/api/v1/audiences/" + id;
        for (String path : List.of(base, base + "/versions/1", base + "/estimate", base + "/sample")) {
            assertProblem(key("GET", path, null), 404, "AUDIENCE_NOT_FOUND");
        }
        assertProblem(update(id, 1, audienceName(), SIMPLE), 404, "AUDIENCE_NOT_FOUND");
        assertProblem(key("DELETE", base, null), 404, "AUDIENCE_NOT_FOUND");
    }

    @Test
    void listSearchesSortsAndPages() throws Exception {
        List<String> ids = new ArrayList<>();
        String[] names = {"Alpha 客群", "beta 客群", "ALPHABET", "gamma"};
        for (int i = 0; i < names.length; i++) {
            clock.set(NOW.plusSeconds(i));
            ids.add(create(names[i], SIMPLE).path("segment_id").asString());
        }
        clock.set(NOW.plusSeconds(100));
        ok(update(ids.get(0), 1, names[0], def(attr("city", "EQ", "高雄"))), 200);

        JsonNode all = ok(key("GET", "/api/v1/audiences", null), 200);
        assertThat(ids(all)).containsExactly(ids.get(0), ids.get(3), ids.get(2), ids.get(1));
        assertThat(all.path("next_cursor").isNull()).isTrue();
        JsonNode first = all.path("items").get(0);
        assertThat(first.path("version").asInt()).isEqualTo(2);
        assertThat(first.path("definition").path("tree").path("value").asString()).isEqualTo("高雄");
        assertThat(first.has("used_by_count")).isTrue();
        assertThat(first.has("references")).isTrue();
        assertThat(first.has("count")).as("列表不帶人數").isFalse();

        assertThat(ids(ok(key("GET", "/api/v1/audiences?q=alpha", null), 200)))
                .containsExactly(ids.get(0), ids.get(2));
        assertThat(ids(ok(key("GET", "/api/v1/audiences?q=" + URLEncoder.encode("客群", StandardCharsets.UTF_8),
                null), 200))).containsExactly(ids.get(0), ids.get(1));
        assertThat(ids(ok(key("GET", "/api/v1/audiences?q=%25", null), 200))).isEmpty();

        List<String> paged = new ArrayList<>();
        String cursor = null;
        for (int i = 0; i < 5; i++) {
            JsonNode page = ok(key("GET", "/api/v1/audiences?limit=2" + (cursor == null ? "" : "&cursor=" + cursor),
                    null), 200);
            paged.addAll(ids(page));
            if (page.path("next_cursor").isNull()) break;
            cursor = page.path("next_cursor").asString();
        }
        assertThat(paged).containsExactly(ids.get(0), ids.get(3), ids.get(2), ids.get(1));

        for (String bad : List.of("limit=0", "limit=101", "cursor=%21%21")) {
            assertProblem(key("GET", "/api/v1/audiences?" + bad, null), 400, "VALIDATION_FAILED");
        }
        ok(key("GET", "/api/v1/audiences?limit=100", null), 200);
    }

    @Test
    void sessionUsersAreRecordedAndViewerIsReadOnly() throws Exception {
        String editor = AuthHttp.loginNewUser(port, "EDITOR");
        String viewer = AuthHttp.loginNewUser(port, "VIEWER");
        // /auth/me 每次輪替 CSRF 權杖（auth.md §1.1），要收下新 cookie 才能繼續寫入
        Resp me = as(editor, "GET", "/api/v1/auth/me", null);
        String editorId = ok(me, 200).path("user_id").asString();
        editor = AuthHttp.merge(editor, me);

        JsonNode a = ok(as(editor, "POST", "/api/v1/audiences", audienceBody("編輯者的", SIMPLE)), 201);
        String id = a.path("segment_id").asString();
        assertThat(a.path("created_by").path("user_id").asString()).isEqualTo(editorId);
        assertThat(a.path("updated_by").path("user_id").asString()).isEqualTo(editorId);
        assertThat(a.path("updated_by").path("display_name").asString()).isNotBlank();

        for (String path : List.of("", "/" + id, "/" + id + "/versions/1", "/" + id + "/estimate",
                "/" + id + "/sample")) {
            ok(as(viewer, "GET", "/api/v1/audiences" + path, null), 200);
        }
        assertProblem(as(viewer, "POST", "/api/v1/audiences", audienceBody("v", SIMPLE)), 403, "FORBIDDEN");
        assertProblem(as(viewer, "DELETE", "/api/v1/audiences/" + id, null), 403, "FORBIDDEN");

        // 管理金鑰改過之後 updated_by 為 null，created_by 不變
        JsonNode updated = ok(update(id, 1, "金鑰改的", SIMPLE), 200);
        assertThat(updated.path("updated_by").isNull()).isTrue();
        assertThat(updated.path("created_by").path("user_id").asString()).isEqualTo(editorId);

        assertThat(as(editor, "DELETE", "/api/v1/audiences/" + id, null).status()).isEqualTo(204);
        assertThat(jdbc.queryForObject(
                "select deleted_by from audience where segment_id = ?", String.class, id)).isEqualTo(editorId);
    }

    @Test
    void concurrentUpdatesAndDuplicateNames() throws Exception {
        for (int round = 0; round < 5; round++) {
            String id = createId(SIMPLE);
            String suffix = uniq();
            List<Resp> puts = race(
                    () -> update(id, 1, "甲" + suffix, def(attr("city", "EQ", "a"))),
                    () -> update(id, 1, "乙" + suffix, def(attr("city", "EQ", "b"))));
            assertThat(puts.stream().map(Resp::status)).containsExactlyInAnyOrder(200, 409);
            puts.stream().filter(r -> r.status() == 409)
                    .forEach(r -> assertThat(r.code()).isEqualTo("AUDIENCE_CONFLICT"));
            assertThat(get(id).path("version").asInt()).isEqualTo(2);

            String name = audienceName();
            List<Resp> posts = race(
                    () -> key("POST", "/api/v1/audiences", audienceBody(name, SIMPLE)),
                    () -> key("POST", "/api/v1/audiences", audienceBody(name, SIMPLE)));
            assertThat(posts.stream().map(Resp::status)).containsExactlyInAnyOrder(201, 409);
            posts.stream().filter(r -> r.status() == 409)
                    .forEach(r -> assertThat(r.code()).isEqualTo("AUDIENCE_NAME_TAKEN"));
        }
    }

    private static List<String> ids(JsonNode page) {
        List<String> out = new ArrayList<>();
        for (JsonNode n : page.path("items")) out.add(n.path("segment_id").asString());
        return out;
    }

    @Test
    void estimateDoesNotSave() throws Exception {
        String a = person("city", "台北");
        assertThat(estimate(SIMPLE).path("count").asInt()).isEqualTo(1);
        assertThat(sampleIds(sample(SIMPLE))).containsExactly(a);
        assertThat(count("select count(*) from audience")).isZero();
        assertThat(Instant.parse(estimate(SIMPLE).path("as_of").asString())).isEqualTo(NOW);
    }
}
