// 目錄是 suppression-integration，package 沿用 suppressionsendapi：重用 package-private 的 SendBase
// （佇列照常接收、訊息會真的送到 SENT；收件區由 runOnce() 驅動）。
package com.cdp.acceptance.suppressionsendapi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;

import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;
import com.cdp.landing.LandingImporter;

import tools.jackson.databind.JsonNode;

/** suppression-integration 共用：上傳、標記、退訂欄位與收件區都走真的入口，發送走真的佇列。 */
abstract class SuppressionIntegrationBase extends SendBase {

    @Autowired protected LandingImporter landing;
    @Autowired protected Environment env;

    protected String editor;
    protected String admin;

    @BeforeEach
    void users() throws Exception {
        editor = AuthHttp.loginNewUser(port, "EDITOR");
        admin = AuthHttp.loginNewUser(port, "ADMIN");
    }

    /** 退訂欄位全部最多 10 條，context 又是跟別的測試共用的。 */
    @AfterEach
    void removeActiveRules() throws Exception {
        for (JsonNode rule : ok(key("GET", "/api/v1/suppression-rules", null), 200).path("items")) {
            key("POST", "/api/v1/suppression-rules/" + rule.path("rule_id").asString() + "/remove", null);
        }
    }

    protected static void assertProblem(Resp r, int status, String code) {
        assertThat(r.status()).as(r.body()).isEqualTo(status);
        assertThat(r.code()).as(r.body()).isEqualTo(code);
    }

    // ---------- 旅程 ----------

    /** 事件 → send_m（行銷，不接「被略過時」）→ send_t（交易通知）→ end_1。 */
    protected static Map<String, Object> marketingThenTransactional(String event) {
        return def(obj(), start(), src(event, "send_m"),
                send("send_m", "MARKETING", obj("sent", "send_t")),
                send("send_t", "TRANSACTIONAL", obj("sent", "end_1")),
                end("end_1"));
    }

    /** 建一個新旅程並讓這位客戶走完，回傳旅程進度 ID（訊息還沒推到佇列）。 */
    protected String walk(String profileId) throws Exception {
        String event = "evt_supint_" + uniq();
        String journey = create(marketingThenTransactional(event));
        fire(event, profileId);
        return enrollment(journey, profileId);
    }

    protected String enrollment(String journeyId, String profileId) {
        List<String> ids = jdbc.queryForList(
                "select enrollment_id from enrollment_record where journey_id = ? and profile_id = ?",
                String.class,
                journeyId,
                profileId);
        assertThat(ids).as("應恰有 1 筆旅程進度").hasSize(1);
        return ids.get(0);
    }

    protected void drainRelay() {
        int rounds = 0;
        while (relay.runOnce() > 0 && ++rounds < 20) {
            // 繼續
        }
    }

    /** expected 依發送順序，寫成 node_id:status。 */
    protected void awaitTasks(String enrollmentId, String... expected) {
        await().atMost(WAIT).untilAsserted(() -> assertThat(tasks(enrollmentId))
                .extracting(t -> t.get("node_id") + ":" + t.get("status"))
                .containsExactly(expected));
    }

    /** 行銷在走到節點時就被擋、交易通知送達。 */
    protected void assertBlockedButTransactionalArrives(String profileId) throws Exception {
        String id = walk(profileId);
        assertSkippedAtNode(id, "send_m");
        drainRelay();
        awaitTasks(id, "send_m:SKIPPED", "send_t:SENT");
        assertThat(sentCount(id)).isEqualTo(1);
    }

    protected void assertReceivesBoth(String profileId) throws Exception {
        String id = walk(profileId);
        drainRelay();
        awaitTasks(id, "send_m:SENT", "send_t:SENT");
        assertThat(sentCount(id)).isEqualTo(2);
    }

    /** 軌跡與發送紀錄都看得出是因為封鎖。 */
    protected void assertSkippedAtNode(String enrollmentId, String nodeId) throws Exception {
        JsonNode step = step(detail(enrollmentId), nodeId);
        assertThat(step.path("out_port").asString()).isEqualTo("skipped");
        assertThat(step.path("decision_reason").asString()).contains("封鎖");
        assertThat(step.path("evaluated").path("skip_reason").asString()).isEqualTo("SUPPRESSED");
        assertSuppressedDelivery(delivery(enrollmentId, nodeId), nodeId);
    }

