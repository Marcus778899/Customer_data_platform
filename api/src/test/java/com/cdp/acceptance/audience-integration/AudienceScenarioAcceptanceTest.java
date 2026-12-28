package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

/**
 * 驗收條件 1、3、4：「近一年消費滿 5 萬、超過 90 天沒買、排除某受眾」的手算名單，
 * 與受眾人數、樣本、進入旅程的人三邊一致。資料與所有判斷在同一個時刻，邊界值才不會因撥時鐘而移動。
 */
class AudienceScenarioAcceptanceTest extends AudienceIntegrationBase {

    private static final Duration SECOND = Duration.ofSeconds(1);

    @Test
    void handPickedCustomers_matchEstimate_sample_andBothKindsOfJourneyEntry() throws Exception {
        String buy = newPurchaseEvent();
        String excludedMark = newProfileField("STRING");
        String complaint = audience(audienceDef(attr(excludedMark, "EQ", "yes")));
        String dormant = audience(audienceDef(
                group("AND",
                        attr(field, "EQ", "in"),
                        totalAtLeast(buy, 50000),
                        obj("type", "behavior", "event", buy, "occurrence", "LAST_OCCURRED",
                                "operator", "MORE_THAN_AGO", "value", "P90D")),
                complaint));
        // 先上線受眾入口（此時沒有人符合），之後資料進來的人才是「新進入」
        String onEnter = publishEntry(entryJourney(dormant));

        clock.advance(ONE_SCAN);
        Instant now = clock.instant();
        Duration day = Duration.ofDays(1);
        Instant d90 = now.minus(day.multipliedBy(90));
        Instant d365 = now.minus(day.multipliedBy(365));
        Instant d100 = now.minus(day.multipliedBy(100));

        String exactly50k = member();
        purchase(buy, exactly50k, 30000, now.minus(day.multipliedBy(200)));
        purchase(buy, exactly50k, 20000, d100);
        String oneShort = member();
        purchase(buy, oneShort, 49999, d100);
        String exactly90Days = member();
        purchase(buy, exactly90Days, 60000, d90);
        String over90Days = member();
        purchase(buy, over90Days, 60000, d90.minus(SECOND));
        String exactlyOneYear = member();
        purchase(buy, exactlyOneYear, 60000, d365);
        String overOneYear = member();
        purchase(buy, overOneYear, 60000, d365.minus(SECOND));
        String onlyPartInWindow = member();
        purchase(buy, onlyPartInWindow, 30000, now.minus(day.multipliedBy(400)));
        purchase(buy, onlyPartInWindow, 30000, d100);
        String boughtRecently = member();
        purchase(buy, boughtRecently, 60000, now.minus(day.multipliedBy(200)));
        purchase(buy, boughtRecently, 1, now.minus(day.multipliedBy(10)));
        String neverBought = member();
        String excluded = member();
        putAttributes(excluded, excludedMark, "yes");
        purchase(buy, excluded, 90000, d100);
        dispatchAll();

        List<String> expected = List.of(exactly50k, over90Days, exactlyOneYear);
        List<String> everyone = new ArrayList<>(List.of(
                exactly50k, oneShort, exactly90Days, over90Days, exactlyOneYear, overOneYear,
                onlyPartInWindow, boughtRecently, neverBought, excluded));

        // 人數
        JsonNode estimate = ok(key("GET", "/api/v1/audiences/" + dormant + "/estimate", null), 200);
        assertThat(estimate.path("matched").asInt()).as(estimate.toString()).isEqualTo(4);
        assertThat(estimate.path("excluded").asInt()).isEqualTo(1);
        assertThat(estimate.path("count").asInt()).isEqualTo(3);

        // 樣本：剛好就是那三位，且看得到為什麼符合
        JsonNode sample = ok(key("GET", "/api/v1/audiences/" + dormant + "/sample", null), 200);
        String sumColumn = null;
        for (JsonNode column : sample.path("columns")) {
            if ("definition.tree.children[1]".equals(column.path("path").asString())) {
                sumColumn = column.path("key").asString();
            }
        }
        assertThat(sumColumn).as(sample.toString()).isNotNull();
        List<String> sampled = new ArrayList<>();
        for (JsonNode row : sample.path("items")) {
            sampled.add(row.path("profile_id").asString());
            if (exactly50k.equals(row.path("profile_id").asString())) {
                assertThat(row.path("values").path(sumColumn).path("value").asInt()).isEqualTo(50000);
            }
        }
        assertThat(sampled).containsExactlyInAnyOrderElementsOf(expected);

        // 進入受眾就觸發（3 人不大於門檻 3，不暫停）
        settle();
        assertThat(holdsOf(onEnter).size()).isZero();
        assertThat(enrolled(onEnter)).containsExactlyInAnyOrderElementsOf(expected);

        // 送審前人數：同一批人
        Actor editor = actor("EDITOR");
        String draft = newDraft(editor, entryJourney(dormant));
        JsonNode counts = ok(as(editor, "GET", "/api/v1/journeys/" + draft + "/draft/audience-counts", null), 200);
        assertThat(counts.path("items").size()).as(counts.toString()).isEqualTo(1);
        assertThat(counts.path("items").get(0).path("count").asInt()).isEqualTo(3);

        // 事件觸發限定受眾：全部人都發同一個事件，只有名單上的人進
        String visit = "visit_" + uniq();
        DictionarySetup.enableEvent(port, visit);
        String filtered = publishEntry(waitJourney(visit, segment(dormant, true)));
        for (String p : everyone) ingest(visit, p);
        dispatchAll();
        assertThat(enrolled(filtered)).containsExactlyInAnyOrderElementsOf(expected);
    }

