package com.cdp.acceptance.audiencecoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** audience.md §5：引用受眾、最新版本、循環、展開上限、使用中不能刪。 */
class SegmentReferenceAcceptanceTest extends AudienceBase {

    private static final Map<String, Object> LEAF = def(attr("city", "IS_NOT_NULL"));

    @Test
    void referencesMembershipAndItsNegation() throws Exception {
        String taipei = person("city", "台北");
        String kaohsiung = person("city", "高雄");
        String unknown = person();
        String base = createId(def(attr("city", "EQ", "台北")));

        assertMembers("in", def(segment(base, true)), taipei);
        assertMembers("not in", def(segment(base, false)), kaohsiung, unknown);
        assertMembers("combined", def(and(attr("city", "IS_NOT_NULL"), segment(base, false))), kaohsiung);
    }

    @Test
    void referencesFollowTheLatestContent() throws Exception {
        String taipei = person("city", "台北");
        String kaohsiung = person("city", "高雄");
        String base = createId(def(attr("city", "EQ", "台北")));
        String middle = createId(def(segment(base, true)));
        String top = createId(def(segment(middle, true)));
        String excluding = createId(def(attr("city", "IS_NOT_NULL"), exclude(middle)));
        assertThat(isMember(top, taipei)).isTrue();

        redefine(base, def(attr("city", "EQ", "高雄")));

        for (String id : List.of(middle, top)) {
            assertThat(sampleIds(savedSample(id))).containsExactly(kaohsiung);
            assertThat(isMember(id, kaohsiung)).isTrue();
            assertThat(isMember(id, taipei)).isFalse();
        }
        assertThat(sampleIds(savedSample(excluding))).containsExactly(taipei);
        assertThat(savedEstimate(excluding).path("excluded").asInt()).isEqualTo(1);
        // 引用者自己的版本不因此改變
        assertThat(get(top).path("version").asInt()).isEqualTo(1);
    }

    @Test
    void referencesAndUsedByReflectLatestVersionsOnly() throws Exception {
        String base = create("基礎", LEAF).path("segment_id").asString();
        String viaTree = create("經條件", def(segment(base, false))).path("segment_id").asString();
        String viaExclusion = create("經排除", def(attr("city", "IS_NULL"), exclude(base)))
                .path("segment_id").asString();

        JsonNode b = get(base);
        assertThat(names(b.path("used_by").path("audiences"))).containsExactlyInAnyOrder("經條件", "經排除");
        assertThat(b.path("used_by_count").path("audiences").asInt()).isEqualTo(2);
        assertThat(get(viaExclusion).path("references").get(0).path("segment_id").asString()).isEqualTo(base);
        assertThat(get(viaExclusion).path("references").get(0).path("name").asString()).isEqualTo("基礎");

        assertProblem(key("DELETE", "/api/v1/audiences/" + base, null), 409, "AUDIENCE_IN_USE");
        redefine(viaTree, LEAF);
        assertProblem(key("DELETE", "/api/v1/audiences/" + base, null), 409, "AUDIENCE_IN_USE");
        assertThat(key("DELETE", "/api/v1/audiences/" + viaExclusion, null).status()).isEqualTo(204);
        assertThat(get(base).path("used_by_count").path("audiences").asInt()).isZero();
        assertThat(key("DELETE", "/api/v1/audiences/" + base, null).status()).isEqualTo(204);
        // 舊版本引用過已刪除的受眾不影響引用者
        ok(key("GET", "/api/v1/audiences/" + viaTree, null), 200);
        savedEstimate(viaTree);
    }

    private static List<String> names(JsonNode array) {
        List<String> out = new ArrayList<>();
        for (JsonNode n : array) out.add(n.path("name").asString());
        return out;
    }

    @Test
    void cyclesAreRejected() throws Exception {
        String a = create("甲受眾", LEAF).path("segment_id").asString();
        assertProblem(update(a, 1, "甲受眾", def(segment(a, true))), 409, "AUDIENCE_CYCLE");

        create("乙受眾", def(segment(a, true)));
        String b = jdbc.queryForObject("select segment_id from audience where name = '乙受眾'", String.class);
        String c = create("丙受眾", def(attr("city", "IS_NULL"), exclude(b))).path("segment_id").asString();

        // 甲 → 丙 → 乙 → 甲
        for (Map<String, Object> closing : List.of(def(segment(c, false)), def(attr("city", "IS_NULL"), exclude(c)))) {
            Resp put = update(a, 1, "甲受眾", closing);
            assertProblem(put, 409, "AUDIENCE_CYCLE");
            String detail = put.json().path("detail").asString();
            assertThat(detail).contains("甲受眾", "乙受眾", "丙受眾");

            for (String path : List.of("/api/v1/audiences/estimate", "/api/v1/audiences/sample")) {
                assertProblem(key("POST", path, obj("definition", closing, "segment_id", a)), 409, "AUDIENCE_CYCLE");
            }
        }
        assertThat(get(a).path("version").asInt()).isEqualTo(1);
    }

    @Test
    void twoPeopleReferencingEachOtherAtOnce() throws Exception {
        for (int round = 0; round < 10; round++) {
            String a = createId(LEAF);
            String b = createId(LEAF);
            String nameA = get(a).path("name").asString();
            String nameB = get(b).path("name").asString();
            List<Resp> results = race(
                    () -> update(a, 1, nameA, def(segment(b, true))),
                    () -> update(b, 1, nameB, def(segment(a, true))));
            assertThat(results.stream().map(Resp::status)).as("round %s", round).containsExactlyInAnyOrder(200, 409);
            results.stream().filter(r -> r.status() == 409)
                    .forEach(r -> assertThat(r.code()).isEqualTo("AUDIENCE_CYCLE"));
            savedEstimate(a);
            savedEstimate(b);
        }
    }

    @Test
    void referenceDepthIsLimited() throws Exception {
        String id = createId(LEAF);
        for (int i = 0; i < 4; i++) id = createId(def(segment(id, true)));
        savedEstimate(id);

        // 超過 5 層一定擋下
        Resp last = null;
        for (int i = 0; i < 3; i++) {
            last = key("POST", "/api/v1/audiences", audienceBody(audienceName(), def(segment(id, true))));
            if (last.status() != 201) break;
            id = last.json().path("segment_id").asString();
        }
        assertProblem(last, 400, "VALIDATION_FAILED");
    }

    @Test
    void expandedLeafCountIsLimited() throws Exception {
        Object[] leaves = java.util.Collections.nCopies(50, (Object) attr("city", "IS_NOT_NULL")).toArray();
        String big = createId(def(and(leaves)));
        Object[] three = java.util.Collections.nCopies(3, (Object) segment(big, true)).toArray();
        estimate(def(and(three)));
        Object[] five = java.util.Collections.nCopies(5, (Object) segment(big, true)).toArray();
        assertInvalid("250 expanded leaves", def(and(five)), "definition");
    }
}
