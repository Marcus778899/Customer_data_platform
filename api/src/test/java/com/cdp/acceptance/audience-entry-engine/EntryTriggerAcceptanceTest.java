package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import tools.jackson.databind.JsonNode;

/** journeys.md §4.2「進入受眾就觸發」第 1～4、7、8 條；驗收條件 1、6。 */
@Timeout(value = 90, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class EntryTriggerAcceptanceTest extends EntryEngineBase {

    @Test
    void newcomersEnter_thoseInsideAtPublishNever() throws Exception {
        String seg = fieldAudience();
        List<String> inside = members(2);
        String later = outsider();
        String journey = publishEntry(entryJourney(seg));

        assertThat(count(journey)).as("發佈當下不建旅程進度").isZero();
        scan();
        assertThat(count(journey)).as("發佈時已在裡面的不進").isZero();

        join(later);
        String brandNew = member();
        settle();
        assertThat(count(journey)).as("間隔未到不重算").isZero();

        scan();
        assertEnrolledOnce(journey, List.of(later, brandNew));
        assertThat(currentNode(onlyEnrollment(journey, later))).isEqualTo("wait_1");
        scan();
        scan();
        assertThat(count(journey)).as("重跑不重複").isEqualTo(2);
        for (String p : inside) assertThat(enrollments(journey, p)).isEmpty();
    }

    @Test
    void publishByAdminKey_alsoRecordsWhoIsInside() throws Exception {
        String seg = fieldAudience();
        String inside = member();
        String journey = createByKey(entryJourney(seg));

        String fresh = member();
        scan();

        assertThat(enrollments(journey, inside)).isEmpty();
        assertThat(enrollments(journey, fresh)).hasSize(1);
    }

    @Test
    void timePassingAlone_makesSomeoneEnter_withoutAnyEvent() throws Exception {
        String bought = "evt_buy_" + uniq();
        DictionarySetup.enableEvent(port, bought);
        String buyer = person();
        ingest(bought, buyer);
        String seg = audience(audienceDef(obj("type", "behavior", "event", bought,
                "occurrence", "LAST_OCCURRED", "operator", "MORE_THAN_AGO", "value", "PT3H")));
        String journey = publishEntry(entryJourney(seg));

        scan();
        assertThat(count(journey)).as("還沒超過 3 小時").isZero();
        scan();
        scan();
        scan();

        assertEnrolledOnce(journey, List.of(buyer));
        assertThat(count(journey)).isEqualTo(1);
    }

    @Test
    void leavingAndReentering_withinDebounce_triggersOnce_andIsNotMadeUpLater() throws Exception {
        String seg = fieldAudience();
        String p = outsider();
        String journey = publishEntry(entryJourney(seg, "debounce", "PT5H"));
        join(p);
        scan(); // 第 1 次觸發
        assertThat(count(journey)).isEqualTo(1);

        leave(p);
        scan();
        join(p);
        scan(); // 距觸發 2 小時：抑制
        assertThat(count(journey)).isEqualTo(1);

        clock.advance(Duration.ofHours(6));
        scan();
        assertThat(count(journey)).as("抑制期間的進入不補").isEqualTo(1);

        leave(p);
        scan();
        join(p);
        scan();
        assertThat(count(journey)).as("期滿後再進入才觸發").isEqualTo(2);
    }

    @Test
    void debounceCountsFromLastTrigger_notFromLeaving_defaultOneDay() throws Exception {
        String seg = fieldAudience();
        String p = outsider();
        String journey = publishEntry(entryJourney(seg));
        join(p);
        scan();

        clock.advance(Duration.ofHours(20));
        leave(p);
        scan(); // 觸發後 21 小時離開
        clock.advance(Duration.ofHours(4));
        join(p);
        scan(); // 觸發後 26 小時（離開後約 5 小時）

        assertThat(count(journey)).isEqualTo(2);
    }

    @Test
    void peopleInsideAtPublish_areSuppressedForDebounceFromPublishTime() throws Exception {
        String seg = fieldAudience();
        String early = member();
        String later = member();
        String journey = publishEntry(entryJourney(seg, "debounce", "PT5H"));
        leave(early, later);
        scan();
        join(early);
        scan(); // 發佈後 2 小時
        assertThat(count(journey)).isZero();

        clock.advance(Duration.ofHours(4));
        join(later);
        scan(); // 發佈後 7 小時

        assertThat(enrollments(journey, later)).hasSize(1);
        assertThat(enrollments(journey, early)).as("抑制期內的進入不補").isEmpty();
    }

    @Test
    void inAndOutBetweenTwoScans_doesNotCount() throws Exception {
        String seg = fieldAudience();
        String p = outsider();
        String journey = publishEntry(entryJourney(seg));

        join(p);
        leave(p);
        scan();

        assertThat(count(journey)).isZero();
    }

    @Test
    void reentrySettingsStillApply() throws Exception {
        String seg = fieldAudience();
        String p = outsider();
        String once = publishEntry(entryJourneyWith(obj("reentry", obj("mode", "ONCE")), seg));
        String cooldown = publishEntry(entryJourneyWith(
                obj("reentry", obj("mode", "COOLDOWN", "cooldown", "P10D")), seg));
        String unlimited = publishEntry(entryJourney(seg));
        join(p);
        scan();
        leave(p);
        scan();

        clock.advance(Duration.ofDays(2));
        join(p);
        scan();

        assertThat(count(once)).isEqualTo(1);
        assertThat(count(cooldown)).isEqualTo(1);
        assertThat(count(unlimited)).isEqualTo(2);
    }

    @Test
    void oneCustomerInSeveralJourneys_theyDoNotAffectEachOther() throws Exception {
        String seg = fieldAudience();
        String other = audience(audienceDef(attr(field, "IN", List.of("in", "vip"))));
        String p = person(field, "vip");
        String first = publishEntry(entryJourney(seg));
        String second = publishEntry(entryJourney(seg));
        String alreadyIn = publishEntry(entryJourney(other));

        join(p);
        scan();

        assertEnrolledOnce(first, List.of(p));
        assertEnrolledOnce(second, List.of(p));
        assertThat(count(alreadyIn)).as("這個旅程發佈時他已在受眾內").isZero();

        stop(first);
        String q = member();
        scan();
        assertThat(enrollments(first, q)).isEmpty();
        assertThat(enrollments(second, q)).hasSize(1);
        assertThat(enrollments(alreadyIn, q)).hasSize(1);
    }

    @Test
    void audienceAndEventEntries_canShareOneStartNode() throws Exception {
        String ev = "evt_both_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        String seg = fieldAudience();
        String journey = publishEntry(def(obj(),
                node("start", "StartNode", obj(), obj("next", List.of("asrc_1", "src_1"))),
                entry("asrc_1", seg, "wait_1"),
                source(ev, "wait_1"),
                waitNode(),
                end("end_1")));
        String byAudience = member();
        String byEvent = outsider();

        scan();
        send(ev, byEvent);

        assertEnrolledOnce(journey, List.of(byAudience, byEvent));
        assertThat(enrollment(onlyEnrollment(journey, byAudience)).path("trace").get(0).path("node_id").asString())
                .isEqualTo("asrc_1");
        assertThat(enrollment(onlyEnrollment(journey, byEvent)).path("trace").get(0).path("node_id").asString())
                .isEqualTo("src_1");
    }

    @Test
    void conditionAfterAudienceEntry_readsCustomerAttributes() throws Exception {
        String level = newProfileField("STRING");
        String seg = fieldAudience();
        String journey = publishEntry(def(obj(), start("asrc_1"), entry("asrc_1", seg, "cond_1"),
                node("cond_1", "ConditionNode", obj("condition", attr(level, "EQ", "gold")),
                        obj("yes", "end_yes", "no", "end_no")),
                end("end_yes"), end("end_no")));
        String gold = person(field, "in", level, "gold");
        String plain = member();

        scan();

        assertThat(currentNode(onlyEnrollment(journey, gold))).isEqualTo("end_yes");
        assertThat(currentNode(onlyEnrollment(journey, plain))).isEqualTo("end_no");
    }

    @Test
    void progress_firstStepShowsWhichAudienceAndVersion() throws Exception {
        String seg = fieldAudience();
        redefine(seg, audienceDef(attr(field, "IN", List.of("in"))));
        String journey = publishEntry(entryJourney(seg));
        String p = member();
        clock.advance(ONE_SCAN);
        String scannedAt = clock.instant().toString();
        settle();

        JsonNode detail = enrollment(onlyEnrollment(journey, p));

        JsonNode trigger = detail.path("trigger_snapshot");
        assertThat(trigger.path("source_type").asString()).isEqualTo("AUDIENCE");
        assertThat(trigger.path("event_name").asString()).isEqualTo("audience_entered");
        assertThat(trigger.path("event_id").asString()).matches("[0-9A-HJKMNP-TV-Z]{26}");
        assertThat(java.time.Instant.parse(trigger.path("occurred_at").asString()))
                .isEqualTo(java.time.Instant.parse(scannedAt));
        assertThat(trigger.path("properties").isObject()).isTrue();
        assertThat(trigger.path("properties")).isEmpty();
        JsonNode step = detail.path("trace").get(0);
        assertThat(step.path("node_type").asString()).isEqualTo("AudienceSourceNode");
        assertThat(step.path("out_port").asString()).isEqualTo("next");
        assertThat(step.path("evaluated").path("segment_id").asString()).isEqualTo(seg);
        assertThat(step.path("evaluated").path("segment_version").asInt()).isEqualTo(2);
        assertThat(step.path("decision_reason").asString()).isNotBlank();
        assertThat(detail.path("masked_paths").toString()).doesNotContain("segment_");
    }
}
