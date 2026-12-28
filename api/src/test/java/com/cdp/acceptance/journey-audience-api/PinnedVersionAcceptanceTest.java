package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

/**
 * journeys.md §4.2「固定版本」、spec 07「V18」（D-056）：旅程固定送審當下的受眾版本（含間接引用）。
 */
class PinnedVersionAcceptanceTest extends AudienceJourneyBase {

    private String event() throws Exception {
        String ev = "evt_pin_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        return ev;
    }

    private Map<String, Object> city(String value) throws Exception {
        DictionarySetup.enableProfileField(port, "city");
        return audienceDef(attr("city", "EQ", value));
    }

    /** 送一筆事件，回傳條件旅程停在哪個結束節點。 */
    private String endFor(String event, String journey, Object... attributes) throws Exception {
        String p = person(attributes);
        send(event, p);
        return currentNode(onlyEnrollment(journey, p));
    }

    private Map<String, Integer> pinned(JsonNode view) {
        Map<String, Integer> out = new LinkedHashMap<>();
        for (JsonNode a : view.path("audiences")) {
            out.put(a.path("segment_id").asString(), a.path("version").asInt());
        }
        return out;
    }

    @Test
    void editingAudienceDoesNotAffectLiveJourney_untilResubmitted() throws Exception {
        String seg = audience(city("pin_a1"));
        String ev = event();
        String journey = publish(conditionJourney(ev, segment(seg, true)));

        redefine(seg, city("pin_a2"));

        assertThat(endFor(ev, journey, "city", "pin_a1")).isEqualTo("end_yes");
        assertThat(endFor(ev, journey, "city", "pin_a2")).isEqualTo("end_no");
        assertThat(pinned(version(journey, 1))).containsExactly(Map.entry(seg, 1));

        publishNext(journey, conditionJourney(ev, segment(seg, true)));

        assertThat(endFor(ev, journey, "city", "pin_a1")).isEqualTo("end_no");
        assertThat(endFor(ev, journey, "city", "pin_a2")).isEqualTo("end_yes");
        assertThat(pinned(version(journey, 2))).containsExactly(Map.entry(seg, 2));
        assertThat(pinned(version(journey, 1))).containsExactly(Map.entry(seg, 1));
    }

    @Test
    void entryFilterIsPinnedToo() throws Exception {
        String seg = audience(city("pin_b1"));
        String ev = event();
        String journey = publish(waitJourney(ev, segment(seg, true)));

        redefine(seg, city("pin_b2"));
        String old = person("city", "pin_b1");
        String fresh = person("city", "pin_b2");
        send(ev, old);
        send(ev, fresh);

        assertThat(enrollments(journey, old)).hasSize(1);
        assertThat(enrollments(journey, fresh)).isEmpty();
    }

    @Test
    void approvalUsesTheVersionAtSubmitTime() throws Exception {
        String seg = audience(city("pin_c1"));
        String ev = event();
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, conditionJourney(ev, segment(seg, true)));
        String review = submit(editor, id);

        redefine(seg, city("pin_c2"));
        approve(actor("ADMIN"), id, review);

