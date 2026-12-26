package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** journeys.md §4.2「送審前人數」、audience.md §1／§2：受眾被草稿或旅程使用時不能刪。 */
class AudienceUsageAcceptanceTest extends AudienceJourneyBase {

    private Map<String, Object> city(String value) throws Exception {
        DictionarySetup.enableProfileField(port, "city");
        return audienceDef(attr("city", "EQ", value));
    }

    private String event() throws Exception {
        String ev = "evt_use_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        return ev;
    }

    private Map<String, Object> audienceSourceJourney(Object segmentId) {
        return DictionaryCheckAcceptanceTest.audienceSourceJourney(obj("segment_id", segmentId), obj());
    }

    private static String countsPath(String journeyId) {
        return "/api/v1/journeys/" + journeyId + "/draft/audience-counts";
    }

    // ---------- 送審前人數 ----------

    @Test
    void draftCounts_listEachAudienceSourceNode_withCurrentMembers() throws Exception {
        // 人數是整個資料庫算的，城市值要是本測試獨有的（同一個資料庫還有別的測試類別的客戶）
        String first = "cnt_" + uniq();
        String second = "cnt_" + uniq();
        String seg = audience(city(first));
        person("city", first);
        person("city", first);
        person("city", second);
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, audienceSourceJourney(seg));

        for (Actor a : List.of(editor, actor("VIEWER"))) {
            JsonNode body = ok(as(a, "GET", countsPath(id), null), 200);
            assertThat(body.path("items")).hasSize(1);
            JsonNode item = body.path("items").get(0);
            assertThat(item.path("node_id").asString()).isEqualTo("asrc_1");
            assertThat(item.path("segment_id").asString()).isEqualTo(seg);
            assertThat(item.path("name").asString()).isEqualTo(getAudience(seg).path("name").asString());
            assertThat(item.path("version").asInt()).isEqualTo(1);
            assertThat(item.path("count").asInt()).isEqualTo(2);
            assertThat(body.path("as_of").asString()).isNotBlank();
        }

