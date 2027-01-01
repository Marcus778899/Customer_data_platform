// 目錄是 audience-count-timeout-fix，package 沿用 journeyaudienceapi：EntryEngineBase 是 package-private。
package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;
import org.springframework.test.context.TestPropertySource;

import com.cdp.acceptance.audiencecounttimeoutfix.Slow;
import com.cdp.acceptance.audiencecounttimeoutfix.Slow.Timed;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/**
 * 送審前人數（journeys.md §4.2）用長上限；旅程單人判斷維持短上限；核准與重算仍以 CDP_AUDIENCE_SCAN_TIMEOUT
 * 為限（這裡 4 秒，比長上限短）。
 */
@TestPropertySource(properties = {
    Slow.SHORT, Slow.LONG, "cdp.audience.query-concurrency=2", "cdp.audience.scan-timeout=PT4S"
})
@Timeout(value = 120, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class JourneyEstimateTimeoutAcceptanceTest extends EntryEngineBase {

    @Autowired Environment env;

    private final List<String> triggers = new ArrayList<>();

    @AfterEach
    void dropTriggers() {
        for (String name : triggers) {
            jdbc.execute("drop trigger if exists " + name + " on enrollment_record");
        }
        triggers.clear();
    }

    private static String countsPath(String journeyId) {
        return "/api/v1/journeys/" + journeyId + "/draft/audience-counts";
    }

    private static Map<String, Object> twoEntries(String first, String second) {
        return def(obj(),
                node("start", "StartNode", obj(), obj("next", List.of("asrc_1", "asrc_2"))),
                entry("asrc_1", first, "wait_1"), entry("asrc_2", second, "wait_1"), waitNode(), end("end_1"));
    }

    /** 「做過 event 至少一次」的受眾：查詢要讀 event 表。 */
    private String behaviorAudience(String event) throws Exception {
        return audience(audienceDef(obj(
                "type", "behavior", "event", event, "occurrence", "COUNT", "operator", "GTE", "value", 1)));
    }

    private String event() throws Exception {
        String ev = "evt_to_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        return ev;
    }

    private static void assertCounts(Resp r, long... expected) {
        JsonNode items = ok(r, 200).path("items");
        assertThat(items.size()).as(items.toString()).isEqualTo(expected.length);
        for (int i = 0; i < expected.length; i++) {
            assertThat(items.get(i).path("node_id").asString()).isEqualTo("asrc_" + (i + 1));
            assertThat(items.get(i).path("count").asLong()).as(items.toString()).isEqualTo(expected[i]);
        }
    }

    private CompletableFuture<Timed> counts(Actor a, String journeyId) {
        return Slow.start(() -> as(a, "GET", countsPath(journeyId), null));
    }

    // ---------- 送審前人數 ----------

    @Test
    void oneEntry_answersWithinTheLongLimit_withoutThoseTriggeredButNotYetCreated() throws Exception {
        String seg = fieldAudience();
        members(2); // 發佈時已在受眾內
        String journey = publishEntry(entryJourney(seg));
        String trigger = "qa_act_" + uniq();
        jdbc.execute("create function " + trigger + "() returns trigger language plpgsql as $f$ begin"
                + " if new.journey_id = '" + journey + "' then raise exception 'qa injected failure'; end if;"
                + " return new; end $f$");
        jdbc.execute("create trigger " + trigger + " before insert or update on enrollment_record"
                + " for each row execute function " + trigger + "()");
        triggers.add(trigger);
        members(2); // 發佈後進入：觸發了但建不出來
        scan();
        assertThat(count(journey)).isZero();
        Actor editor = actor("EDITOR");
        save(editor, journey, 0, entryJourney(seg));

        CompletableFuture<Timed> call;
        try (Slow.Lock lock = Slow.lock(env, "profile")) {
            call = counts(editor, journey);
            Slow.awaitBlocked(jdbc, 1);
            Thread.sleep(Slow.HOLD.toMillis());
            assertThat(call.isDone()).as("送審前人數不可在短上限就放棄").isFalse();
        }
        assertCounts(Slow.get(call).resp(), 2);
    }

    @Test
    void oneEntry_beyondTheLongLimit_is503_andTheDraftStaysSubmittable() throws Exception {
        String seg = fieldAudience();
        members(1);
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, entryJourney(seg));
        JsonNode before = ok(as(editor, "GET", "/api/v1/journeys/" + id + "/draft", null), 200);

        try (Slow.Lock lock = Slow.lock(env, "profile")) {
            Timed t = Slow.get(counts(editor, id));
            assertProblem(t.resp(), 503, "AUDIENCE_QUERY_TIMEOUT");
            assertThat(t.took()).isBetween(Slow.LONG_AT_LEAST, Slow.LONG_AT_MOST);
        }

        assertThat(ok(as(editor, "GET", "/api/v1/journeys/" + id + "/draft", null), 200)).isEqualTo(before);
        submit(editor, id);
    }

    @Test
    void twoEntries_eachGetTheLongLimit() throws Exception {
        String ev = event();
        String p = member();
        ingest(ev, p);
        members(1);
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, twoEntries(fieldAudience(), behaviorAudience(ev)));

        CompletableFuture<Timed> call;
        // 只有第二個入口讀 event：第一個算完，第二個卡住超過短上限
        try (Slow.Lock lock = Slow.lock(env, "event")) {
            call = counts(editor, id);
            Slow.awaitBlocked(jdbc, 1);
            Thread.sleep(Slow.HOLD.toMillis());
            assertThat(call.isDone()).isFalse();
        }
        assertCounts(Slow.get(call).resp(), 2, 1);
    }

    @Test
    void twoEntries_oneTimingOut_failsTheWholeRequest() throws Exception {
        String ev = event();
        members(1);
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, twoEntries(fieldAudience(), behaviorAudience(ev)));

        try (Slow.Lock lock = Slow.lock(env, "event")) {
            Timed t = Slow.get(counts(editor, id));
            assertProblem(t.resp(), 503, "AUDIENCE_QUERY_TIMEOUT");
            assertThat(t.resp().json().has("items")).as(t.resp().body()).isFalse();
            assertThat(t.took()).isBetween(Slow.LONG_AT_LEAST, Slow.LONG_AT_MOST);
        }
    }

    @Test
    void queueFull_is503AfterTheShortLimit_butAJourneyWithoutAudienceEntryNeedsNoSlot() throws Exception {
        String seg = fieldAudience();
        members(1);
        Actor editor = actor("EDITOR");
        String one = newDraft(editor, entryJourney(seg));
        String two = newDraft(editor, twoEntries(seg, fieldAudience()));
        String none = newDraft(editor, waitJourney(event(), null));
        Map<String, Object> body = obj("definition", audienceDef(attr(field, "EQ", "in")));

        CompletableFuture<Timed> holderA;
        CompletableFuture<Timed> holderB;
        try (Slow.Lock lock = Slow.lock(env, "profile")) {
            holderA = Slow.start(() -> key("POST", "/api/v1/audiences/estimate", body));
            holderB = Slow.start(() -> key("POST", "/api/v1/audiences/estimate", body));
            Slow.awaitBlocked(jdbc, 2);

            Timed empty = Slow.get(counts(editor, none));
            assertThat(ok(empty.resp(), 200).path("items")).isEmpty();
            assertThat(empty.took()).as("沒有受眾入口不占名額、不排隊").isLessThan(Duration.ofMillis(1500));

            List<CompletableFuture<Timed>> queued = List.of(counts(editor, one), counts(editor, two));
            for (CompletableFuture<Timed> call : queued) {
                Timed t = Slow.get(call);
                assertProblem(t.resp(), 503, "AUDIENCE_QUERY_TIMEOUT");
                assertThat(t.took()).as("排隊用短上限").isLessThan(Slow.SHORT_BOUND);
            }
            assertThat(holderA.isDone()).isFalse();
            assertThat(holderB.isDone()).isFalse();
        }
        ok(Slow.get(holderA).resp(), 200);
        ok(Slow.get(holderB).resp(), 200);
    }

    // ---------- 不可以跟著變長：旅程單人判斷 ----------

    /** 鎖住 profile 時跑一輪：要在短上限附近就回來，不可等到長上限。 */
    private void roundGivesUpQuickly(Runnable round) throws Exception {
        CompletableFuture<Void> done = CompletableFuture.runAsync(round);
        try {
            done.get(Slow.SHORT_BOUND.toMillis(), TimeUnit.MILLISECONDS);
        } catch (java.util.concurrent.TimeoutException e) {
            throw new AssertionError("單人判斷沒有在短上限內放棄", e);
        }
    }

    @Test
    void entryFilterMembership_staysOnTheShortLimit_andEntersOnceAfterwards() throws Exception {
        String seg = fieldAudience();
        String ev = event();
        String journey = publish(waitJourney(ev, segment(seg, true)));
        String p = member();
        ingest(ev, p);

        try (Slow.Lock lock = Slow.lock(env, "profile")) {
            roundGivesUpQuickly(dispatcher::runOnce);
            assertThat(enrollments(journey, p)).isEmpty();
        }

        dispatcher.runOnce();
        dispatcher.runOnce();
        assertEnrolledOnce(journey, List.of(p));
        stop(journey);
    }

    @Test
    void conditionNodeMembership_staysOnTheShortLimit() throws Exception {
        String seg = fieldAudience();
        String ev = event();
        String journey = publish(conditionJourney(ev, segment(seg, true)));
        String p = member();
        ingest(ev, p);

        try (Slow.Lock lock = Slow.lock(env, "profile")) {
            roundGivesUpQuickly(dispatcher::runOnce);
            assertThat(enrollments(journey, p)).isEmpty();
        }

        dispatcher.runOnce();
        advanceLoop.runOnce();
        assertThat(currentNode(onlyEnrollment(journey, p))).isEqualTo("end_yes");
        stop(journey);
    }

    // ---------- 核准與重算：仍以重算上限（4 秒）為限 ----------

    @Test
    void approval_isStillBoundedByTheScanTimeout() throws Exception {
        String seg = fieldAudience();
        members(1);
        Actor editor = actor("EDITOR");
        Actor admin = actor("ADMIN");
        String id = newDraft(editor, entryJourney(seg));
        String review = submit(editor, id);

        try (Slow.Lock lock = Slow.lock(env, "profile")) {
            Timed t = Slow.get(Slow.start(() -> approveRaw(admin, id, review)));
            assertProblem(t.resp(), 503, "AUDIENCE_QUERY_TIMEOUT");
            assertThat(t.took()).as("重算上限 4 秒，不是試算的 10 秒").isLessThan(Duration.ofSeconds(8));
        }
    }

    @Test
    void recompute_isStillBoundedByTheScanTimeout() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        member();
        clock.advance(ONE_SCAN);

        try (Slow.Lock lock = Slow.lock(env, "profile")) {
            long begin = System.nanoTime();
            CompletableFuture.runAsync(this::runOnce).get(8, TimeUnit.SECONDS);
            assertThat(Duration.ofNanos(System.nanoTime() - begin)).as("真的卡到重算上限")
                    .isGreaterThan(Duration.ofSeconds(3));
        }

        assertThat(count(journey)).isZero();
    }
}