    @Test
    void membersAtPublishStayOut_crossingTheThresholdByPurchaseEntersExactlyOnce() throws Exception {
        String buy = newPurchaseEvent();
        String big = audience(audienceDef(group("AND", attr(field, "EQ", "in"), totalAtLeast(buy, 50000))));
        String already = member();
        purchase(buy, already, 60000, clock.instant());
        String crossing = member();
        purchase(buy, crossing, 30000, clock.instant());
        String below = member();
        dispatchAll();

        Actor editor = actor("EDITOR");
        Map<String, Object> definition = entryJourney(big);
        String journey = newDraft(editor, definition);
        JsonNode counts = ok(as(editor, "GET", "/api/v1/journeys/" + journey + "/draft/audience-counts", null), 200);
        assertThat(counts.path("items").get(0).path("count").asInt()).as(counts.toString()).isEqualTo(1);
        approve(actor("ADMIN"), journey, submit(editor, journey));
        try {
            scan();
            assertThat(enrolled(journey)).isEmpty();

            purchase(buy, crossing, 20000, clock.instant());
            purchase(buy, already, 100, clock.instant());
            purchase(buy, below, 49999, clock.instant());
            dispatchAll();
            scan();
            assertThat(enrolled(journey)).containsExactly(crossing);
            String enrollment = onlyEnrollment(journey, crossing);
            assertThat(currentNode(enrollment)).isEqualTo("wait_1");

            purchase(buy, crossing, 100, clock.instant());
            dispatchAll();
            scan();
            scan();
            assertThat(enrolled(journey)).containsExactly(crossing);
        } finally {
            stop(journey);
        }
    }

    @Test
    void eventEntryLimitedToAudience_thenMidJourneyConditionFollowsWhatHappenedWhileWaiting() throws Exception {
        String buy = newPurchaseEvent();
        String group = audience(audienceDef(attr(field, "EQ", "in")));
        String buyers = audience(audienceDef(totalAtLeast(buy, 1)));
        String visit = "visit_" + uniq();
        DictionarySetup.enableEvent(port, visit);
        String journey = publishEntry(def(
                obj(),
                start("src_1"),
                source(visit, "wait_1", "profile_filter", segment(group, true)),
                node("wait_1", "WaitDelayNode", obj("duration", "PT1H"), obj("next", "cond_1")),
                node("cond_1", "ConditionNode", obj("condition", segment(buyers, true)),
                        obj("yes", "end_yes", "no", "end_no")),
                end("end_yes"),
                end("end_no")));
        String buysWhileWaiting = member();
        String neverBuys = member();
        String notInGroup = outsider();
        purchase(buy, notInGroup, 500, clock.instant());

        for (String p : List.of(buysWhileWaiting, neverBuys, notInGroup)) ingest(visit, p);
        dispatchAll();
        assertThat(enrolled(journey)).containsExactlyInAnyOrder(buysWhileWaiting, neverBuys);

        purchase(buy, buysWhileWaiting, 500, clock.instant());
        dispatchAll();
        advance(Duration.ofHours(1).plus(SECOND));

        assertThat(currentNode(onlyEnrollment(journey, buysWhileWaiting))).isEqualTo("end_yes");
        assertThat(currentNode(onlyEnrollment(journey, neverBuys))).isEqualTo("end_no");
    }
}
