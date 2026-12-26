package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import tools.jackson.databind.JsonNode;

/** journeys.md §4.2 第 5、6 條、固定版本、§4.3「發新版」「停止旅程」「cancelled_holds」；驗收條件 3、5。 */
@Timeout(value = 90, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class EntryHoldVersionAcceptanceTest extends EntryEngineBase {

    private String vipAudience() throws Exception {
        return audience(audienceDef(attr(field, "EQ", "vip")));
    }

    private static Map<String, Object> withoutEntry(String event) {
        return waitJourney(event, null);
    }

    private String event() throws Exception {
        String ev = "evt_ver_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        return ev;
    }

    private void assertCancelled(String holdId, int waiting, String note) throws Exception {
        JsonNode hold = getHold(holdId);
        assertThat(hold.path("status").asString()).isEqualTo("CANCELLED");
        assertThat(hold.path("waiting_count").asInt()).isEqualTo(waiting);
        assertThat(hold.path("note").asString()).isEqualTo(note);
        assertThat(hold.path("resolved_by").isNull()).isTrue();
        assertThat(Instant.parse(hold.path("resolved_at").asString())).isEqualTo(clock.instant());
        assertProblem(resolveRaw(actor("ADMIN"), holdId, "release", obj("waiting_count", waiting)),
                409, "ENTRY_HOLD_CLOSED");
    }

    // ---------- 固定版本 ----------

    @Test
    void editingAudienceAfterApproval_doesNotChangeWhoEnters() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));

        redefine(seg, audienceDef(attr(field, "EQ", "vip")));
        String old = member();
        String latest = person(field, "vip");
        scan();

        assertThat(enrollments(journey, old)).hasSize(1);
        assertThat(enrollments(journey, latest)).isEmpty();
    }

    @Test
    void alreadyInsideAndRecompute_useTheVersionAtSubmit_includingIndirectOnes() throws Exception {
        String inner = fieldAudience();
        String outer = audience(audienceDef(segment(inner, true)));
        String insideOld = member();
        String insideNew = person(field, "vip");
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, entryJourney(outer));
        String review = submit(editor, id);
        redefine(inner, audienceDef(attr(field, "EQ", "vip")));
        JsonNode counts = ok(as(editor, "GET", "/api/v1/journeys/" + id + "/draft/audience-counts", null), 200);
        assertThat(counts.path("items").get(0).path("count").asInt()).as("送審中用固定版本").isEqualTo(1);

        approve(actor("ADMIN"), id, review);
        try {
            String fresh = member();
            String vip = person(field, "vip");
            scan();

            assertThat(enrollments(id, fresh)).hasSize(1);
            assertThat(enrollments(id, vip)).isEmpty();
            assertThat(enrollments(id, insideOld)).isEmpty();
            assertThat(enrollments(id, insideNew)).isEmpty();
        } finally {
            stop(id);
        }
    }

    // ---------- 發新版 ----------

    @Test
    void newVersionWithSameEntry_continues() throws Exception {
        String seg = fieldAudience();
        String insideAtFirst = member();
        String journey = publishEntry(entryJourney(seg));
        String between = member(); // 上次重算後、核准新版前才進入

        publishNext(journey, entryJourney(seg));
        scan();

        assertThat(enrollments(journey, between)).as("延續：不重新記已在內").hasSize(1);
        assertThat(enrollments(journey, insideAtFirst)).isEmpty();
        assertThat(enrollment(onlyEnrollment(journey, between)).path("journey_version").asInt()).isEqualTo(2);
    }

    @Test
    void newAudienceVersionOrNewSegment_startsOverFromWhoIsInsideNow() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        redefine(seg, audienceDef(attr(field, "IN", List.of("in", "gold"))));
        String insideAtSecond = person(field, "gold");

        publishNext(journey, entryJourney(seg));
        String after = person(field, "gold");
        scan();

        assertThat(enrollments(journey, insideAtSecond)).isEmpty();
        assertThat(enrollments(journey, after)).hasSize(1);

        String vip = vipAudience();
        String insideAtThird = person(field, "vip");
        publishNext(journey, entryJourney(vip));
        String last = person(field, "vip");
        String oldSegmentOnly = member();
        scan();

        assertThat(enrollments(journey, insideAtThird)).isEmpty();
        assertThat(enrollments(journey, oldSegmentOnly)).isEmpty();
        assertThat(enrollments(journey, last)).hasSize(1);
    }

    @Test
    void sameEntry_keepsTheHold_andReleaseBindsTheLatestVersion() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        List<String> people = members(4);
        scan();
        String holdId = onlyHold(journey).path("hold_id").asString();

        publishNext(journey, entryJourney(seg));
        scan();
        JsonNode hold = onlyHold(journey);
        assertThat(hold.path("hold_id").asString()).isEqualTo(holdId);
        assertThat(hold.path("status").asString()).isEqualTo("OPEN");
        assertThat(hold.path("waiting_count").asInt()).isEqualTo(4);

        release(actor("ADMIN"), holdId, 4);
        settle();

        assertEnrolledOnce(journey, people);
        assertThat(enrollment(onlyEnrollment(journey, people.get(0))).path("journey_version").asInt())
                .isEqualTo(2);
    }

    @Test
    void changedAudience_cancelsTheHold_andThosePeopleStayOut() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        List<String> people = members(4);
        scan();
        String holdId = onlyHold(journey).path("hold_id").asString();
        redefine(seg, audienceDef(attr(field, "IN", List.of("in"))));

        publishNext(journey, entryJourney(seg));

        assertCancelled(holdId, 4, CHANGED_NOTE);
        assertThat(hasEntryHold(actor("VIEWER"), journey)).isFalse();
        scan();
        assertThat(count(journey)).isZero();
        String after = member();
        scan();
        assertThat(enrollments(journey, after)).hasSize(1);
        for (String p : people) assertThat(enrollments(journey, p)).isEmpty();
    }

    @Test
    void removedEntry_cancelsTheHold_andStopsRecomputing() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        members(4);
        scan();
        String holdId = onlyHold(journey).path("hold_id").asString();
        String nodeName = onlyHold(journey).path("node_name").asString();

        publishNext(journey, withoutEntry(event()));

        assertCancelled(holdId, 4, REMOVED_NOTE);
        assertThat(getHold(holdId).path("node_name").asString()).as("節點已移除：暫停當時的名稱").isEqualTo(nodeName);
        members(2);
        scan();
        scan();
        assertThat(count(journey)).isZero();
        assertThat(holdsOf(journey).size()).isEqualTo(1);
    }

    @Test
    void stop_cancelsTheHold_andNothingIsRecomputed() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        members(4);
        scan();
        String holdId = onlyHold(journey).path("hold_id").asString();

        stop(journey);

        assertCancelled(holdId, 4, STOPPED_NOTE);
        assertThat(hasEntryHold(actor("VIEWER"), journey)).isFalse();
        member();
        scan();
        assertThat(count(journey)).isZero();
        assertThat(holdsOf(journey).size()).isEqualTo(1);
    }

    @Test
    void stop_dropsReleasedButNotYetCreatedOnes() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        members(4);
        scan();
        release(actor("ADMIN"), onlyHold(journey).path("hold_id").asString(), 4);

        stop(journey);
        settle();
        scan();

        assertThat(count(journey)).isZero();
    }

    // ---------- cancelled_holds ----------

    private JsonNode cancelledHolds(Actor a, String journeyId) throws Exception {
        JsonNode body = ok(as(a, "GET", "/api/v1/journeys/" + journeyId + "/draft/audience-counts", null), 200);
        assertThat(body.path("cancelled_holds").isArray()).as(body.toString()).isTrue();
        return body.path("cancelled_holds");
    }

    private void assertWillCancel(Actor a, String journeyId, int waiting) throws Exception {
        JsonNode list = cancelledHolds(a, journeyId);
        assertThat(list.size()).as(list.toString()).isEqualTo(1);
        assertThat(list.get(0).path("node_id").asString()).isEqualTo("asrc_1");
        assertThat(list.get(0).path("waiting_count").asInt()).isEqualTo(waiting);
    }

    @Test
    void draftCounts_tellWhichHoldsPublishingWouldCancel() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        members(4);
        scan();
        Actor editor = actor("EDITOR");
        String path = "/api/v1/journeys/" + journey + "/draft";

        int rev = save(editor, journey, 0, entryJourney(seg));
        assertThat(cancelledHolds(editor, journey)).as("延續的入口不取消").isEmpty();

        rev = save(editor, journey, rev, entryJourney(vipAudience()));
        assertWillCancel(editor, journey, 4);
        assertWillCancel(actor("VIEWER"), journey, 4);

        rev = save(editor, journey, rev, withoutEntry(event()));
        assertWillCancel(editor, journey, 4);

        save(editor, journey, rev, entryJourney(seg));
        submit(editor, journey);
        redefine(seg, audienceDef(attr(field, "IN", List.of("in"))));
        assertThat(cancelledHolds(editor, journey)).as("送審中用固定版本：沒變").isEmpty();
        String review = ok(as(editor, "GET", path, null), 200).path("latest_review").path("review_id").asString();
        ok(as(editor, "POST", "/api/v1/journeys/" + journey + "/reviews/" + review + "/withdraw", obj()), 200);
        assertWillCancel(editor, journey, 4);
    }
}
