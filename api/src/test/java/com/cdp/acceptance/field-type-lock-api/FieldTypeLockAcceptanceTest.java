package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp.Resp;

/** fields.md §4、journeys.md §4.2「固定版本」：受眾最新版本已不用此欄位，旅程固定的版本還在用時不能改型別。 */
class FieldTypeLockAcceptanceTest extends FieldTypeLockBase {

    // ---------- (a) 上線旅程的最新版本 ----------

    @Test
    void latestVersionOfLiveJourney_blocks_untilRepublished() throws Exception {
        String f = field();
        String name = "高價值" + uniq();
        String seg = named(name, unrelated());
        redefine(seg, uses(f)); // 固定的是第 2 版
        String ev = event();
        Map<String, Object> journey = conditionJourney(ev, segment(seg, true));
        String id = publish(journey);
        redefine(seg, unrelated());

        assertThat(blocked(f)).isEqualTo(journeysOnly(onLatest(journey, name, 2))).doesNotContain(id, seg);

        publishNext(id, conditionJourney(ev, segment(seg, true))); // 改用新版受眾，沒有進行中的客戶

        changeable(f);
    }

    @Test
    void onlyTypeChangeIsBlocked_otherEditsStillWork() throws Exception {
        String f = field();
        String seg = audience(uses(f));
        publish(conditionJourney(event(), segment(seg, true)));
        redefine(seg, unrelated());
        String fieldId = fieldDefinition(null, f).path("field_id").asString();

        ok(patch(fieldId, obj("data_type", "STRING", "description", "型別沒變")), 200);
        ok(patch(fieldId, obj("display_name", "改名" + uniq())), 200);
        // 同一個請求帶了不能改的型別：整個請求不生效
        assertProblem(patch(fieldId, obj("data_type", "NUMBER", "description", "不應寫入")), 409, "FIELD_IN_USE");
        assertThat(fieldDefinition(null, f).path("description").asString()).isEqualTo("型別沒變");
    }

    @Test
    void indirectReference_namesTheAudienceThatUsesTheField() throws Exception {
        String f = field();
        String innerName = "b_inner_" + uniq();
        String inner = named(innerName, uses(f));
        String outer = named("a_outer_" + uniq(), audienceDef(segment(inner, true)));
        Map<String, Object> journey = conditionJourney(event(), segment(outer, true));
        publish(journey);
        redefine(inner, unrelated());

        assertThat(blocked(f)).isEqualTo(journeysOnly(onLatest(journey, innerName, 1)));
    }

    @Test
    void referenceThroughExclusion_blocks() throws Exception {
        String f = field();
        String excludedName = "排除名單" + uniq();
        String excluded = named(excludedName, uses(f));
        DictionarySetup.enableProfileField(port, "city");
        String outer = audience(audienceDef(attr("city", "EQ", "x"), excluded));
        Map<String, Object> journey = waitJourney(event(), segment(outer, true));
        publish(journey);
        redefine(excluded, unrelated());

        assertThat(blocked(f)).isEqualTo(journeysOnly(onLatest(journey, excludedName, 1)));
    }

    @Test
    void eventPropertyUsedByPinnedVersion_blocks() throws Exception {
        String bought = "evt_prop_" + uniq();
        String prop = "p_" + uniq();
        DictionarySetup.enableField(port, bought, prop, "STRING", "PUBLIC");
        String name = "行為受眾" + uniq();
        Map<String, Object> behavior = obj(
                "type", "behavior", "event", bought, "occurrence", "ANY",
                "event_filter", attr("properties." + prop, "EQ", "x"));
        String seg = named(name, audienceDef(behavior));
        Map<String, Object> journey = conditionJourney(event(), segment(seg, true));
        publish(journey);
        redefine(seg, unrelated());
        String fieldId = fieldDefinition(bought, prop).path("field_id").asString();

        Resp r = patch(fieldId, obj("data_type", "NUMBER"));

        assertProblem(r, 409, "FIELD_IN_USE");
        assertThat(r.json().path("detail").asString()).isEqualTo(journeysOnly(onLatest(journey, name, 1)));
    }

    @Test
    void sameJourneyWithSeveralAudiences_takesFirstByNameAmongThoseUsingTheField() throws Exception {
        String f = field();
        String tail = uniq();
        String second = "c_" + tail;
        String first = "b_" + tail;
        String segSecond = named(second, uses(f)); // 先建名稱在後的：不能依建立順序
        String segFirst = named(first, uses(f));
        String bystander = named("a_" + tail, unrelated()); // 名稱最前但沒用此欄位
        Map<String, Object> journey = conditionJourney(event(),
                group("AND", segment(segSecond, true), segment(bystander, true), segment(segFirst, true)));
        publish(journey);
        redefine(segSecond, unrelated());
        redefine(segFirst, unrelated());

        assertThat(blocked(f)).isEqualTo(journeysOnly(onLatest(journey, first, 1)));
    }

