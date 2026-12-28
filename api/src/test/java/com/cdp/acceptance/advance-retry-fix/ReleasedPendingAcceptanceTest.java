package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import tools.jackson.databind.JsonNode;

/** 已觸發／已放行、還沒建立的人，與 has_entry_hold、audience-counts（驗收條件 4～7）。門檻 3。 */
@ExtendWith(OutputCaptureExtension.class)
@Timeout(value = 90, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class ReleasedPendingAcceptanceTest extends EntryEngineBase {

    private final List<String[]> triggers = new ArrayList<>();

    @AfterEach
    void dropTriggers() {
        triggers.forEach(this::drop);
        triggers.clear();
    }

    /** 讓這個旅程寫入指定表時失敗。 */
    private String[] failWrites(String table, String journeyId, String sqlState, String message) {
        String name = "qa_arf_" + uniq();
        jdbc.execute("create function " + name + "() returns trigger language plpgsql as $f$ begin"
                + " if new.journey_id = '" + journeyId + "' then raise exception using errcode = '" + sqlState
                + "', message = '" + message + "'; end if; return new; end $f$");
        jdbc.execute("create trigger " + name + " before insert or update on " + table
                + " for each row execute function " + name + "()");
        String[] trigger = {name, table};
        triggers.add(trigger);
        return trigger;
    }

    private String[] failCreations(String journeyId) {
        return failWrites("enrollment_record", journeyId, "P0001", "qa injected failure");
    }

    private void drop(String[] trigger) {
        jdbc.execute("drop trigger if exists " + trigger[0] + " on " + trigger[1]);
    }

    private void retryUntil(BooleanSupplier done) {
        for (int i = 0; i < 10 && !done.getAsBoolean(); i++) {
            clock.advance(Duration.ofDays(1));
            settle();
        }
        assertThat(done.getAsBoolean()).as("恢復後要建得出來").isTrue();
    }

    private String abAudience() throws Exception {
        return audience(audienceDef(attr(field, "IN", List.of("a", "b"))));
    }

    private List<String> people(String value, int n) throws Exception {
        List<String> ids = new ArrayList<>();
        for (int i = 0; i < n; i++) ids.add(person(field, value));
        return ids;
    }

    private String releaseAll(String journeyId, int waiting) throws Exception {
        String holdId = onlyHold(journeyId).path("hold_id").asString();
        release(actor("ADMIN"), holdId, waiting);
        settle();
        return holdId;
    }

    private void assertVersion2Once(String journeyId, List<String> profileIds) throws Exception {
        assertEnrolledOnce(journeyId, profileIds);
        assertThat(count(journeyId)).isEqualTo(profileIds.size());
        for (String p : profileIds) {
            assertThat(enrollment(onlyEnrollment(journeyId, p)).path("journey_version").asInt())
                    .as("綁新版本").isEqualTo(2);
        }
    }

    // ---------- 放行後建立失敗、又發新版 ----------

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void releasedPeople_surviveANewVersionWithAChangedAudience(boolean otherSegment) throws Exception {
        String seg = abAudience();
        String journey = publishEntry(entryJourney(seg));
        List<String> all = new ArrayList<>(people("a", 2));
        all.addAll(people("b", 2)); // b 不在新受眾內
        scan();
        String[] trigger = failCreations(journey);
        releaseAll(journey, 4);
        assertThat(count(journey)).isZero();

        String next = seg;
        if (otherSegment) {
            next = audience(audienceDef(attr(field, "EQ", "a")));
        } else {
            redefine(seg, audienceDef(attr(field, "EQ", "a")));
        }
        publishNext(journey, entryJourney(next));
        settle();
        drop(trigger);
        retryUntil(() -> count(journey) >= 4);

        assertVersion2Once(journey, all);
        scan();
        scan();
        assertThat(count(journey)).as("在新受眾內的不再因這次發佈觸發").isEqualTo(4);
    }

    @Test
    void triggeredButNotReleasedOnes_alsoSurviveANewVersion() throws Exception {
        String seg = abAudience();
        String journey = publishEntry(entryJourney(seg));
        String[] trigger = failCreations(journey);
        List<String> all = new ArrayList<>(people("a", 1));
        all.addAll(people("b", 1));
        scan();
        assertThat(count(journey)).isZero();

        redefine(seg, audienceDef(attr(field, "EQ", "a")));
        publishNext(journey, entryJourney(seg));
        drop(trigger);
        retryUntil(() -> count(journey) >= 2);

        assertVersion2Once(journey, all);
    }

    @ParameterizedTest
    @ValueSource(strings = {"remove", "stop"})
    void releasedPeople_areDropped_whenTheEntryIsRemovedOrTheJourneyStopped(String how) throws Exception {
        String seg = abAudience();
        String journey = publishEntry(entryJourney(seg));
        people("a", 4);
        scan();
        String[] trigger = failCreations(journey);
        releaseAll(journey, 4);

        if ("remove".equals(how)) {
            String ev = "evt_rm_" + uniq();
            DictionarySetup.enableEvent(port, ev);
            publishNext(journey, waitJourney(ev, null));
        } else {
            stop(journey);
        }
        drop(trigger);
        for (int i = 0; i < 3; i++) {
            clock.advance(Duration.ofDays(1));
            settle();
        }

        assertThat(count(journey)).isZero();
    }

    // ---------- audience-counts ----------

    private Map<String, Integer> counts(Actor editor, String journeyId) throws Exception {
        JsonNode body = ok(as(editor, "GET", "/api/v1/journeys/" + journeyId + "/draft/audience-counts", null), 200);
        Map<String, Integer> byNode = new java.util.HashMap<>();
        for (JsonNode item : body.path("items")) {
            byNode.put(item.path("node_id").asString(), item.path("count").asInt());
        }
        return byNode;
    }

    @Test
    void audienceCounts_includeThoseWaitingForRelease_butNotThoseReleasedAndNotYetCreated() throws Exception {
        String seg = abAudience();
        people("a", 2); // 發佈時已在受眾內
        String journey = publishEntry(entryJourney(seg));
        List<String> fresh = people("b", 4);
        scan();
        Actor editor = actor("EDITOR");
        int revision = save(editor, journey, 0, entryJourney(seg));
        assertThat(counts(editor, journey)).as("等待放行的照算").containsEntry("asrc_1", 6);

        String[] trigger = failCreations(journey);
        releaseAll(journey, 4);
        assertThat(counts(editor, journey)).as("已放行還沒建立的會進入，不算").containsEntry("asrc_1", 2);

        leave(fresh.get(0)); // 離開後仍會建立；不可被扣兩次
        assertThat(counts(editor, journey)).containsEntry("asrc_1", 2);

        // 「這個入口」：同一受眾的另一個新入口照算全部
        save(editor, journey, revision, def(obj(),
                node("start", "StartNode", obj(), obj("next", List.of("asrc_1", "asrc_2"))),
                entry("asrc_1", seg, "wait_1"), entry("asrc_2", seg, "wait_1"), waitNode(), end("end_1")));
        assertThat(counts(editor, journey)).containsEntry("asrc_1", 2).containsEntry("asrc_2", 5);

        drop(trigger);
        retryUntil(() -> count(journey) >= 4);
        assertThat(counts(editor, journey)).as("建立完就是一般的已在受眾內").containsEntry("asrc_1", 5);
    }

    @Test
    void audienceCounts_excludeTriggeredButNotYetCreated() throws Exception {
        String seg = abAudience();
        people("a", 2);
        String journey = publishEntry(entryJourney(seg));
        failCreations(journey);
        people("b", 2);
        scan();
        assertThat(count(journey)).isZero();
        Actor editor = actor("EDITOR");
        save(editor, journey, 0, entryJourney(seg));

        assertThat(counts(editor, journey)).containsEntry("asrc_1", 2);
    }

    // ---------- has_entry_hold ----------

    private void assertHasHold(List<Actor> actors, String journeyId, String name, boolean expected) throws Exception {
        for (Actor a : actors) {
            JsonNode page = ok(as(a, "GET", "/api/v1/journeys?limit=100&q=" + name, null), 200);
            JsonNode item = null;
            for (JsonNode j : page.path("items")) {
                if (journeyId.equals(j.path("journey_id").asString())) item = j;
            }
            assertThat(item).as("列表要有這個旅程 " + page).isNotNull();
            assertThat(item.path("has_entry_hold").isBoolean()).as("JourneySummary.has_entry_hold " + item).isTrue();
            assertThat(item.path("has_entry_hold").asBoolean()).as("列表").isEqualTo(expected);
            assertThat(hasEntryHold(a, journeyId)).as("明細").isEqualTo(expected);
        }
    }

    /** 旅程名稱換成不需 URL 編碼的，列表用 q 篩選。 */
    private static Map<String, Object> named(Map<String, Object> definition, String name) {
        definition.put("name", name);
        return definition;
    }

    @Test
    void hasEntryHold_isTheSameInListAndDetail_forAllRoles() throws Exception {
        List<Actor> actors = List.of(actor("VIEWER"), actor("EDITOR"), actor("ADMIN"));
        String seg = abAudience();
        String name = "hold-" + uniq();
        String journey = publishEntry(named(entryJourney(seg), name));
        String draftName = "draft-" + uniq();
        String draft = newDraft(actor("EDITOR"), named(entryJourney(seg), draftName));
        assertHasHold(actors, journey, name, false);
        assertHasHold(actors, draft, draftName, false);

        people("a", 4);
        scan();
        assertHasHold(actors, journey, name, true);
        releaseAll(journey, 4);
        assertHasHold(actors, journey, name, false);

        people("a", 4);
        scan();
        assertHasHold(actors, journey, name, true);
        String open = holds("?journey_id=" + journey).path("items").get(0).path("hold_id").asString();
        skip(actor("ADMIN"), open, 4);
        assertHasHold(actors, journey, name, false);

        people("a", 4);
        scan();
        assertHasHold(actors, journey, name, true);
        stop(journey);
        assertHasHold(actors, journey, name, false);
    }

    // ---------- log ----------

    @Test
    void entryLoopLogs_haveTheSqlState_butNotTheMessage(CapturedOutput output) throws Exception {
        String secret = "SECRET-" + uniq();
        String seg = abAudience();
        String journey = publishEntry(entryJourney(seg));
        people("a", 1);

        String[] scanFails = failWrites("audience_watch_member", journey, "22P02", secret);
        scan();
        drop(scanFails);
        String[] createFails = failWrites("enrollment_record", journey, "23514", secret);
        scan();
        drop(createFails);
        retryUntil(() -> count(journey) >= 1);

        assertThat(output.getAll()).doesNotContain(secret).contains("22P02").contains("23514");
    }
}