    protected JsonNode delivery(String enrollmentId, String nodeId) throws Exception {
        for (JsonNode d : deliveries(enrollmentId)) {
            if (nodeId.equals(d.path("node_id").asString())) return d;
        }
        throw new AssertionError("沒有節點 " + nodeId + " 的發送紀錄");
    }

    // ---------- 封鎖 ----------

    protected JsonNode suppressionOf(String profileId) throws Exception {
        return ok(key("GET", "/api/v1/profiles/" + profileId + "/suppression", null), 200);
    }

    protected void assertActive(String profileId, int count) throws Exception {
        JsonNode s = suppressionOf(profileId);
        assertThat(s.path("active_count").asInt()).as(s.toString()).isEqualTo(count);
        assertThat(s.path("suppressed").asBoolean()).as(s.toString()).isEqualTo(count > 0);
    }

    /** 編輯者上傳 email，回傳 { import, result }。 */
    protected JsonNode editorUploads(String... emails) throws Exception {
        return ok(as(editor, "POST", "/api/v1/suppression-imports",
                obj("type", "EMAIL", "values", Arrays.asList(emails))), 201);
    }

    protected JsonNode editorMarks(String profileId) throws Exception {
        return ok(as(editor, "POST", "/api/v1/suppressions", obj("profile_id", profileId)), 201);
    }

    /** 照客戶頁看到的內容送出解除（解除這個人全部的封鎖）。 */
    protected Resp liftPerson(String cookie, String profileId, String reason) throws Exception {
        JsonNode seen = suppressionOf(profileId);
        String first = seen.path("active").get(0).path("suppression_id").asString();
        return as(cookie, "POST", "/api/v1/suppressions/" + first + "/lift", obj(
                "active_count", seen.path("active_count").asInt(),
                "as_of", seen.path("as_of").asString(),
                "reason", reason));
    }

    // ---------- 欄位、退訂欄位與收件區 ----------

    /** 新增一個客戶屬性，回傳欄位定義。 */
    protected JsonNode newStringField() throws Exception {
        String k = "optout_" + uniq();
        return ok(key("POST", "/api/v1/fields", obj(
                "scope", "PROFILE", "key", k, "display_name", k, "data_type", "STRING",
                "sensitivity", "PUBLIC")), 201);
    }

    protected String createRule(JsonNode field, String value) throws Exception {
        return ok(as(admin, "POST", "/api/v1/suppression-rules", obj(
                        "field_id", field.path("field_id").asString(), "values", List.of(value))), 201)
                .path("rule_id")
                .asString();
    }

    protected String createSender() {
        String name = "etl_" + uniq();
        jdbc.execute("CREATE ROLE " + name + " LOGIN PASSWORD 'pw-" + name + "' IN ROLE cdp_landing_sender");
        return name;
    }

    /** 以送件帳號寫一列客戶資料並匯入，回傳擁有這個 email 的客戶 ID。 */
    protected String land(String sender, String email, Map<String, Object> attributes) throws Exception {
        String batch = "b" + uniq();
        try (Connection c = DriverManager.getConnection(
                        env.getProperty("spring.datasource.url"), sender, "pw-" + sender);
                PreparedStatement ps = c.prepareStatement(
                        "INSERT INTO landing.profile_upsert (batch_id, identifiers, attributes)"
                                + " VALUES (?, ?::jsonb, ?::jsonb)")) {
            ps.setString(1, batch);
            ps.setString(2, JSON.writeValueAsString(List.of(ident("EMAIL", email))));
            ps.setString(3, attributes == null ? null : JSON.writeValueAsString(attributes));
            ps.executeUpdate();
        }
        landing.runOnce();
        // 啟動時的那一輪背景匯入可能同時拿走這一列
        await().atMost(WAIT).untilAsserted(() -> assertThat(jdbc.queryForObject(
                        "select status from landing.profile_upsert where batch_id = ?", String.class, batch))
                .isEqualTo("APPLIED"));
        return jdbc.queryForObject(
                "select profile_id from profile_identifier where id_type = 'EMAIL' and id_value = ?",
                String.class,
                email);
    }
}