        // 還沒送審：用最新版本
        redefine(seg, city(second));
        JsonNode item = ok(as(editor, "GET", countsPath(id), null), 200).path("items").get(0);
        assertThat(item.path("version").asInt()).isEqualTo(2);
        assertThat(item.path("count").asInt()).isEqualTo(1);
    }

    @Test
    void draftCounts_emptyWithoutSourceNode_skipsIncompleteOnes_and404s() throws Exception {
        Actor editor = actor("EDITOR");
        String plain = newDraft(editor, waitJourney(event(), null));
        assertThat(ok(as(editor, "GET", countsPath(plain), null), 200).path("items")).isEmpty();

        String unset = newDraft(editor,
                DictionaryCheckAcceptanceTest.audienceSourceJourney(obj(), obj()));
        assertThat(ok(as(editor, "GET", countsPath(unset), null), 200).path("items")).isEmpty();
        String gone = audience(city("cnt_2"));
        String stale = newDraft(editor, audienceSourceJourney(gone));
        // 草稿使用中不能刪；先把草稿換掉、刪受眾、再存回指向它的草稿（存草稿不擋）
        save(editor, stale, 2, waitJourney(event(), null));
        assertThat(key("DELETE", "/api/v1/audiences/" + gone, null).status()).isEqualTo(204);
        save(editor, stale, 3, audienceSourceJourney(gone));
        assertThat(ok(as(editor, "GET", countsPath(stale), null), 200).path("items")).isEmpty();

        assertProblem(as(editor, "GET", countsPath("01JF0JOURNEY0000000000000Z"), null), 404, "JOURNEY_NOT_FOUND");
        String published = publish(waitJourney(event(), null));
        assertProblem(as(editor, "GET", countsPath(published), null), 404, "DRAFT_NOT_FOUND");
    }

    @Test
    void draftCounts_timeout_is503_andLeavesDraftSubmittable() throws Exception {
        String seg = audience(city("cnt_3"));
        String ev = event();
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, audienceSourceJourney(seg));
        JsonNode before = ok(as(editor, "GET", "/api/v1/journeys/" + id + "/draft", null), 200);

        try (AutoCloseable lock = lockProfiles()) {
            assertProblem(as(editor, "GET", countsPath(id), null), 503, "AUDIENCE_QUERY_TIMEOUT");
        }

        assertThat(ok(as(editor, "GET", "/api/v1/journeys/" + id + "/draft", null), 200)).isEqualTo(before);
        assertThat(ok(key("GET", "/api/v1/journeys/" + id + "/reviews", null), 200).path("items")).isEmpty();
        assertThat(ok(as(editor, "GET", countsPath(id), null), 200).path("items")).hasSize(1);
        save(editor, id, 2, waitJourney(ev, segment(seg, true)));
        approve(actor("ADMIN"), id, submit(editor, id));
    }

    // ---------- 使用中不能刪 ----------

    private JsonNode usage(String segmentId, String journeyId) throws Exception {
        JsonNode a = getAudience(segmentId);
        for (JsonNode j : a.path("used_by").path("journeys")) {
            if (journeyId.equals(j.path("journey_id").asString())) return j;
        }
        return null;
    }

    private void assertInUse(String segmentId, String journeyName) throws Exception {
        Resp r = key("DELETE", "/api/v1/audiences/" + segmentId, null);
        assertProblem(r, 409, "AUDIENCE_IN_USE");
        assertThat(r.json().path("detail").asString()).as("要列出旅程").contains(journeyName);
    }

    @Test
    void usedByDraft_pendingReview_andLiveJourney() throws Exception {
        String seg = audience(city("use_1"));
        Map<String, Object> def = conditionJourney(event(), segment(seg, true));
        String name = (String) def.get("name");
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, def);

        JsonNode u = usage(seg, id);
        assertThat(u).as("草稿").isNotNull();
        assertThat(u.path("name").asString()).isEqualTo(name);
        assertThat(u.path("version").isNull()).isTrue();
        assertThat(u.path("segment_version").isNull()).isTrue();
        assertThat(getAudience(seg).path("used_by_count").path("journeys").asInt()).isEqualTo(1);
        assertInUse(seg, name);

        String review = submit(editor, id);
        redefine(seg, city("use_1b"));
        assertThat(usage(seg, id).path("segment_version").asInt()).as("送審中 = 送審時固定的版本").isEqualTo(1);
        assertInUse(seg, name);

        approve(actor("ADMIN"), id, review);
        u = usage(seg, id);
        assertThat(u.path("version").asInt()).isEqualTo(1);
        assertThat(u.path("segment_version").asInt()).isEqualTo(1);
        assertInUse(seg, name);

        ok(as(editor, "POST", "/api/v1/journeys/" + id + "/stop", obj("reason", "停")), 200);
        assertThat(usage(seg, id)).as("停止的旅程不算").isNull();
        assertThat(key("DELETE", "/api/v1/audiences/" + seg, null).status()).isEqualTo(204);
    }

    @Test
    void usedIndirectly_orByEntryFilter_isListed() throws Exception {
        String inner = audience(city("use_2"));
        String outer = audience(audienceDef(segment(inner, true)));
        Map<String, Object> def = waitJourney(event(), segment(outer, true));
        String journey = publish(def);

        assertThat(usage(outer, journey)).isNotNull();
        JsonNode u = usage(inner, journey);
        assertThat(u).as("間接使用").isNotNull();
        assertThat(u.path("segment_version").asInt()).isEqualTo(1);
    }

    @Test
    void onlyLatestLiveVersionCounts_andDeletedDraftsDoNot() throws Exception {
        String seg = audience(city("use_3"));
        String ev = event();
        String journey = publish(waitJourney(ev, segment(seg, true)));
        publishNext(journey, waitJourney(ev, null));
        Actor editor = actor("EDITOR");
        String draft = newDraft(editor, waitJourney(ev, segment(seg, true)));
        assertThat(usage(seg, journey)).isNull();
        assertThat(usage(seg, draft)).isNotNull();

        assertThat(as(editor, "DELETE", "/api/v1/journeys/" + draft, null).status()).isEqualTo(204);

        assertThat(key("DELETE", "/api/v1/audiences/" + seg, null).status()).isEqualTo(204);
    }

    @Test
    void submitAfterAudienceDeleted_isRejected() throws Exception {
        String seg = audience(city("use_4"));
        String ev = event();
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, waitJourney(ev, null));
        assertThat(key("DELETE", "/api/v1/audiences/" + seg, null).status()).isEqualTo(204);
        save(editor, id, 2, waitJourney(ev, segment(seg, true)));

        assertProblem(submitRaw(editor, id), 400, "VALIDATION_FAILED");
    }

    @Test
    void publishAndDeleteAtTheSameTime_neverBothSucceed() throws Exception {
        for (int i = 0; i < 6; i++) {
            String seg = audience(city("race_" + i));
            String ev = event();
            Actor editor = actor("EDITOR");
            String id = newDraft(editor, waitJourney(ev, segment(seg, true)));
            int revision = revision(editor, id);
            List<Resp> submitted = race(
                    () -> as(editor, "POST", "/api/v1/journeys/" + id + "/draft/submit", obj("revision", revision)),
                    () -> key("DELETE", "/api/v1/audiences/" + seg, null));
            assertNotBoth(submitted, "送審與刪除");

            // 金鑰直接建立版本（沒有草稿先擋著刪除）與刪除同時發生
            String other = audience(city("race_key_" + i));
            Map<String, Object> def = waitJourney(ev, segment(other, true));
            assertNotBoth(
                    race(() -> key("POST", "/api/v1/journeys", def),
                            () -> key("DELETE", "/api/v1/audiences/" + other, null)),
                    "建立版本與刪除");
        }
    }

    private static void assertNotBoth(List<Resp> results, String what) {
        Resp create = results.get(0);
        Resp delete = results.get(1);
        assertThat(create.status()).as(what + " " + create.body()).isIn(201, 400, 409);
        assertThat(delete.status()).as(what + " " + delete.body()).isIn(204, 409);
        assertThat(create.status() == 201 && delete.status() == 204).as(what + "不可兩邊都成功").isFalse();
    }

    @SafeVarargs
    private static List<Resp> race(Callable<Resp>... calls) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(calls.length);
        try {
            CyclicBarrier barrier = new CyclicBarrier(calls.length);
            List<Future<Resp>> futures = new ArrayList<>();
            for (Callable<Resp> call : calls) {
                futures.add(pool.submit(() -> {
                    barrier.await();
                    return call.call();
                }));
            }
            List<Resp> out = new ArrayList<>();
            for (Future<Resp> f : futures) out.add(f.get());
            return out;
        } finally {
            pool.shutdown();
        }
    }
}
