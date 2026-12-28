// 套件沿用 journey-audience-api 的，才能重用 AudienceJourneyBase（套件私有）。
package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.Map;

import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/**
 * field-type-lock-api 驗收共用（fields.md §4「FIELD_IN_USE」）。受眾名稱可指定（detail 的格式與排序要看名稱）。
 */
abstract class FieldTypeLockBase extends AudienceJourneyBase {

    /** 一個 ACTIVE 的字串客戶屬性。 */
    protected String field() throws Exception {
        return newProfileField("STRING");
    }

    protected String event() throws Exception {
        String ev = "evt_lock_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        return ev;
    }

    /** 不用任何受測欄位的條件。 */
    protected Map<String, Object> unrelated() throws Exception {
        DictionarySetup.enableProfileField(port, "city");
        return audienceDef(attr("city", "EQ", "unused"));
    }

    protected static Map<String, Object> uses(String field) {
        return audienceDef(attr(field, "EQ", "abc"));
    }

    protected String named(String name, Map<String, Object> definition) throws Exception {
        return ok(key("POST", "/api/v1/audiences",
                        obj("name", name, "description", null, "definition", definition)), 201)
                .path("segment_id")
                .asString();
    }

    protected JsonNode fieldDefinition(String eventName, String fieldKey) throws Exception {
        String query = eventName == null ? "scope=PROFILE" : "scope=EVENT&event_name=" + eventName;
        for (JsonNode f : ok(key("GET", "/api/v1/fields?" + query, null), 200).path("items")) {
            if (fieldKey.equals(f.path("key").asString())) return f;
        }
        throw new AssertionError("找不到欄位 " + fieldKey);
    }

    protected Resp patch(String fieldId, Object body) throws Exception {
        return key("PATCH", "/api/v1/fields/" + fieldId, body);
    }

    protected Resp changeType(String fieldKey) throws Exception {
        return patch(fieldDefinition(null, fieldKey).path("field_id").asString(), obj("data_type", "NUMBER"));
    }

    /** 改型別被擋，回傳 detail；欄位型別不變。 */
    protected String blocked(String fieldKey) throws Exception {
        Resp r = changeType(fieldKey);
        assertProblem(r, 409, "FIELD_IN_USE");
        assertThat(fieldDefinition(null, fieldKey).path("data_type").asString()).isEqualTo("STRING");
        return r.json().path("detail").asString();
    }

    protected void changeable(String fieldKey) throws Exception {
        assertThat(ok(changeType(fieldKey), 200).path("data_type").asString()).isEqualTo("NUMBER");
    }

    protected static String journeysOnly(String... entries) {
        return "旅程正在使用這個欄位，不能改型別：" + String.join("、", entries);
    }

    protected static String onLatest(Map<String, Object> journey, String audienceName, int version) {
        return journey.get("name") + "（固定用受眾「" + audienceName + "」第 " + version + " 版）";
    }

    protected static String onOld(Map<String, Object> journey, String audienceName, int version) {
        return journey.get("name") + "（舊版本還有客戶在進行，固定用受眾「" + audienceName + "」第 " + version + " 版）";
    }

    protected static String inReview(Map<String, Object> journey, String audienceName, int version) {
        return journey.get("name") + "（送審中，固定用受眾「" + audienceName + "」第 " + version + " 版）";
    }

    /** 建草稿並送審，回傳 {journeyId, reviewId}。 */
    protected String[] pending(Actor editor, Map<String, Object> journey) throws Exception {
        String id = newDraft(editor, journey);
        return new String[] {id, submit(editor, id)};
    }

    /** 對既有旅程送審新版，不核准。回傳 reviewId。 */
    protected String pendingNext(Actor editor, String journeyId, Map<String, Object> journey) throws Exception {
        save(editor, journeyId, 0, journey);
        return submit(editor, journeyId);
    }

    /** 讓一位客戶進入旅程並停在等待節點，回傳 enrollment_id。客戶的該欄位值符合 uses(field)。 */
    protected String waitingCustomer(String event, String journeyId, String fieldKey) throws Exception {
        String p = person(fieldKey, "abc");
        send(event, p);
        String enrollment = onlyEnrollment(journeyId, p);
        assertThat(currentNode(enrollment)).isEqualTo("wait_1");
        return enrollment;
    }

    protected void finishWaiting(String enrollment) {
        advance(Duration.ofHours(2));
        assertThat(status(enrollment)).isEqualTo("COMPLETED");
    }

    protected void stop(String journeyId) throws Exception {
        ok(key("POST", "/api/v1/journeys/" + journeyId + "/stop", obj("reason", "測試停止")), 200);
    }
}
