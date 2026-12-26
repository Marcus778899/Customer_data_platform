package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

/** journeys.md §4.2「字典檢查」、fields.md §3、§4：validate、送審、核准要求用到的事件與欄位是 ACTIVE。 */
class DictionaryCheckAcceptanceTest extends AudienceJourneyBase {

    private record Case(String label, Map<String, Object> definition, String nodeId, String fieldPrefix) {}

    /** validate 與送審都擋下，指出節點與欄位，訊息提到欄位管理；存草稿不擋。 */
    private void assertBlocked(Case c) throws Exception {
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, c.definition());
        JsonNode report = ok(validateRaw(editor, id), 200);
        assertThat(report.path("valid").asBoolean()).as(c.label()).isFalse();
        assertIssue(c, report);
        var submitted = submitRaw(editor, id);
        assertProblem(submitted, 400, "VALIDATION_FAILED");
        assertIssue(c, submitted.json());
    }

    private void assertIssue(Case c, JsonNode report) {
        boolean found = false;
        for (JsonNode e : report.path("errors")) {
            if (java.util.Objects.equals(c.nodeId(), e.path("node_id").asString(null))
                    && e.path("field").asString().startsWith(c.fieldPrefix())) {
                found = true;
                assertThat(e.path("message").asString()).as(c.label()).contains("欄位管理");
                assertThat(e.path("rule").isNull()).as(c.label() + " rule").isTrue();
            }
        }
        assertThat(found).as(c.label() + " " + report).isTrue();
    }

    private static Map<String, Object> waitEvent(String event, Object filter) {
        Map<String, Object> config = obj("event_name", event, "timeout", "PT1H");
        if (filter != null) config.put("event_filter", filter);
        return node("wait_ev", "WaitForEventNode", config, obj("occurred", "end_1", "timeout", "end_1"));
    }

    @Test
    void unregisteredEventsAndFields_areBlocked_pointingAtNodeAndField() throws Exception {
        String on = "evt_on_" + uniq();
        String off = "evt_off_" + uniq();
        DictionarySetup.enableEvent(port, on);
        DictionarySetup.enableProfileField(port, "city");

        List<Case> cases = List.of(
                new Case("進入事件", waitJourney(off, null), "src_1", "definition.nodes[1]"),
                new Case("等待事件",
                        def(obj(), start("src_1"), source(on, "wait_ev"), waitEvent(off, null), end("end_1")),
                        "wait_ev", "definition.nodes[2]"),
                new Case("event_filter 的屬性",
                        def(obj(), start("src_1"),
                                source(on, "end_1", "event_filter", attr("properties.nope", "EQ", "1")), end("end_1")),
                        "src_1", "definition.nodes[1].config.event_filter.field"),
                new Case("條件的客戶屬性",
                        conditionJourney(on, attr("f_" + uniq(), "EQ", "1")),
                        "cond_1", "definition.nodes[2].config.condition.field"),
                new Case("條件的觸發事件屬性",
                        conditionJourney(on, group("AND",
                                attr("city", "EQ", "1"), attr("trigger.properties.nope", "EQ", "1"))),
                        "cond_1", "definition.nodes[2].config.condition.children[1].field"),
                new Case("goal 事件",
                        def(obj("goal", obj("goal_id", "g", "condition", obj("type", "event", "event", off),
                                        "window", "P7D")),
                                start("src_1"), source(on, "end_1"), end("end_1")),
                        null, "definition.settings.goal"),
                new Case("global_exit 事件",
                        def(obj("global_exit", obj("conditions", List.of(obj("type", "event", "event", off)))),
                                start("src_1"), source(on, "end_1"), end("end_1")),
                        null, "definition.settings.global_exit"));
        for (Case c : cases) assertBlocked(c);
    }

    @Test
    void pendingAndDisabledDefinitions_areBlocked_untilEnabled() throws Exception {
        String ev = "evt_p_" + uniq();
        // 事件進來過、尚未啟用（PENDING）
        ingest(ev, person("city", "x"), "amount", 1);
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, waitJourney(ev, null));
        assertThat(ok(validateRaw(editor, id), 200).path("valid").asBoolean()).isFalse();

        DictionarySetup.enableEvent(port, ev);
        assertThat(ok(validateRaw(editor, id), 200).path("errors").toString()).isEqualTo("[]");

        ok(key("PATCH", "/api/v1/event-definitions/" + ev, obj("status", "DISABLED")), 200);
        assertThat(ok(validateRaw(editor, id), 200).path("valid").asBoolean()).as("停用後新引用要擋").isFalse();
    }

    @Test
    void triggerProperty_needsToBeActiveOnAnyOneSourceEvent() throws Exception {
        String a = "evt_a_" + uniq();
        String b = "evt_b_" + uniq();
        DictionarySetup.enableEvent(port, a);
        DictionarySetup.enableEventField(port, b, "coupon");
        Map<String, Object> def = def(obj(),
                node("start", "StartNode", obj(), obj("next", List.of("src_1", "src_2"))),
                source(a, "cond_1"),
                node("src_2", "EventSourceNode", obj("event_name", b), obj("next", "cond_1")),
                node("cond_1", "ConditionNode",
                        obj("condition", attr("trigger.properties.coupon", "IS_NOT_NULL", null)),
                        obj("yes", "end_1", "no", "end_1")),
                end("end_1"));
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, def);

        assertThat(ok(validateRaw(editor, id), 200).path("errors").toString()).isEqualTo("[]");
    }

    @Test
    void approve_rechecksDictionary_andReviewStaysPending() throws Exception {
        String ev = "evt_ap_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        Actor editor = actor("EDITOR");
        Actor admin = actor("ADMIN");
        String id = newDraft(editor, waitJourney(ev, null));
        String review = submit(editor, id);
        ok(key("PATCH", "/api/v1/event-definitions/" + ev, obj("status", "DISABLED")), 200);

        assertProblem(approveRaw(admin, id, review), 400, "VALIDATION_FAILED");

        assertThat(ok(key("GET", "/api/v1/journeys/" + id, null), 200).path("review_status").asString())
                .isEqualTo("PENDING");
    }

    @Test
    void definitionsAlreadyLive_maybeKeptAfterDisabling_butNotByOtherJourneys() throws Exception {
        String ev = "evt_live_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        String live = publish(waitJourney(ev, null));
        ok(key("PATCH", "/api/v1/event-definitions/" + ev, obj("status", "DISABLED")), 200);

        publishNext(live, waitJourney(ev, null));
        assertThat(ok(key("GET", "/api/v1/journeys/" + live, null), 200).path("latest_version").asInt())
                .isEqualTo(2);

        assertBlocked(new Case("別的旅程新引用停用事件", waitJourney(ev, null), "src_1", "definition.nodes[1]"));
    }

    @Test
    void adminKeyCreate_isNotChecked() throws Exception {
        String ev = "evt_free_" + uniq();

        ok(key("POST", "/api/v1/journeys", waitJourney(ev, null)), 201);
    }

    @Test
    void restrictedField_onlyAdminMayUseIt() throws Exception {
        String ev = "evt_r_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        String secret = "f_" + uniq();
        DictionarySetup.enableField(port, null, secret, "NUMBER", "RESTRICTED");
        Map<String, Object> def = conditionJourney(ev, attr(secret, "GT", 1));
        Actor editor = actor("EDITOR");
        Actor admin = actor("ADMIN");
        String id = newDraft(editor, def);

        assertThat(ok(validateRaw(editor, id), 200).path("valid").asBoolean()).isFalse();
        assertProblem(submitRaw(editor, id), 400, "VALIDATION_FAILED");
        assertThat(ok(validateRaw(admin, id), 200).path("errors").toString()).isEqualTo("[]");
        ok(submitRaw(admin, id), 201);
    }

    // ---------- 訊息用顯示名稱（派工單追加） ----------

    /** 以指定的顯示名稱啟用事件。 */
    private void eventNamed(String eventName, String displayName) throws Exception {
        ok(key("POST", "/api/v1/event-definitions",
                obj("event_name", eventName, "display_name", displayName)), 201);
    }

    /** 以指定的顯示名稱啟用欄位（eventName 為 null = 客戶屬性），回傳 field_id。 */
    private String fieldNamed(String eventName, String code, String displayName, String sensitivity)
            throws Exception {
        Map<String, Object> body = obj("scope", eventName == null ? "PROFILE" : "EVENT", "key", code,
                "display_name", displayName, "data_type", "STRING", "sensitivity", sensitivity);
        if (eventName != null) body.put("event_name", eventName);
        return ok(key("POST", "/api/v1/fields", body), 201).path("field_id").asString();
    }

    private void disableField(String fieldId) throws Exception {
        ok(key("PATCH", "/api/v1/fields/" + fieldId, obj("status", "DISABLED")), 200);
    }

    /** 新草稿 validate，回傳指向該節點的錯誤訊息。 */
    private String messageAt(Actor editor, Map<String, Object> definition, String nodeId) throws Exception {
        JsonNode report = ok(validateRaw(editor, newDraft(editor, definition)), 200);
        JsonNode issue = errorAt(report, nodeId);
        assertThat(issue).as(report.toString()).isNotNull();
        return issue.path("message").asString();
    }

    @Test
    void messages_useDisplayNames_andFallBackToCodeWhenThereIsNone() throws Exception {
        Actor editor = actor("EDITOR");
        String on = "evt_dn_on_" + uniq();
        DictionarySetup.enableEvent(port, on);

        String off = "evt_dn_off_" + uniq();
        String eventLabel = "完成結帳" + uniq();
        eventNamed(off, eventLabel);
        ok(key("PATCH", "/api/v1/event-definitions/" + off, obj("status", "DISABLED")), 200);
        assertThat(messageAt(editor, waitJourney(off, null), "src_1"))
                .contains(eventLabel).doesNotContain(off).contains("欄位管理");

        String field = "f_" + uniq();
        String fieldLabel = "門市代碼" + uniq();
        disableField(fieldNamed(null, field, fieldLabel, "PUBLIC"));
        assertThat(messageAt(editor, conditionJourney(on, attr(field, "EQ", "1")), "cond_1"))
                .contains(fieldLabel).doesNotContain(field).contains("欄位管理");

        String secret = "f_" + uniq();
        String secretLabel = "身分證號" + uniq();
        fieldNamed(null, secret, secretLabel, "RESTRICTED");
        assertThat(messageAt(editor, conditionJourney(on, attr(secret, "EQ", "1")), "cond_1"))
                .contains(secretLabel).doesNotContain(secret);

        // 查不到名稱：沒登記過的欄位、進來過但沒啟用的事件
        String unknownField = "f_" + uniq();
        assertThat(messageAt(editor, conditionJourney(on, attr(unknownField, "EQ", "1")), "cond_1"))
                .contains(unknownField);
        String pending = "evt_dn_pending_" + uniq();
        ingest(pending, person("city", "x"));
        assertThat(messageAt(editor, waitJourney(pending, null), "src_1")).contains(pending);
    }

    @Test
    void eventPropertyMessages_nameTheEventTheyBelongTo() throws Exception {
        Actor editor = actor("EDITOR");
        String ev = "evt_dn_prop_" + uniq();
        String eventLabel = "加入購物車" + uniq();
        eventNamed(ev, eventLabel);
        String code = "p_" + uniq();
        String fieldLabel = "優惠券" + uniq();
        disableField(fieldNamed(ev, code, fieldLabel, "PUBLIC"));

        Map<String, Object> filtered = def(obj(), start("src_1"),
                source(ev, "end_1", "event_filter", attr("properties." + code, "EQ", "1")), end("end_1"));
        assertThat(messageAt(editor, filtered, "src_1"))
                .contains(fieldLabel, eventLabel).doesNotContain(code);
        assertThat(messageAt(editor, conditionJourney(ev, attr("trigger.properties." + code, "EQ", "1")), "cond_1"))
                .contains(fieldLabel, eventLabel).doesNotContain(code);

        String unknown = "p_" + uniq();
        Map<String, Object> unregistered = def(obj(), start("src_1"),
                source(ev, "end_1", "event_filter", attr("properties." + unknown, "EQ", "1")), end("end_1"));
        assertThat(messageAt(editor, unregistered, "src_1")).contains(unknown, eventLabel);
    }

    @Test
    void audienceSourceNode_isValidatedButNotYetSupported() throws Exception {
        DictionarySetup.enableProfileField(port, "city");
        String seg = audience(audienceDef(attr("city", "EQ", "asrc")));
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, audienceSourceJourney(obj("segment_id", seg), obj()));

        var submitted = submitRaw(editor, id);
        assertProblem(submitted, 400, "VALIDATION_FAILED");
        JsonNode issue = errorAt(submitted.json(), "asrc_1");
        assertThat(issue).as(submitted.body()).isNotNull();
        assertThat(issue.path("message").asString()).contains("尚未支援");

        // 節點設定照樣檢查（journeys.md §4、§4.2）
        Map<String, Map<String, Object>> bad = new LinkedHashMap<>();
        bad.put("缺 segment_id", obj());
        bad.put("受眾不存在", obj("segment_id", "01JF0SEGMENT00000000000ZZ"));
        bad.put("debounce 太短", obj("segment_id", seg, "debounce", "PT1M"));
        for (var c : bad.entrySet()) {
            String d = newDraft(editor, audienceSourceJourney(c.getValue(), obj()));
            JsonNode report = ok(validateRaw(editor, d), 200);
            boolean onConfig = false;
            for (JsonNode e : report.path("errors")) {
                onConfig |= e.path("field").asString().startsWith("definition.nodes[1].config")
                        && !e.path("message").asString().contains("尚未支援");
            }
            assertThat(onConfig).as(c.getKey() + " " + report).isTrue();
        }
        String dedup = newDraft(editor, audienceSourceJourney(obj("segment_id", seg),
                obj("reentry", obj("mode", "DEDUP_KEY", "dedup_key_path", "$.trigger.properties.cart_id"))));
        JsonNode report = ok(validateRaw(editor, dedup), 200);
        boolean onReentry = false;
        for (JsonNode e : report.path("errors")) onReentry |= e.path("field").asString().contains("reentry");
        assertThat(onReentry).as("受眾入口不能搭配 DEDUP_KEY：" + report).isTrue();
    }

    static Map<String, Object> audienceSourceJourney(Map<String, Object> config, Map<String, Object> settings) {
        return def(settings, start("asrc_1"),
                node("asrc_1", "AudienceSourceNode", config, obj("next", "end_1")), end("end_1"));
    }
}
