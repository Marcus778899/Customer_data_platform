package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** journeys.md §4.3「大量進入時暫停入口」（D-108），門檻設 3；驗收條件 2。 */
@Timeout(value = 90, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class EntryHoldAcceptanceTest extends EntryEngineBase {

    /** 發佈後讓 n 人進入，造成暫停。 */
    private record Held(String journey, String segment, List<String> people, String holdId) {}

    private Held held(int n, Object... config) throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg, config));
        List<String> people = members(n);
        scan();
        return new Held(journey, seg, people, onlyHold(journey).path("hold_id").asString());
    }

    @Test
    void exactlyThreshold_entersWithoutHold() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        List<String> people = members(3);

        scan();

        assertEnrolledOnce(journey, people);
        assertThat(holdsOf(journey)).isEmpty();
        assertThat(hasEntryHold(actor("VIEWER"), journey)).isFalse();
    }

    @Test
    void overThreshold_holdsEveryone_andReportsTheHold() throws Exception {
        Held h = held(4);
        String heldAt = clock.instant().toString();

        assertThat(count(h.journey())).as("放行前沒有人進旅程").isZero();
        scan();
        assertThat(count(h.journey())).isZero();

        JsonNode hold = getHold(h.holdId());
        assertThat(hold.path("journey_id").asString()).isEqualTo(h.journey());
        assertThat(hold.path("journey_name").asString())
                .isEqualTo(ok(key("GET", "/api/v1/journeys/" + h.journey(), null), 200).path("name").asString());
        assertThat(hold.path("node_id").asString()).isEqualTo("asrc_1");
        assertThat(hold.path("node_name").asString()).isEqualTo("受眾入口 asrc_1");
        assertThat(hold.path("segment_id").asString()).isEqualTo(h.segment());
        assertThat(hold.path("segment_name").asString())
                .isEqualTo(getAudience(h.segment()).path("name").asString());
        assertThat(hold.path("segment_version").asInt()).isEqualTo(1);
        assertThat(hold.path("status").asString()).isEqualTo("OPEN");
        assertThat(hold.path("waiting_count").asInt()).isEqualTo(4);
        assertThat(hold.path("threshold").asInt()).isEqualTo(3);
        assertThat(Instant.parse(hold.path("held_at").asString())).isEqualTo(Instant.parse(heldAt));
        assertThat(Instant.parse(hold.path("updated_at").asString())).isAfterOrEqualTo(Instant.parse(heldAt));
        assertThat(hold.path("resolved_by").isNull()).isTrue();
        assertThat(hold.path("resolved_at").isNull()).isTrue();
        assertThat(hold.path("note").isNull()).isTrue();
        assertThat(hasEntryHold(actor("VIEWER"), h.journey())).isTrue();
        assertThat(hasEntryHold(actor("EDITOR"), h.journey())).isTrue();
    }

    @Test
    void peopleAlreadyInsideAtPublish_doNotCountTowardsThreshold() throws Exception {
        String seg = fieldAudience();
        members(6);
        String journey = publishEntry(entryJourney(seg));
        List<String> fresh = members(3);

        scan();

        assertEnrolledOnce(journey, fresh);
        assertThat(count(journey)).isEqualTo(3);
        assertThat(holdsOf(journey)).isEmpty();
    }

    @Test
    void suppressedReentries_doNotCountTowardsThreshold() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        List<String> old = members(3);
        scan();
        leave(old.toArray(String[]::new));
        scan();

        join(old.toArray(String[]::new));
        List<String> fresh = members(3);
        scan();

        assertEnrolledOnce(journey, fresh);
        assertThat(count(journey)).isEqualTo(6);
        assertThat(holdsOf(journey)).isEmpty();
    }

    @Test
    void duringHold_newcomersJoinAndLeaversDrop_evenDownToZero() throws Exception {
        Held h = held(4);

        String one = member();
        scan();
        assertThat(count(h.journey())).as("暫停期間不論多少都併入").isZero();
        assertThat(getHold(h.holdId()).path("waiting_count").asInt()).isEqualTo(5);

        leave(h.people().get(0), h.people().get(1));
        scan();
        assertThat(getHold(h.holdId()).path("waiting_count").asInt()).isEqualTo(3);

        List<String> many = members(5);
        scan();
        assertThat(getHold(h.holdId()).path("waiting_count").asInt()).isEqualTo(8);
        assertThat(onlyHold(h.journey()).path("hold_id").asString()).as("同一入口只有一筆").isEqualTo(h.holdId());

        List<String> all = new ArrayList<>(h.people());
        all.add(one);
        all.addAll(many);
        leave(all.toArray(String[]::new));
        scan();
        JsonNode hold = getHold(h.holdId());
        assertThat(hold.path("waiting_count").asInt()).isZero();
        assertThat(hold.path("status").asString()).as("歸零也維持暫停").isEqualTo("OPEN");
        assertThat(count(h.journey())).isZero();
    }

    @Test
    void release_enrollsTheWaitingList_andRecordsWhoAndWhen() throws Exception {
        Held h = held(4);
        String left = h.people().get(0);
        leave(left);
        scan();
        Actor admin = actor("ADMIN");
        clock.advance(Duration.ofMinutes(5));
        Instant at = clock.instant();

        JsonNode result = ok(resolveRaw(admin, h.holdId(), "release",
                obj("waiting_count", 4, "note", "確認是匯入的新會員")), 200);

        assertThat(result.path("status").asString()).isEqualTo("RELEASED");
        assertThat(result.path("waiting_count").asInt()).as("回實際人數").isEqualTo(3);
        assertThat(result.path("note").asString()).isEqualTo("確認是匯入的新會員");
        assertThat(result.path("resolved_by").path("user_id").asString()).isNotBlank();
        assertThat(result.path("resolved_by").path("display_name").asString()).isNotBlank();
        assertThat(Instant.parse(result.path("resolved_at").asString())).isEqualTo(at);
        assertThat(hasEntryHold(admin, h.journey())).isFalse();

        settle();
        assertEnrolledOnce(h.journey(), h.people().subList(1, 4));
        assertThat(enrollments(h.journey(), left)).isEmpty();
        settle();
        scan();
        assertThat(count(h.journey())).as("重跑不重複").isEqualTo(3);
        JsonNode kept = getHold(h.holdId());
        assertThat(kept.path("status").asString()).isEqualTo("RELEASED");
        assertThat(kept.path("waiting_count").asInt()).isEqualTo(3);
        String enrollment = onlyEnrollment(h.journey(), h.people().get(1));
        assertThat(enrollment(enrollment).path("trace").get(0).path("evaluated").path("segment_id").asString())
                .isEqualTo(h.segment());
    }

    @Test
    void release_isRefusedWhenMorePeopleThanSeen() throws Exception {
        Held h = held(4);
        String extra = member();
        scan();
        Actor admin = actor("ADMIN");

        assertProblem(resolveRaw(admin, h.holdId(), "release", obj("waiting_count", 4)), 409, "ENTRY_HOLD_CHANGED");
        assertProblem(resolveRaw(admin, h.holdId(), "skip", obj("waiting_count", 4)), 409, "ENTRY_HOLD_CHANGED");
        assertProblem(resolveRaw(admin, h.holdId(), "release", obj("waiting_count", 0)), 409, "ENTRY_HOLD_CHANGED");
        settle();
        assertThat(count(h.journey())).isZero();
        assertThat(getHold(h.holdId()).path("status").asString()).isEqualTo("OPEN");

        release(admin, h.holdId(), 5);
        settle();
        assertThat(count(h.journey())).isEqualTo(5);
        assertThat(enrollments(h.journey(), extra)).hasSize(1);
    }

    @Test
    void releaseWithNobodyWaiting_reopensTheEntry_andThresholdAppliesAgain() throws Exception {
        Held h = held(4);
        leave(h.people().toArray(String[]::new));
        scan();
        Actor admin = actor("ADMIN");

        JsonNode result = release(admin, h.holdId(), 0);
        assertThat(result.path("status").asString()).isEqualTo("RELEASED");
        assertThat(result.path("waiting_count").asInt()).isZero();
        settle();
        assertThat(count(h.journey())).isZero();

        List<String> few = members(2);
        scan();
        assertEnrolledOnce(h.journey(), few);

        members(4);
        scan();
        assertThat(count(h.journey())).isEqualTo(2);
        JsonNode open = holds("?journey_id=" + h.journey()).path("items");
        assertThat(open.size()).isEqualTo(1);
        assertThat(open.get(0).path("hold_id").asString()).isNotEqualTo(h.holdId());
        assertThat(holdsOf(h.journey()).size()).as("舊紀錄保留").isEqualTo(2);
    }

    @Test
    void skip_treatsThemAsInside_andDebounceStartsAtSkip() throws Exception {
        Held h = held(4, "debounce", "PT10H");
        clock.advance(Duration.ofHours(20));
        Actor admin = actor("ADMIN");

        JsonNode result = skip(admin, h.holdId(), 4);
        assertThat(result.path("status").asString()).isEqualTo("SKIPPED");
        assertThat(result.path("waiting_count").asInt()).isEqualTo(4);
        assertThat(result.path("resolved_at").isNull()).isFalse();
        assertThat(result.path("note").isNull()).isTrue();
        assertThat(hasEntryHold(admin, h.journey())).isFalse();
        scan();
        assertThat(count(h.journey())).as("略過的人不進").isZero();

        String a = h.people().get(0);
        String b = h.people().get(1);
        leave(a, b);
        scan();
        join(a);
        scan(); // 略過後約 3 小時
        assertThat(count(h.journey())).as("抑制從略過時起算").isZero();

        clock.advance(Duration.ofHours(8));
        join(b);
        scan(); // 略過後超過 10 小時
        assertThat(enrollments(h.journey(), b)).hasSize(1);
        assertThat(enrollments(h.journey(), a)).isEmpty();
    }

    @Test
    void release_debounceStartsAtRelease() throws Exception {
        Held h = held(4, "debounce", "PT10H");
        clock.advance(Duration.ofHours(20));
        release(actor("ADMIN"), h.holdId(), 4);
        settle();
        String a = h.people().get(0);

        leave(a);
        scan();
        join(a);
        scan();

        assertThat(enrollments(h.journey(), a)).hasSize(1);
    }

    @Test
    void leavingWhileHeld_isNotCountedAsTriggered() throws Exception {
        Held h = held(4);
        String a = h.people().get(0);
        leave(a);
        scan();
        release(actor("ADMIN"), h.holdId(), 3);
        settle();

        join(a);
        scan(); // 距暫停不到一天

        assertThat(enrollments(h.journey(), a)).hasSize(1);
    }

    @Test
    void release_stillAppliesReentrySettings() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourneyWith(obj("reentry", obj("mode", "ONCE")), seg));
        String again = member();
        scan();
        leave(again);
        scan();
        clock.advance(Duration.ofDays(2));
        join(again);
        List<String> fresh = members(4);
        scan();
        JsonNode hold = onlyHold(journey);
        assertThat(hold.path("waiting_count").asInt()).isEqualTo(5);

        release(actor("ADMIN"), hold.path("hold_id").asString(), 5);
        settle();

        assertEnrolledOnce(journey, fresh);
        assertThat(enrollments(journey, again)).hasSize(1);
    }

    @Test
    void otherEntriesOfTheSameJourney_areNotAffected() throws Exception {
        String big = fieldAudience();
        String vipField = newProfileField("STRING");
        String small = audience(audienceDef(attr(vipField, "EQ", "y")));
        String journey = publishEntry(def(obj(),
                node("start", "StartNode", obj(), obj("next", List.of("asrc_1", "asrc_2"))),
                entry("asrc_1", big, "wait_1"),
                entry("asrc_2", small, "wait_1"),
                waitNode(),
                end("end_1")));
        List<String> many = members(4);
        String vip = person(vipField, "y");

        scan();

        assertThat(onlyHold(journey).path("node_id").asString()).isEqualTo("asrc_1");
        assertThat(enrollments(journey, vip)).hasSize(1);
        for (String p : many) assertThat(enrollments(journey, p)).isEmpty();
    }

    @Test
    void onlyAdminsMaySeeOrResolve_adminKeyLeavesNoUser() throws Exception {
        Held h = held(4);
        for (Actor a : List.of(actor("VIEWER"), actor("EDITOR"))) {
            assertProblem(as(a, "GET", "/api/v1/entry-holds", null), 403, "FORBIDDEN");
            assertProblem(as(a, "GET", "/api/v1/entry-holds/" + h.holdId(), null), 403, "FORBIDDEN");
            assertProblem(resolveRaw(a, h.holdId(), "release", obj("waiting_count", 4)), 403, "FORBIDDEN");
            assertProblem(resolveRaw(a, h.holdId(), "skip", obj("waiting_count", 4)), 403, "FORBIDDEN");
        }
        settle();
        assertThat(count(h.journey())).isZero();
        ok(as(actor("ADMIN"), "GET", "/api/v1/entry-holds/" + h.holdId(), null), 200);

        JsonNode result = ok(key("POST", "/api/v1/entry-holds/" + h.holdId() + "/release",
                obj("waiting_count", 4)), 200);
        assertThat(result.path("status").asString()).isEqualTo("RELEASED");
        assertThat(result.path("resolved_by").isNull()).isTrue();
        assertThat(result.path("resolved_at").isNull()).isFalse();
    }

    @Test
    void badRequests_unknownHold_andClosedHold() throws Exception {
        Held h = held(4);
        Actor admin = actor("ADMIN");
        for (String action : List.of("release", "skip")) {
            for (Map<String, Object> body : List.of(
                    obj(),
                    obj("waiting_count", -1),
                    obj("waiting_count", 4, "note", "長".repeat(201)))) {
                assertProblem(resolveRaw(admin, h.holdId(), action, body), 400, "VALIDATION_FAILED");
            }
            assertProblem(resolveRaw(admin, "01JF0H0LD000000000000000ZZ", action, obj("waiting_count", 4)),
                    404, "ENTRY_HOLD_NOT_FOUND");
        }
        assertProblem(key("GET", "/api/v1/entry-holds/01JF0H0LD000000000000000ZZ", null),
                404, "ENTRY_HOLD_NOT_FOUND");
        assertThat(getHold(h.holdId()).path("status").asString()).isEqualTo("OPEN");

        ok(resolveRaw(admin, h.holdId(), "skip", obj("waiting_count", 99, "note", "長".repeat(200))), 200);

        for (String action : List.of("release", "skip")) {
            assertProblem(resolveRaw(admin, h.holdId(), action, obj("waiting_count", 4)), 409, "ENTRY_HOLD_CLOSED");
        }
        settle();
        assertThat(count(h.journey())).isZero();
    }

    @Test
    void list_filtersPagesAndCountsOpenOnes() throws Exception {
        Held older = held(4);
        String otherField = newProfileField("STRING");
        String seg = audience(audienceDef(attr(otherField, "EQ", "y")));
        String newer = publishEntry(entryJourney(seg));
        for (int i = 0; i < 4; i++) person(otherField, "y");
        scan();
        String newerHold = onlyHold(newer).path("hold_id").asString();

        JsonNode all = holds("");
        assertThat(all.path("open_count").asInt()).isEqualTo(2);
        assertThat(all.path("items").size()).isEqualTo(2);
        assertThat(all.path("items").get(0).path("hold_id").asString()).as("新到舊").isEqualTo(newerHold);
        assertThat(all.path("items").get(1).path("hold_id").asString()).isEqualTo(older.holdId());

        JsonNode page = holds("?limit=1");
        assertThat(page.path("items").size()).isEqualTo(1);
        JsonNode next = holds("?limit=1&cursor=" + page.path("next_cursor").asString());
        assertThat(next.path("items").get(0).path("hold_id").asString()).isEqualTo(older.holdId());
        assertThat(next.path("next_cursor").isNull()).isTrue();

        skip(actor("ADMIN"), newerHold, 4);
        JsonNode open = holds("");
        assertThat(open.path("items").size()).as("預設只列 OPEN").isEqualTo(1);
        assertThat(open.path("open_count").asInt()).isEqualTo(1);
        JsonNode skipped = holds("?status=SKIPPED&journey_id=" + newer);
        assertThat(skipped.path("items").size()).isEqualTo(1);
        assertThat(skipped.path("open_count").asInt()).as("不受篩選影響").isEqualTo(1);

        for (String bad : List.of("?status=NOPE", "?limit=0", "?limit=101")) {
            Resp r = key("GET", "/api/v1/entry-holds" + bad, null);
            assertThat(r.status()).as(bad + " " + r.body()).isEqualTo(400);
        }
    }
}
