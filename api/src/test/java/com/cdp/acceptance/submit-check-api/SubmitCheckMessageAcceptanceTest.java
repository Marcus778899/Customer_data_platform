package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/**
 * 派工單 submit-check-api；journeys.md §4.2「字典檢查」的判斷順序表：旅程沒有任何進入事件可以比對時，事件屬性條件的
 * message 改寫下一步；錯誤碼、field、node_id、rule 與通過與否不變。
 */
class SubmitCheckMessageAcceptanceTest extends AudienceJourneyBase {

    /** 表的第 2 句：用受眾進入。 */
    private static final String AUDIENCE_ONLY =
            "條件用到事件的屬性，但這個旅程用受眾進入，沒有事件可以比對。請改選客戶資料的欄位，或移除這個條件。";

    /** 表的第 3 句：還沒選進入事件。 */
    private static final String NO_EVENT_YET = "條件用到事件的屬性，但還沒選進入旅程的事件。請先選事件。";

    private static final String EVENT_NAME_REQUIRED = "事件名稱必填。";
    private static final String SOURCE_REQUIRED = "旅程需要至少一個事件來源（EventSourceNode）。";
    private static final String EXIT_FIELD = "definition.settings.global_exit.conditions[0].field";

    private record Expected(String field, String nodeId, String message) {}

    // ---------- 只有受眾入口：第 2 句 ----------

    @Test
    void audienceOnlyEntry_tellsToUseProfileFieldOrRemove() throws Exception {
        String seg = someAudience();
        // 這個屬性在某個事件上是啟用的：旅程沒有進入事件，一樣比對不到
        String ev = "evt_sc_" + uniq();
        String code = "p_" + uniq();
        DictionarySetup.enableEventField(port, ev, code);
        Actor editor = actor("EDITOR");
        Actor admin = actor("ADMIN");

        for (String key : List.of(code, "p_" + uniq())) {
            String id = newDraft(editor, journey(obj(), List.of(audienceEntry("asrc_1", seg)), trigger(key)));
            Expected expected = new Expected(conditionField(1), "cond_1", AUDIENCE_ONLY);

            assertExactly(editor, id, expected);
            assertExactly(admin, id, expected);
        }
    }

    @Test
    void twoAudienceEntries_giveTheSameSentence() throws Exception {
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, journey(
                obj(),
                List.of(audienceEntry("asrc_1", someAudience()), audienceEntry("asrc_2", someAudience())),
                trigger("amount")));