    // ---------- (b) 舊版本還有客戶在進行 ----------

    @Test
    void oldVersionWithCustomersInProgress_blocks_untilTheyFinish() throws Exception {
        String f = field();
        String name = "舊版受眾" + uniq();
        String seg = named(name, uses(f));
        String ev = event();
        Map<String, Object> journey = waitJourney(ev, segment(seg, true));
        String id = publish(journey);
        String enrollment = waitingCustomer(ev, id, f);
        Map<String, Object> next = waitJourney(ev, null);
        publishNext(id, next);
        redefine(seg, unrelated());

        // 旅程名稱取哪一版不在本單範圍：兩版只差名稱，任一皆可
        assertThat(blocked(f)).isIn(journeysOnly(onOld(journey, name, 1)), journeysOnly(onOld(next, name, 1)));

        finishWaiting(enrollment);

        changeable(f);
    }

    @Test
    void oldVersionWithIndirectReference_blocks_untilTheyFinish() throws Exception {
        String f = field();
        String innerName = "內層" + uniq();
        String inner = named(innerName, uses(f));
        String outer = audience(audienceDef(segment(inner, true)));
        String ev = event();
        Map<String, Object> journey = waitJourney(ev, segment(outer, true));
        String id = publish(journey);
        String enrollment = waitingCustomer(ev, id, f);
        Map<String, Object> next = waitJourney(ev, null);
        next.put("name", journey.get("name"));
        publishNext(id, next);
        redefine(inner, unrelated());

        assertThat(blocked(f)).isEqualTo(journeysOnly(onOld(journey, innerName, 1)));

        finishWaiting(enrollment);

        changeable(f);
    }

    @Test
    void oldVersionWithoutCustomers_doesNotCountCustomersOfTheNewVersion() throws Exception {
        String f = field();
        String seg = audience(uses(f));
        String ev = event();
        String id = publish(waitJourney(ev, segment(seg, true)));
        publishNext(id, waitJourney(ev, null));
        redefine(seg, unrelated());
        waitingCustomer(ev, id, f); // 新版本（不用此受眾）的客戶

        changeable(f);
    }

    // ---------- (c) 送審中的草稿 ----------

    @Test
    void draftInReview_blocks_untilWithdrawn() throws Exception {
        String f = field();
        String name = "送審受眾" + uniq();
        String seg = named(name, uses(f));
        Actor editor = actor("EDITOR");
        Map<String, Object> journey = conditionJourney(event(), segment(seg, true));
        String[] review = pending(editor, journey);
        redefine(seg, unrelated());

        assertThat(blocked(f)).isEqualTo(journeysOnly(inReview(journey, name, 1)));

        ok(as(editor, "POST", "/api/v1/journeys/" + review[0] + "/reviews/" + review[1] + "/withdraw", obj()), 200);

        changeable(f);
    }

    @Test
    void draftInReviewWithIndirectReference_blocks_untilRejected() throws Exception {
        String f = field();
        String innerName = "內層" + uniq();
        String inner = named(innerName, uses(f));
        String outer = audience(audienceDef(segment(inner, true)));
        Map<String, Object> journey = waitJourney(event(), segment(outer, true));
        String[] review = pending(actor("EDITOR"), journey);
        redefine(inner, unrelated());

        assertThat(blocked(f)).isEqualTo(journeysOnly(inReview(journey, innerName, 1)));

        ok(as(actor("ADMIN"), "POST", "/api/v1/journeys/" + review[0] + "/reviews/" + review[1] + "/reject",
                obj("reason", "退回")), 200);

        changeable(f);
    }

    @Test
    void unsubmittedDraftDoesNotCount() throws Exception {
        String f = field();
        String seg = audience(uses(f));
        newDraft(actor("EDITOR"), conditionJourney(event(), segment(seg, true)));
        redefine(seg, unrelated());

        changeable(f);
    }

    // ---------- 同一旅程符合多項：(a)、(c)、(b) 取第一項，旅程只列一次 ----------

    @Test
    void latestBeatsInReview() throws Exception {
        String f = field();
        String liveName = "z_live_" + uniq();
        String live = named(liveName, uses(f));
        String draftOnly = named("a_draft_" + uniq(), uses(f));
        String ev = event();
        Map<String, Object> journey = conditionJourney(ev, segment(live, true));
        String id = publish(journey);
        Map<String, Object> next = conditionJourney(ev, segment(draftOnly, true));
        next.put("name", journey.get("name"));
        pendingNext(actor("EDITOR"), id, next);
        redefine(live, unrelated());
        redefine(draftOnly, unrelated());

        assertThat(blocked(f)).isEqualTo(journeysOnly(onLatest(journey, liveName, 1)));
    }