        assertThat(pinned(version(id, 1))).containsExactly(Map.entry(seg, 1));
        assertThat(endFor(ev, id, "city", "pin_c1")).isEqualTo("end_yes");
        assertThat(endFor(ev, id, "city", "pin_c2")).isEqualTo("end_no");
    }

    @Test
    void indirectReferencesArePinned_andListedOnTheVersion() throws Exception {
        String inner = audience(city("pin_d1"));
        String outer = audience(audienceDef(segment(inner, true)));
        String ev = event();
        String journey = publish(conditionJourney(ev, segment(outer, true)));

        redefine(inner, city("pin_d2"));

        assertThat(endFor(ev, journey, "city", "pin_d1")).isEqualTo("end_yes");
        assertThat(endFor(ev, journey, "city", "pin_d2")).isEqualTo("end_no");
        JsonNode view = version(journey, 1);
        assertThat(pinned(view)).containsOnly(Map.entry(inner, 1), Map.entry(outer, 1));
        for (JsonNode a : view.path("audiences")) {
            assertThat(a.path("name").asString())
                    .isEqualTo(getAudience(a.path("segment_id").asString()).path("name").asString());
        }
    }

    @Test
    void versionWithoutAudience_listsNone_andDeletedAudienceKeepsItsName() throws Exception {
        String seg = audience(city("pin_e1"));
        String name = getAudience(seg).path("name").asString();
        String ev = event();
        String journey = publish(conditionJourney(ev, segment(seg, true)));
        publishNext(journey, waitJourney(ev, null));
        assertThat(version(journey, 2).path("audiences").isArray()).isTrue();
        assertThat(version(journey, 2).path("audiences")).isEmpty();

        assertThat(key("DELETE", "/api/v1/audiences/" + seg, null).status()).isEqualTo(204);

        assertThat(version(journey, 1).path("audiences").get(0).path("name").asString()).isEqualTo(name);
    }

    @Test
    void adminKeyCreate_pinsAtCreation() throws Exception {
        String seg = audience(city("pin_f1"));
        String ev = event();
        String journey = ok(key("POST", "/api/v1/journeys", waitJourney(ev, segment(seg, true))), 201)
                .path("journey_id")
                .asString();

        redefine(seg, city("pin_f2"));
        String old = person("city", "pin_f1");
        String fresh = person("city", "pin_f2");
        send(ev, old);
        send(ev, fresh);

        assertThat(enrollments(journey, old)).hasSize(1);
        assertThat(enrollments(journey, fresh)).isEmpty();
    }

    // ---------- 固定舊版本，欄位之後改型別 ----------

    /**
     * 舊版本的條件值不合欄位現在的型別 = 不成立：放在條件 → no；包在 NOT → yes；放在排除 → 誰都不排除。旅程進度正常結束。
     */
    private void assertOldVersionSurvivesTypeChange(
            String fieldType, String operator, Object value, String newType, Object data) throws Exception {
        String field = newProfileField(fieldType);
        DictionarySetup.enableProfileField(port, "city");
        Map<String, Object> leaf = attr(field, operator, value);
        String direct = audience(audienceDef(leaf));
        String negated = audience(audienceDef(group("NOT", leaf)));
        String excludedOne = audience(audienceDef(leaf));
        String excluding = audience(audienceDef(attr("city", "EQ", "type_" + field), excludedOne));
        String evDirect = event();
        String evNot = event();
        String evExclude = event();
        String directJourney = publish(conditionJourney(evDirect, segment(direct, true)));
        String notJourney = publish(conditionJourney(evNot, segment(negated, true)));
        String excludeJourney = publish(conditionJourney(evExclude, segment(excluding, true)));

        // 最新版本改成不用這個欄位，型別才改得動
        for (String seg : List.of(direct, negated, excludedOne)) {
            redefine(seg, audienceDef(attr("city", "EQ", "unused")));
        }
        JsonNode def = null;
        for (JsonNode f : ok(key("GET", "/api/v1/fields?scope=PROFILE", null), 200).path("items")) {
            if (field.equals(f.path("key").asString())) def = f;
        }
        assertThat(def).isNotNull();
        // 旅程固定的版本還在用：API 擋下（fields.md §4）。改資料庫模擬型別已變，確認引擎仍安全
        assertProblem(
                key("PATCH", "/api/v1/fields/" + def.path("field_id").asString(), obj("data_type", newType)),
                409,
                "FIELD_IN_USE");
        assertThat(jdbc.update(
                        "update field_definition set data_type = ? where field_id = ?",
                        newType,
                        def.path("field_id").asString()))
                .isEqualTo(1);

        Object[] attributes = {field, data, "city", "type_" + field};
        Map<String, String> expected = new LinkedHashMap<>();
        expected.put(evDirect + "|" + directJourney, "end_no");
        expected.put(evNot + "|" + notJourney, "end_yes");
        expected.put(evExclude + "|" + excludeJourney, "end_yes");
        List<String> actual = new ArrayList<>();
        for (var e : expected.entrySet()) {
            String[] k = e.getKey().split("\\|");
            String p = person(attributes);
            send(k[0], p);
            String enrollment = onlyEnrollment(k[1], p);
            actual.add(currentNode(enrollment) + " " + status(enrollment));
        }
        assertThat(actual)
                .as("條件、NOT、排除")
                .containsExactly("end_no COMPLETED", "end_yes COMPLETED", "end_yes COMPLETED");
    }

    @Test
    void oldVersion_stringFieldChangedToNumber() throws Exception {
        assertOldVersionSurvivesTypeChange("STRING", "EQ", "abc", "NUMBER", 5);
    }

    @Test
    void oldVersion_datetimeFieldChangedToDate() throws Exception {
        String today = LocalDate.ofInstant(clock.instant(), ZoneId.of("Asia/Taipei")).toString();
        assertOldVersionSurvivesTypeChange("DATETIME", "WITHIN_LAST", "PT5H", "DATE", today);
    }

    // ---------- 缺固定版本 ----------

    private void removePin(String journey, String segmentId) {
        assertThat(jdbc.update(
                        "update journey_definition set audience_versions = audience_versions - cast(? as text)"
                                + " where journey_id = ? and jsonb_exists(audience_versions, ?)",
                        segmentId,
                        journey,
                        segmentId))
                .as("版本原本應固定了這個受眾")
                .isEqualTo(1);
    }

    @Test
    void missingPin_directOrIndirect_entryFilterNeverFallsBackToLatest() throws Exception {
        String inner = audience(city("pin_g1"));
        String outer = audience(audienceDef(segment(inner, true)));
        for (String removed : List.of(inner, outer)) {
            String ev = event();
            String journey = publish(waitJourney(ev, segment(outer, true)));
            removePin(journey, removed);
            String p = person("city", "pin_g1"); // 最新版本會判定在受眾內

            send(ev, p);

            assertThat(enrollments(journey, p)).as(removed.equals(inner) ? "缺間接" : "缺直接").isEmpty();
        }
    }

    @Test
    void missingIndirectPin_conditionNodeDoesNotContinueWithLatest() throws Exception {
        String inner = audience(city("pin_h1"));
        String outer = audience(audienceDef(segment(inner, true)));
        String ev = event();
        String journey = publish(conditionJourney(ev, segment(outer, true)));
        removePin(journey, inner);
        String p = person("city", "pin_h1");

        send(ev, p);

        for (String enrollment : enrollments(journey, p)) {
            assertThat(currentNode(enrollment)).isEqualTo("cond_1");
            assertThat(status(enrollment)).isNotEqualTo("COMPLETED");
        }
    }
}