        assertExactly(editor, id, new Expected(conditionField(2), "cond_1", AUDIENCE_ONLY));
    }

    // ---------- 沒有可比對的事件且不是受眾進入：第 3 句 ----------

    @Test
    void eventEntryWithoutAnEvent_asksToPickAnEvent_alongsideRequiredName() throws Exception {
        Actor editor = actor("EDITOR");
        Actor admin = actor("ADMIN");

        // null、空字串、只有空白
        for (String eventName : new String[] {null, "", "   "}) {
            String id = newDraft(editor, journey(obj(), List.of(eventEntry("src_1", eventName)), trigger("amount")));
            Expected required =
                    new Expected("definition.nodes[1].config.event_name", "src_1", EVENT_NAME_REQUIRED);
            Expected condition = new Expected(conditionField(1), "cond_1", NO_EVENT_YET);

            assertExactly(editor, id, required, condition);
            assertExactly(admin, id, required, condition);
        }
    }

    @Test
    void blankEventEntryPlusAudienceEntry_asksToPickAnEvent() throws Exception {
        String seg = someAudience();
        Actor editor = actor("EDITOR");

        for (String eventName : new String[] {null, "  "}) {
            String id = newDraft(editor, journey(
                    obj(),
                    List.of(eventEntry("src_1", eventName), audienceEntry("asrc_1", seg)),
                    trigger("amount")));

            assertExactly(
                    editor,
                    id,
                    new Expected("definition.nodes[1].config.event_name", "src_1", EVENT_NAME_REQUIRED),
                    new Expected(conditionField(2), "cond_1", NO_EVENT_YET));
        }
    }

    @Test
    void noEntryNodeYet_asksToPickAnEvent() throws Exception {
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, def(obj(),
                start("cond_1"),
                condition(trigger("amount")),
                end("end_1")));
        Expected expected = new Expected("definition.nodes[1].config.condition.field", "cond_1", NO_EVENT_YET);

        JsonNode report = ok(validateRaw(editor, id), 200);
        assertThat(report.path("valid").asBoolean()).isFalse();
        assertIssue(report, expected);
        assertThat(messages(report)).contains(SOURCE_REQUIRED);

        Resp submitted = submitRaw(editor, id);
        assertProblem(submitted, 400, "VALIDATION_FAILED");
        assertIssue(submitted.json(), expected);
        assertThat(messages(submitted.json())).contains(SOURCE_REQUIRED);
    }

    // ---------- 選了事件：不是例外 ----------

    @Test
    void selectedEventWithTheProperty_passes_withOrWithoutAudienceEntry() throws Exception {
        String seg = someAudience();
        String ev = "evt_sc_" + uniq();
        String code = "p_" + uniq();
        DictionarySetup.enableEventField(port, ev, code);
        Actor editor = actor("EDITOR");

        List<List<Map<String, Object>>> entries = List.of(
                List.of(eventEntry("src_1", ev)),
                List.of(eventEntry("src_1", ev), audienceEntry("asrc_1", seg)));
        for (List<Map<String, Object>> e : entries) {
            String id = newDraft(editor, journey(obj(), e, trigger(code)));

            JsonNode report = ok(validateRaw(editor, id), 200);
            assertThat(report.path("errors").toString()).isEqualTo("[]");
            assertThat(report.path("valid").asBoolean()).isTrue();
            ok(submitRaw(editor, id), 201);
        }
    }

    @Test
    void selectedEventWithoutTheProperty_keepsTheOriginalSentence_withOrWithoutAudienceEntry() throws Exception {
        String seg = someAudience();
        String ev = "evt_sc_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        String code = "p_" + uniq();
        Actor editor = actor("EDITOR");

        String only = newDraft(editor, journey(obj(), List.of(eventEntry("src_1", ev)), trigger(code)));
        assertExactly(editor, only, new Expected(conditionField(1), "cond_1", notEnabled(code, ev)));

        String both = newDraft(editor, journey(
                obj(), List.of(eventEntry("src_1", ev), audienceEntry("asrc_1", seg)), trigger(code)));
        assertExactly(editor, both, new Expected(conditionField(2), "cond_1", notEnabled(code, ev)));
    }

    @Test
    void severalEventEntries_onlyTheSelectedOnesCount() throws Exception {
        String a = "evt_sc_a_" + uniq();
        String b = "evt_sc_b_" + uniq();
        String code = "p_" + uniq();
        DictionarySetup.enableEventField(port, a, code);
        DictionarySetup.enableEvent(port, b);
        String missing = "p_" + uniq();
        Actor editor = actor("EDITOR");
        Expected required = new Expected("definition.nodes[2].config.event_name", "src_2", EVENT_NAME_REQUIRED);
        List<Map<String, Object>> oneSelected = List.of(eventEntry("src_1", a), eventEntry("src_2", null));

        String has = newDraft(editor, journey(obj(), oneSelected, trigger(code)));
        assertExactly(editor, has, required);

        String lacks = newDraft(editor, journey(obj(), oneSelected, trigger(missing)));
        assertExactly(editor, lacks, required,
                new Expected(conditionField(2), "cond_1", notEnabled(missing, a)));

        String twoSelected = newDraft(editor, journey(
                obj(), List.of(eventEntry("src_1", a), eventEntry("src_2", b)), trigger(missing)));
        assertExactly(editor, twoSelected, new Expected(
                conditionField(2),
                "cond_1",
                "事件「" + a + "」、「" + b + "」的屬性「" + missing + "」尚未啟用或已停用，請管理員到欄位管理啟用。"));
    }

    // ---------- 退出條件與群組 ----------

    @Test
    void globalExitCondition_getsTheNewSentences_withNullNodeId() throws Exception {
        String seg = someAudience();
        Map<String, Object> settings = obj("global_exit", obj("conditions", List.of(trigger("amount"))));
        String city = newProfileField("STRING");
        Actor editor = actor("EDITOR");

        String audienceOnly = newDraft(editor, journey(
                settings, List.of(audienceEntry("asrc_1", seg)), attr(city, "EQ", "1")));
        assertExactly(editor, audienceOnly, new Expected(EXIT_FIELD, null, AUDIENCE_ONLY));

        String noEvent = newDraft(editor, journey(
                settings, List.of(eventEntry("src_1", null)), attr(city, "EQ", "1")));
        assertExactly(editor, noEvent,
                new Expected("definition.nodes[1].config.event_name", "src_1", EVENT_NAME_REQUIRED),
                new Expected(EXIT_FIELD, null, NO_EVENT_YET));
    }

    @Test
    void everyEventPropertyLeafInAGroup_isReported_profileLeavesAreNot() throws Exception {
        String seg = someAudience();
        String city = newProfileField("STRING");
        Map<String, Object> tree = group("AND",
                trigger("amount"),
                attr(city, "EQ", "1"),
                group("OR", trigger("coupon"), trigger("amount")));
        Map<String, Object> settings = obj("global_exit", obj("conditions", List.of(trigger("amount"))));
        Actor editor = actor("EDITOR");

        String id = newDraft(editor, journey(settings, List.of(audienceEntry("asrc_1", seg)), tree));

        String base = "definition.nodes[2].config.condition.children";
        assertExactly(editor, id,
                new Expected(base + "[0].field", "cond_1", AUDIENCE_ONLY),
                new Expected(base + "[2].children[0].field", "cond_1", AUDIENCE_ONLY),
                new Expected(base + "[2].children[1].field", "cond_1", AUDIENCE_ONLY),
                new Expected(EXIT_FIELD, null, AUDIENCE_ONLY));
    }

    // ---------- 線上版本用過的屬性不沿用到沒有事件的草稿 ----------

    @Test
    void propertyUsedByTheLiveVersion_isNotCarriedIntoADraftWithoutAnEvent() throws Exception {
        String seg = someAudience();
        String ev = "evt_sc_live_" + uniq();
        String code = "p_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        String fieldId = ok(key("POST", "/api/v1/fields", obj(
                        "scope", "EVENT", "event_name", ev, "key", code, "display_name", code,
                        "data_type", "STRING", "sensitivity", "PUBLIC")), 201)
                .path("field_id")
                .asString();
        Map<String, Object> liveDefinition = journey(obj(), List.of(eventEntry("src_1", ev)), trigger(code));
        String id = publish(liveDefinition);
        ok(key("PATCH", "/api/v1/fields/" + fieldId, obj("status", "DISABLED")), 200);
        Actor editor = actor("EDITOR");

        // 對照：同一個事件入口仍可沿用停用的屬性
        int revision = save(editor, id, 0, liveDefinition);
        assertThat(ok(validateRaw(editor, id), 200).path("errors").toString()).isEqualTo("[]");

        revision = save(editor, id, revision,
                journey(obj(), List.of(audienceEntry("asrc_1", seg)), trigger(code)));
        assertExactly(editor, id, new Expected(conditionField(1), "cond_1", AUDIENCE_ONLY));

        save(editor, id, revision, journey(obj(), List.of(eventEntry("src_1", null)), trigger(code)));
        assertExactly(editor, id,
                new Expected("definition.nodes[1].config.event_name", "src_1", EVENT_NAME_REQUIRED),
                new Expected(conditionField(1), "cond_1", NO_EVENT_YET));

        assertThat(ok(key("GET", "/api/v1/journeys/" + id, null), 200).path("latest_version").asInt())
                .isEqualTo(1);
    }

    // ---------- 不該變的 ----------

    @Test
    void waitForEventFilter_isStillCheckedAgainstItsOwnEvent() throws Exception {
        String seg = someAudience();
        String waited = "evt_sc_wait_" + uniq();
        String code = "p_" + uniq();
        DictionarySetup.enableEventField(port, waited, code);
        String missing = "p_" + uniq();
        Actor editor = actor("EDITOR");

        String passes = newDraft(editor, waitThenCondition(seg, waited, code, null));
        assertThat(ok(validateRaw(editor, passes), 200).path("errors").toString()).isEqualTo("[]");

        // 等待節點的事件不算進入事件：條件節點仍是第 2 句
        String fails = newDraft(editor, waitThenCondition(seg, waited, missing, trigger(code)));
        assertExactly(editor, fails,
                new Expected("definition.nodes[2].config.event_filter.field", "wait_ev", notEnabled(missing, waited)),
                new Expected("definition.nodes[3].config.condition.field", "cond_1", AUDIENCE_ONLY));
    }

    @Test
    void profileAttributes_keepTheirSentences() throws Exception {
        String seg = someAudience();
        String unknown = "f_" + uniq();
        String secret = "f_" + uniq();
        DictionarySetup.enableField(port, null, secret, "STRING", "RESTRICTED");
        Actor editor = actor("EDITOR");
        Actor admin = actor("ADMIN");
        List<Map<String, Object>> entry = List.of(audienceEntry("asrc_1", seg));

        String notRegistered = newDraft(editor, journey(obj(), entry, attr(unknown, "EQ", "1")));
        assertExactly(editor, notRegistered, new Expected(
                conditionField(1), "cond_1", "欄位「" + unknown + "」尚未啟用或已停用，請管理員到欄位管理啟用。"));

        String restricted = newDraft(editor, journey(obj(), entry, attr(secret, "EQ", "1")));
        assertExactly(editor, restricted, new Expected(
                conditionField(1), "cond_1", "欄位「" + secret + "」是高度敏感欄位，需由管理員設定。"));
        assertThat(ok(validateRaw(admin, restricted), 200).path("errors").toString()).isEqualTo("[]");
    }

    @Test
    void adminKeyCreate_isStillNotChecked() throws Exception {
        // 金鑰建立不收 ConditionNode，事件屬性條件放在退出條件
        Map<String, Object> definition = def(
                obj("global_exit", obj("conditions", List.of(trigger("p_" + uniq())))),
                start("asrc_1"),
                node("asrc_1", "AudienceSourceNode", obj("segment_id", someAudience()), obj("next", "end_1")),
                end("end_1"));
        Actor editor = actor("EDITOR");

        // 同一份定義：走草稿會被字典檢查擋下，金鑰建立不查
        assertExactly(editor, newDraft(editor, definition), new Expected(EXIT_FIELD, null, AUDIENCE_ONLY));

        ok(key("POST", "/api/v1/journeys", definition), 201);
    }

    // ---------- 共用 ----------

    private String someAudience() throws Exception {
        return audience(audienceDef(attr(newProfileField("STRING"), "EQ", "x")));
    }

    private static Map<String, Object> trigger(String code) {
        return attr("trigger.properties." + code, "EQ", "1");
    }

    /** eventName 為 null = 還沒選事件。 */
    private static Map<String, Object> eventEntry(String id, String eventName) {
        Map<String, Object> config = eventName == null ? obj() : obj("event_name", eventName);
        return node(id, "EventSourceNode", config, obj("next", "cond_1"));
    }

    private static Map<String, Object> audienceEntry(String id, String segmentId) {
        return node(id, "AudienceSourceNode", obj("segment_id", segmentId), obj("next", "cond_1"));
    }

    private static Map<String, Object> condition(Object tree) {
        return node("cond_1", "ConditionNode", obj("condition", tree), obj("yes", "end_1", "no", "end_1"));
    }

    /** nodes：起點、各入口（nodes[1] 起）、cond_1、end_1。 */
    @SuppressWarnings("unchecked")
    private static Map<String, Object> journey(
            Map<String, Object> settings, List<Map<String, Object>> entries, Object tree) {
        List<Map<String, Object>> nodes = new ArrayList<>();
        nodes.add(node("start", "StartNode", obj(),
                obj("next", entries.stream().map(e -> e.get("id")).toList())));
        nodes.addAll(entries);
        nodes.add(condition(tree));
        nodes.add(end("end_1"));
        return def(settings, nodes.toArray(Map[]::new));
    }

    private static String conditionField(int entryCount) {
        return "definition.nodes[" + (entryCount + 1) + "].config.condition.field";
    }

    /** 受眾入口 → 等事件（篩選 properties.filterKey）→ 條件（tree 為 null 則直接結束）。 */
    private static Map<String, Object> waitThenCondition(
            String segmentId, String event, String filterKey, Object tree) {
        Map<String, Object> entry =
                node("asrc_1", "AudienceSourceNode", obj("segment_id", segmentId), obj("next", "wait_ev"));
        String next = tree == null ? "end_1" : "cond_1";
        Map<String, Object> wait = node(
                "wait_ev",
                "WaitForEventNode",
                obj("event_name", event, "timeout", "PT1H",
                        "event_filter", attr("properties." + filterKey, "EQ", "1")),
                obj("occurred", next, "timeout", next));
        return tree == null
                ? def(obj(), start("asrc_1"), entry, wait, end("end_1"))
                : def(obj(), start("asrc_1"), entry, wait, condition(tree), end("end_1"));
    }

    /** 原本的寫法：顯示名稱跟代碼相同（DictionarySetup 啟用的、或沒登記的屬性）。 */
    private static String notEnabled(String code, String event) {
        return "事件「" + event + "」的屬性「" + code + "」尚未啟用或已停用，請管理員到欄位管理啟用。";
    }

    /** validate 回 200、送審回 400 VALIDATION_FAILED，兩邊的錯誤恰好是這些（不多不少）。 */
    private void assertExactly(Actor actor, String journeyId, Expected... expected) throws Exception {
        JsonNode report = ok(validateRaw(actor, journeyId), 200);
        assertThat(report.path("valid").asBoolean()).as(report.toString()).isFalse();
        assertIssues(report, expected);

        Resp submitted = submitRaw(actor, journeyId);
        assertProblem(submitted, 400, "VALIDATION_FAILED");
        assertIssues(submitted.json(), expected);
    }

    private static void assertIssues(JsonNode body, Expected... expected) {
        assertThat(body.path("errors").size()).as(body.toString()).isEqualTo(expected.length);
        for (Expected e : expected) assertIssue(body, e);
    }

    /** 這個 field 恰有一筆，message 完整相同、node_id 相同、rule 為 null。 */
    private static void assertIssue(JsonNode body, Expected expected) {
        List<JsonNode> found = new ArrayList<>();
        for (JsonNode e : body.path("errors")) {
            if (expected.field().equals(e.path("field").asString())) found.add(e);
        }
        assertThat(found).as(expected.field() + " " + body).hasSize(1);
        JsonNode issue = found.get(0);
        assertThat(issue.path("message").asString()).as(body.toString()).isEqualTo(expected.message());
        assertThat(issue.path("rule").isNull()).as("rule " + body).isTrue();
        if (expected.nodeId() == null) {
            assertThat(issue.path("node_id").isNull()).as("node_id " + body).isTrue();
        } else {
            assertThat(issue.path("node_id").asString()).as(body.toString()).isEqualTo(expected.nodeId());
        }
    }

    private static List<String> messages(JsonNode body) {
        List<String> out = new ArrayList<>();
        for (JsonNode e : body.path("errors")) out.add(e.path("message").asString());
        return out;
    }
}