    @Test
    void inReviewBeatsOldVersion() throws Exception {
        String f = field();
        String oldOnly = named("a_old_" + uniq(), uses(f));
        String draftName = "z_draft_" + uniq();
        String draftOnly = named(draftName, uses(f));
        String ev = event();
        Map<String, Object> journey = waitJourney(ev, segment(oldOnly, true));
        String id = publish(journey);
        waitingCustomer(ev, id, f);
        Map<String, Object> second = waitJourney(ev, null);
        second.put("name", journey.get("name"));
        publishNext(id, second);
        Map<String, Object> third = waitJourney(ev, segment(draftOnly, true));
        third.put("name", journey.get("name"));
        pendingNext(actor("EDITOR"), id, third);
        redefine(oldOnly, unrelated());
        redefine(draftOnly, unrelated());

        assertThat(blocked(f)).isEqualTo(journeysOnly(inReview(journey, draftName, 1)));
    }

    // ---------- 受眾與旅程併列 ----------

    @Test
    void audienceOnly_keepsTheAudienceSentence() throws Exception {
        String f = field();
        String name = "只有受眾" + uniq();
        named(name, uses(f));

        assertThat(blocked(f)).isEqualTo("受眾正在使用這個欄位，不能改型別：" + name);
    }

    @Test
    void audienceAndJourney_areListedSeparately() throws Exception {
        String f = field();
        String pinnedName = "固定版" + uniq();
        String pinnedSeg = named(pinnedName, uses(f));
        String currentName = "目前版" + uniq();
        Map<String, Object> journey = conditionJourney(event(), segment(pinnedSeg, true));
        publish(journey);
        redefine(pinnedSeg, unrelated());
        named(currentName, uses(f));

        assertThat(blocked(f)).isEqualTo("受眾和旅程正在使用這個欄位，不能改型別。受眾：" + currentName
                + "。旅程：" + onLatest(journey, pinnedName, 1));
    }

    // ---------- 上限 5 個 ----------

    @Test
    void listsAtMostFiveJourneys() throws Exception {
        String f = field();
        String name = "共用受眾" + uniq();
        String seg = named(name, uses(f));
        String ev = event();
        List<String> journeys = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            Map<String, Object> journey = conditionJourney(ev, segment(seg, true));
            ok(key("POST", "/api/v1/journeys", journey), 201);
            journeys.add(onLatest(journey, name, 1));
        }
        redefine(seg, unrelated());

        String detail = blocked(f);

        assertThat(detail).startsWith("旅程正在使用這個欄位，不能改型別：");
        assertThat(journeys.stream().filter(detail::contains)).hasSize(5);
        assertThat(detail.split("固定用受眾", -1)).hasSize(5 + 1);
    }

    @Test
    void listsAtMostFiveAudiencesAndFiveJourneys() throws Exception {
        String f = field();
        String ev = event();
        List<String> audiences = new ArrayList<>();
        List<String> segments = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            String name = "上限" + i + "_" + uniq();
            audiences.add(name);
            segments.add(named(name, uses(f)));
        }
        List<String> journeys = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            Map<String, Object> journey = conditionJourney(ev, segment(segments.get(0), true));
            ok(key("POST", "/api/v1/journeys", journey), 201);
            journeys.add(onLatest(journey, audiences.get(0), 1));
        }

        String detail = blocked(f);

        assertThat(detail).startsWith("受眾和旅程正在使用這個欄位，不能改型別。受眾：").contains("。旅程：");
        String audiencePart = detail.substring(0, detail.indexOf("。旅程："));
        assertThat(audiences.stream().filter(audiencePart::contains)).hasSize(5);
        assertThat(journeys.stream().filter(detail::contains)).hasSize(5);
        assertThat(detail.split("固定用受眾", -1)).hasSize(5 + 1);
    }

    // ---------- 可以改型別 ----------

    @Test
    void journeyOwnConditionsDoNotCount() throws Exception {
        String f = field();
        String seg = audience(unrelated());
        String ev = event();
        Map<String, Object> direct =
                conditionJourney(ev, group("AND", attr(f, "EQ", "abc"), segment(seg, true)));
        String id = publish(direct);
        pendingNext(actor("EDITOR"), id, direct);
        pending(actor("EDITOR"), conditionJourney(ev, attr(f, "EQ", "abc")));

        changeable(f);
    }

    @Test
    void stoppedJourneyDoesNotCount_evenWithOldVersionCustomersAndPendingReview() throws Exception {
        String f = field();
        String seg = audience(uses(f));
        String ev = event();
        String id = publish(waitJourney(ev, segment(seg, true)));
        waitingCustomer(ev, id, f);
        publishNext(id, waitJourney(ev, segment(seg, true)));
        pendingNext(actor("EDITOR"), id, waitJourney(ev, segment(seg, true)));
        redefine(seg, unrelated());
        assertThat(changeType(f).status()).isEqualTo(409);

        stop(id);

        changeable(f);
    }
}
