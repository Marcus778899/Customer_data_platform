package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Timestamp;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.function.Supplier;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/**
 * 中斷重跑、併發、逾時與缺固定版本（驗收條件 1～4；spec 07「V19」）。失敗用資料庫 trigger 注入，不對 bean 打樁。
 */
@Timeout(value = 90, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class EntryRecoveryAcceptanceTest extends EntryEngineBase {

    private final List<String> triggers = new ArrayList<>();

    @AfterEach
    void dropTriggers() {
        triggers.forEach(this::drop);
        triggers.clear();
    }

    /** 讓寫到指定客戶的列時失敗；回傳 trigger 名稱。 */
    private String failWrites(String table, String events, String profileId) {
        String name = "qa_fail_" + uniq();
        jdbc.execute("create function " + name + "() returns trigger language plpgsql as $f$ begin"
                + " if new.profile_id = '" + profileId + "' then raise exception 'qa injected failure'; end if;"
                + " return new; end $f$");
        jdbc.execute("create trigger " + name + " before " + events + " on " + table
                + " for each row execute function " + name + "()");
        triggers.add(name + ":" + table);
        return name + ":" + table;
    }

    private void drop(String trigger) {
        String[] t = trigger.split(":");
        jdbc.execute("drop trigger if exists " + t[0] + " on " + t[1]);
    }

    /** 失敗的列或 watch 會延後再試，多撥幾天直到成功。 */
    private void retryUntil(BooleanSupplier done) {
        for (int i = 0; i < 10 && !done.getAsBoolean(); i++) {
            clock.advance(Duration.ofDays(1));
            settle();
        }
        assertThat(done.getAsBoolean()).as("延後之後要再試").isTrue();
    }

    private int scanFailures(String journeyId) {
        return jdbc.queryForObject(
                "select scan_failures from audience_watch where journey_id = ?", Integer.class, journeyId);
    }

    // ---------- 中斷重跑 ----------

    @Test
    void recomputeFailingHalfway_leavesNothing_thenEveryoneEntersOnce() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        List<String> people = members(3);
        String trigger = failWrites("audience_watch_member", "insert or update", people.get(1));

        scan();

        assertThat(count(journey)).as("整個 watch 一個交易").isZero();
        assertThat(scanFailures(journey)).isPositive();
        assertThat(jdbc.queryForObject(
                        "select last_scan_error from audience_watch where journey_id = ?", String.class, journey))
                .isNotBlank();

        drop(trigger);
        retryUntil(() -> count(journey) >= 3);
        assertEnrolledOnce(journey, people);
        assertThat(count(journey)).isEqualTo(3);
        assertThat(holdsOf(journey)).isEmpty();
    }

    @Test
    void creationFailingForOne_doesNotBlockOthers_andSurvivesLeaving() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        List<String> people = members(3);
        String unlucky = people.get(1);
        String trigger = failWrites("enrollment_record", "insert", unlucky);

        scan();

        assertEnrolledOnce(journey, List.of(people.get(0), people.get(2)));
        assertThat(enrollments(journey, unlucky)).isEmpty();

        leave(unlucky); // 已觸發、還沒建立就離開
        scan();
        drop(trigger);
        retryUntil(() -> !enrollments(journey, unlucky).isEmpty());

        assertEnrolledOnce(journey, people);
        assertThat(count(journey)).isEqualTo(3);
    }

    @Test
    void recreatingAnAlreadyCreatedEntry_doesNotDuplicate() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        String p = member();
        scan();
        assertThat(count(journey)).isEqualTo(1);

        // 模擬建立後、清掉 pending_at 前中斷
        assertThat(jdbc.update(
                        "update audience_watch_member set pending_at = ?, next_attempt_at = ?"
                                + " where journey_id = ? and profile_id = ?",
                        Timestamp.from(clock.instant()),
                        Timestamp.from(clock.instant()),
                        journey,
                        p))
                .isEqualTo(1);
        settle();

        assertThat(count(journey)).isEqualTo(1);
        assertThat(jdbc.queryForObject(
                        "select count(*) from audience_watch_member where journey_id = ? and pending_at is not null",
                        Integer.class,
                        journey))
                .isZero();
    }

    @Test
    void releaseInterrupted_finishesLater_withoutDuplicates() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        List<String> people = members(4);
        scan();
        String trigger = failWrites("enrollment_record", "insert", people.get(2));

        release(actor("ADMIN"), onlyHold(journey).path("hold_id").asString(), 4);
        settle();
        assertThat(count(journey)).isEqualTo(3);

        drop(trigger);
        retryUntil(() -> count(journey) >= 4);
        assertEnrolledOnce(journey, people);
        assertThat(count(journey)).isEqualTo(4);
    }

    // ---------- 併發 ----------

    private Supplier<Integer> round() {
        return this::runOnce;
    }

    private Supplier<Resp> resolving(Actor admin, String holdId, String action, int waiting) {
        return () -> {
            try {
                return resolveRaw(admin, holdId, action, obj("waiting_count", waiting));
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        };
    }

    @Test
    void twoInstancesRecomputingAtOnce_createEachEntryOnce() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        List<String> all = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            all.addAll(members(3));
            clock.advance(ONE_SCAN);
            together(round(), round());
            settle();
            assertThat(count(journey)).as("第 " + i + " 輪").isEqualTo(all.size());
        }
        assertEnrolledOnce(journey, all);
        assertThat(holdsOf(journey)).isEmpty();
    }

    @Test
    void twoInstancesOverThreshold_openOneHold() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        members(5);

        clock.advance(ONE_SCAN);
        together(round(), round());
        settle();

        assertThat(onlyHold(journey).path("waiting_count").asInt()).isEqualTo(5);
        assertThat(count(journey)).isZero();
    }

    @Test
    void releaseWhileNewcomerArrives_neverReleasesUnseenPeople() throws Exception {
        Actor admin = actor("ADMIN");
        for (int i = 0; i < 4; i++) {
            field = newProfileField("STRING");
            String seg = fieldAudience();
            String journey = publishEntry(entryJourney(seg));
            List<String> people = new ArrayList<>(members(4));
            scan();
            String holdId = onlyHold(journey).path("hold_id").asString();
            people.add(member());
            clock.advance(ONE_SCAN);

            Resp r = together(resolving(admin, holdId, "release", 4), round()).getKey();
            settle();

            if (r.status() == 200) {
                // 放行先完成：放行的是看到的 4 人；第 5 人之後走一般進入（1 人，未超過門檻）
                assertThat(r.json().path("waiting_count").asInt()).isEqualTo(4);
                scan();
                assertEnrolledOnce(journey, people);
                assertThat(count(journey)).isEqualTo(5);
            } else {
                assertProblem(r, 409, "ENTRY_HOLD_CHANGED");
                assertThat(count(journey)).isZero();
                assertThat(getHold(holdId).path("waiting_count").asInt()).isEqualTo(5);
            }
            stop(journey);
        }
    }

    @Test
    void twoAdminsResolvingAtOnce_onlyOneWins() throws Exception {
        Actor a = actor("ADMIN");
        Actor b = actor("ADMIN");
        for (String second : List.of("release", "skip", "skip")) {
            field = newProfileField("STRING");
            String seg = fieldAudience();
            String journey = publishEntry(entryJourney(seg));
            List<String> people = members(4);
            scan();
            String holdId = onlyHold(journey).path("hold_id").asString();

            var results = together(resolving(a, holdId, "release", 4), resolving(b, holdId, second, 4));
            settle();

            Resp first = results.getKey();
            Resp other = results.getValue();
            assertThat(List.of(first.status(), other.status())).containsExactlyInAnyOrder(200, 409);
            Resp won = first.status() == 200 ? first : other;
            Resp lost = first.status() == 200 ? other : first;
            assertProblem(lost, 409, "ENTRY_HOLD_CLOSED");
            if ("RELEASED".equals(won.json().path("status").asString())) {
                assertEnrolledOnce(journey, people);
                assertThat(count(journey)).isEqualTo(4);
            } else {
                assertThat(count(journey)).isZero();
            }
            stop(journey);
        }
    }

    // ---------- 逾時 ----------

    private void assertNotPublished(String journeyId, String reviewId) throws Exception {
        JsonNode detail = ok(key("GET", "/api/v1/journeys/" + journeyId, null), 200);
        assertThat(detail.path("status").asString()).isEqualTo("DRAFT");
        assertThat(detail.path("review_status").asString()).isEqualTo("PENDING");
        assertThat(detail.path("versions")).isEmpty();
        assertThat(jdbc.queryForObject(
                        "select count(*) from audience_watch where journey_id = ?", Integer.class, journeyId))
                .isZero();
    }

    @Test
    void approvalTimingOut_is503_andNothingIsCreated() throws Exception {
        String seg = fieldAudience();
        String inside = member();
        Actor editor = actor("EDITOR");
        Actor admin = actor("ADMIN");
        String id = newDraft(editor, entryJourney(seg));
        String review = submit(editor, id);

        try (AutoCloseable lock = lockProfiles()) {
            assertProblem(approveRaw(admin, id, review), 503, "AUDIENCE_QUERY_TIMEOUT");
        }

        assertNotPublished(id, review);
        approve(admin, id, review);
        try {
            scan();
            assertThat(enrollments(id, inside)).isEmpty();
        } finally {
            stop(id);
        }
    }

    @Test
    void adminKeyCreateTimingOut_is503() throws Exception {
        String seg = fieldAudience();
        var definition = entryJourney(seg);
        int before = jdbc.queryForObject("select count(*) from journey_definition", Integer.class);

        try (AutoCloseable lock = lockProfiles()) {
            assertProblem(key("POST", "/api/v1/journeys", definition), 503, "AUDIENCE_QUERY_TIMEOUT");
        }

        assertThat(jdbc.queryForObject("select count(*) from journey_definition", Integer.class)).isEqualTo(before);
    }

    @Test
    void recomputeTimingOut_isRetriedLater() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        String p = member();
        clock.advance(ONE_SCAN);

        try (AutoCloseable lock = lockProfiles()) {
            returnsInTime(this::runOnce, "重算");
        }

        assertThat(count(journey)).isZero();
        assertThat(scanFailures(journey)).isPositive();
        retryUntil(() -> count(journey) >= 1);
        assertEnrolledOnce(journey, List.of(p));
    }

    @Test
    void recomputeUsesScanTimeout_notTheShorterEstimateTimeout() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        String p = member();
        clock.advance(ONE_SCAN);
        CompletableFuture<Void> round;

        try (AutoCloseable lock = lockProfiles()) {
            round = CompletableFuture.runAsync(this::settle);
            Thread.sleep(4000); // 超過試算的 2 秒、未到重算的 8 秒
        }
        round.get(30, TimeUnit.SECONDS);

        assertEnrolledOnce(journey, List.of(p));
    }

    // ---------- 一個失敗不影響其他、缺固定版本 ----------

    @Test
    void oneWatchMissingItsPinnedVersion_failsAlone_neverUsesLatest_andRecovers() throws Exception {
        String inner = fieldAudience();
        String outer = audience(audienceDef(segment(inner, true)));
        String broken = publishEntry(entryJourney(outer));
        String healthy = publishEntry(entryJourney(inner));
        // 監看紀錄與版本定義兩處都拿掉間接引用的版本
        List<String> tables = List.of("audience_watch", "journey_definition");
        List<String> pins = new ArrayList<>();
        for (String table : tables) {
            String kept = jdbc.queryForObject(
                    "select audience_versions::text from " + table + " where journey_id = ?", String.class, broken);
            assertThat(kept).as(table + " 應固定了間接引用的受眾").contains(inner);
            pins.add(kept);
            jdbc.update(
                    "update " + table + " set audience_versions = audience_versions - cast(? as text)"
                            + " where journey_id = ?",
                    inner,
                    broken);
        }
        String p = member();

        scan();

        assertThat(enrollments(healthy, p)).hasSize(1);
        assertThat(count(broken)).as("缺版本就失敗，不退回最新版").isZero();
        assertThat(scanFailures(broken)).isPositive();
        assertThat(scanFailures(healthy)).isZero();

        for (int i = 0; i < tables.size(); i++) {
            jdbc.update("update " + tables.get(i) + " set audience_versions = cast(? as jsonb) where journey_id = ?",
                    pins.get(i), broken);
        }
        retryUntil(() -> count(broken) >= 1);
        assertEnrolledOnce(broken, List.of(p));
    }

    @Test
    void approvalMissingAPinnedVersion_fails_insteadOfUsingLatest() throws Exception {
        String inner = fieldAudience();
        String outer = audience(audienceDef(segment(inner, true)));
        member();
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, entryJourney(outer));
        String review = submit(editor, id);
        assertThat(jdbc.update(
                        "update journey_review set audience_versions = audience_versions - cast(? as text)"
                                + " where review_id = ?",
                        inner,
                        review))
                .isEqualTo(1);

        Resp r = approveRaw(actor("ADMIN"), id, review);

        assertThat(r.status()).as(r.body()).isGreaterThanOrEqualTo(400);
        assertNotPublished(id, review);
    }
}
