package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

/** journeys.md §4.2：事件觸發限定受眾（{@code EventSourceNode.config.profile_filter}）。 */
class EntryFilterAcceptanceTest extends AudienceJourneyBase {

    private String cityAudience(String city) throws Exception {
        DictionarySetup.enableProfileField(port, "city");
        return audience(audienceDef(attr("city", "EQ", city)));
    }

    @Test
    void onlyCurrentMembersEnter_andIsMemberFalseIsTheOpposite() throws Exception {
        String seg = cityAudience("taipei_1");
        String ev = "evt_in_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        String members = publish(waitJourney(ev, segment(seg, true)));
        String others = publish(waitJourney(ev, segment(seg, false)));
        String in = person("city", "taipei_1");
        String out = person("city", "elsewhere");

        send(ev, in);
        send(ev, out);

        assertThat(enrollments(members, in)).hasSize(1);
        assertThat(enrollments(members, out)).isEmpty();
        assertThat(enrollments(others, in)).isEmpty();
        assertThat(enrollments(others, out)).hasSize(1);
    }

    @Test
    void membershipIsJudgedAtDispatchTime() throws Exception {
        String seg = cityAudience("taipei_2");
        String ev = "evt_now_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        String journey = publish(waitJourney(ev, segment(seg, true)));
        String p = person("city", "elsewhere");

        send(ev, p);
        assertThat(enrollments(journey, p)).isEmpty();

        putAttributes(p, "city", "taipei_2");
        send(ev, p);
        assertThat(enrollments(journey, p)).hasSize(1);
    }

    @Test
    void bothEventFilterAndAudienceMustMatch() throws Exception {
        String seg = cityAudience("taipei_3");
        String ev = "evt_both_" + uniq();
        DictionarySetup.enableEventField(port, ev, "kind");
        Map<String, Object> def = def(obj(), start("src_1"),
                source(ev, "end_1",
                        "event_filter", attr("properties.kind", "EQ", "big"),
                        "profile_filter", segment(seg, true)),
                end("end_1"));
        String journey = publish(def);
        String in = person("city", "taipei_3");
        String out = person("city", "elsewhere");

        send(ev, in, "kind", "small");
        send(ev, out, "kind", "big");
        assertThat(enrollments(journey, in)).isEmpty();
        assertThat(enrollments(journey, out)).isEmpty();

        send(ev, in, "kind", "big");
        assertThat(enrollments(journey, in)).hasSize(1);
    }

    @Test
    void triggeringEventAlreadyCountsInBehaviorCondition() throws Exception {
        String ev = "evt_count_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        String seg = audience(audienceDef(
                obj("type", "behavior", "event", ev, "occurrence", "COUNT", "operator", "GTE", "value", 1)));
        String journey = publish(waitJourney(ev, segment(seg, true)));
        String p = person("city", "x");

        send(ev, p);

        assertThat(enrollments(journey, p)).as("觸發的那筆事件已計入行為條件").hasSize(1);
    }

    @Test
    void invalidProfileFilterShapes_areRejected_onThatNode() throws Exception {
        String seg = cityAudience("taipei_4");
        String ev = "evt_bad_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        String deleted = cityAudience("taipei_4b");
        assertThat(key("DELETE", "/api/v1/audiences/" + deleted, null).status()).isEqualTo(204);

        Map<String, Object> bad = new LinkedHashMap<>();
        bad.put("群組", group("AND", segment(seg, true)));
        bad.put("屬性葉節點", attr("city", "EQ", "x"));
        bad.put("缺 is_member", obj("type", "segment", "segment_id", seg));
        bad.put("缺 segment_id", obj("type", "segment", "is_member", true));
        bad.put("不存在的受眾", segment("01JF0SEGMENT00000000000ZZ", true));
        bad.put("已刪除的受眾", segment(deleted, true));

        Actor editor = actor("EDITOR");
        for (Map.Entry<String, Object> c : bad.entrySet()) {
            String id = newDraft(editor, waitJourney(ev, c.getValue()));
            JsonNode report = ok(validateRaw(editor, id), 200);
            assertThat(report.path("valid").asBoolean()).as(c.getKey()).isFalse();
            JsonNode issue = errorAt(report, "src_1");
            assertThat(issue).as(c.getKey() + " " + report).isNotNull();
            assertThat(issue.path("field").asString()).as(c.getKey())
                    .startsWith("definition.nodes[1].config.profile_filter");
            assertProblem(submitRaw(editor, id), 400, "VALIDATION_FAILED");
        }
        // 對照組：正確的寫法通過
        String id = newDraft(editor, waitJourney(ev, segment(seg, true)));
        assertThat(ok(validateRaw(editor, id), 200).path("errors").toString()).isEqualTo("[]");
    }

    @Test
    void segmentLeafElsewhere_isRejected() throws Exception {
        String seg = cityAudience("taipei_5");
        String ev = "evt_else_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        Actor editor = actor("EDITOR");

        String inEventFilter = newDraft(editor, def(obj(), start("src_1"),
                source(ev, "end_1", "event_filter", segment(seg, true)), end("end_1")));
        assertThat(errorAt(ok(validateRaw(editor, inEventFilter), 200), "src_1")).isNotNull();

        String inGlobalExit = newDraft(editor, def(
                obj("global_exit", obj("conditions", List.of(segment(seg, true)))),
                start("src_1"), source(ev, "end_1"), end("end_1")));
        assertThat(ok(validateRaw(editor, inGlobalExit), 200).path("valid").asBoolean()).isFalse();
    }

    @Test
    void adminKeyCreate_acceptsProfileFilter_andApplies() throws Exception {
        String seg = cityAudience("taipei_6");
        String ev = "evt_key_" + uniq();
        String journey = ok(key("POST", "/api/v1/journeys", waitJourney(ev, segment(seg, true))), 201)
                .path("journey_id")
                .asString();
        String in = person("city", "taipei_6");
        String out = person("city", "elsewhere");

        send(ev, in);
        send(ev, out);

        assertThat(enrollments(journey, in)).hasSize(1);
        assertThat(enrollments(journey, out)).isEmpty();
    }

    @Test
    void slowMembershipQuery_timesOut_doesNotStallDispatch_andIsRetried() throws Exception {
        String seg = cityAudience("taipei_7");
        String slow = "evt_slow_" + uniq();
        String plain = "evt_plain_" + uniq();
        DictionarySetup.enableEvent(port, slow);
        DictionarySetup.enableEvent(port, plain);
        String filtered = publish(waitJourney(slow, segment(seg, true)));
        String unfiltered = publish(waitJourney(plain, null));
        String p = person("city", "taipei_7");

        AutoCloseable lock = lockProfiles();
        CompletableFuture<Void> dispatch;
        try {
            ingest(slow, p);
            ingest(plain, p);
            dispatch = CompletableFuture.runAsync(dispatcher::runOnce);
            try {
                dispatch.get(30, TimeUnit.SECONDS);
            } catch (java.util.concurrent.TimeoutException e) {
                throw new AssertionError("單人判斷沒有逾時：事件派發被卡住超過 30 秒", e);
            }
            assertThat(enrollments(filtered, p)).as("查詢失敗不得建立旅程進度").isEmpty();
            assertThat(enrollments(unfiltered, p)).as("其他事件照常派發").hasSize(1);
        } finally {
            lock.close();
        }

        dispatcher.runOnce();
        assertThat(enrollments(filtered, p)).as("查詢失敗算派發失敗，照事件重試").hasSize(1);
    }
}
