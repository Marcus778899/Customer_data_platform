package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

/**
 * 驗收條件 2：資料進來後自動登記（待確認）→ 沒啟用的選不到、用不了 → 管理員啟用 → 受眾與旅程的下拉選得到、
 * 存得進去、而且真的照它運作。刻意不用 DictionarySetup 新增，走的是既有資料的啟用路徑。
 */
class NewDictionaryItemAcceptanceTest extends AudienceIntegrationBase {

    /** items 裡 name 欄等於 value 的那一筆；沒有回 null。 */
    private JsonNode find(Actor a, String path, String name, String value) throws Exception {
        for (JsonNode n : ok(as(a, "GET", path, null), 200).path("items")) {
            if (value.equals(n.path(name).asString())) return n;
        }
        return null;
    }

    /** 自動登記是背景寫入：輪詢到出現為止。 */
    private JsonNode await(Actor a, String path, String name, String value) throws Exception {
        long deadline = System.currentTimeMillis() + 20_000;
        while (true) {
            JsonNode found = find(a, path, name, value);
            if (found != null) return found;
            assertThat(System.currentTimeMillis()).as("等不到自動登記 " + value).isLessThan(deadline);
            Thread.sleep(200);
        }
    }

    @Test
    void autoRegisteredItemsBecomeSelectableOnlyAfterAdminEnablesThem() throws Exception {
        String visit = "visit_" + uniq();
        String favorite = "fav_" + uniq();
        String fan = person(favorite, "xinyi");
        ingest(visit, fan, "shop", "xinyi");
        dispatchAll();

        Actor editor = actor("EDITOR");
        Actor admin = actor("ADMIN");
        String eventPending = "/api/v1/event-definitions?status=PENDING";
        String propPending = "/api/v1/fields?scope=EVENT&event_name=" + visit + "&status=PENDING";
        await(admin, eventPending, "event_name", visit);
        String shopId = await(admin, propPending, "key", "shop").path("field_id").asString();
        String favoriteId = await(admin, "/api/v1/fields?scope=PROFILE&status=PENDING", "key", favorite)
                .path("field_id")
                .asString();

        // 啟用前：下拉（只列 ACTIVE）沒有、用了會被擋、編輯者不能啟用
        assertThat(find(editor, "/api/v1/event-definitions", "event_name", visit)).isNull();
        assertThat(find(editor, "/api/v1/fields?scope=PROFILE", "key", favorite)).isNull();
        Map<String, Object> audienceBody = obj(
                "name", "常去信義" + uniq(), "description", null,
                "definition", audienceDef(attr(favorite, "EQ", "xinyi")));
        assertProblem(as(editor, "POST", "/api/v1/audiences", audienceBody), 400, "VALIDATION_FAILED");
        String early = newDraft(editor, waitJourney(visit, null));
        JsonNode report = ok(validateRaw(editor, early), 200);
        assertThat(report.path("valid").asBoolean()).as(report.toString()).isFalse();
        assertThat(errorAt(report, "src_1")).as(report.toString()).isNotNull();
        Map<String, Object> enableFavorite = obj(
                "status", "ACTIVE", "display_name", "常去門市" + uniq(), "data_type", "STRING", "sensitivity", "PUBLIC");
        assertProblem(as(editor, "PATCH", "/api/v1/fields/" + favoriteId, enableFavorite), 403, "FORBIDDEN");

        ok(as(admin, "PATCH", "/api/v1/event-definitions/" + visit,
                obj("status", "ACTIVE", "display_name", "到店" + uniq())), 200);
        ok(as(admin, "PATCH", "/api/v1/fields/" + shopId, obj(
                "status", "ACTIVE", "display_name", "門市", "data_type", "STRING", "sensitivity", "PUBLIC")), 200);
        ok(as(admin, "PATCH", "/api/v1/fields/" + favoriteId, enableFavorite), 200);

        assertThat(find(editor, "/api/v1/event-definitions", "event_name", visit)).isNotNull();
        assertThat(find(editor, "/api/v1/fields?scope=EVENT&event_name=" + visit, "key", "shop")).isNotNull();
        assertThat(find(editor, "/api/v1/fields?scope=PROFILE", "key", favorite)).isNotNull();

        String fans = ok(as(editor, "POST", "/api/v1/audiences", audienceBody), 201).path("segment_id").asString();
        assertThat(ok(as(editor, "GET", "/api/v1/audiences/" + fans + "/estimate", null), 200).path("count").asInt())
                .isEqualTo(1);
        Map<String, Object> source = source(visit, "wait_1",
                "event_filter", group("AND", attr("properties.shop", "EQ", "xinyi")),
                "profile_filter", segment(fans, true));
        String journey = publishEntry(def(
                obj(), start("src_1"), source,
                node("wait_1", "WaitDelayNode", obj("duration", "PT1H"), obj("next", "end_1")), end("end_1")));

        String wrongShop = person(favorite, "xinyi");
        String notFan = person(favorite, "daan");
        ingest(visit, fan, "shop", "xinyi");
        ingest(visit, wrongShop, "shop", "daan");
        ingest(visit, notFan, "shop", "xinyi");
        dispatchAll();
        assertThat(enrolled(journey)).containsExactly(fan);
    }
}
