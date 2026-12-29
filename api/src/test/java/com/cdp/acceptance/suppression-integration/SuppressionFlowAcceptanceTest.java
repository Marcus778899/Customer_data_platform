package com.cdp.acceptance.suppressionsendapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.engine.EngineTestSupport;

import tools.jackson.databind.JsonNode;

/** 布告欄 v0.5.0 驗收條件 4：被封鎖的人收不到行銷訊息，但收得到交易通知（suppression.md、journeys.md §4.4）。 */
class SuppressionFlowAcceptanceTest extends SuppressionIntegrationBase {

    @Test
    void uploadedUnknownEmail_thenLanded_blocksMarketingButNotTransactional() throws Exception {
        String unknown = email();
        JsonNode uploaded = editorUploads(unknown);
        assertThat(uploaded.path("result").path("unmatched").asInt()).isEqualTo(1);
        assertThat(uploaded.path("result").path("matched").asInt()).isZero();
        String suppressionPath = "/api/v1/suppressions?import_id=" + uploaded.path("import").path("import_id").asString();
        JsonNode row = ok(key("GET", suppressionPath, null), 200).path("items").get(0);
        assertThat(row.path("profile_id").isNull()).as(row.toString()).isTrue();

        String sender = createSender();
        String blocked = land(sender, unknown, null);
        String free = land(sender, email(), null);

        assertActive(blocked, 1);
        assertActive(free, 0);
        assertBlockedButTransactionalArrives(blocked);
        assertReceivesBoth(free);

        // 名單開著時讀到的是舊的一列；解除對話框打開時要看得到這位客戶與他全部的封鎖
        editorMarks(blocked);
        JsonNode opened = ok(key("GET", "/api/v1/suppressions/" + row.path("suppression_id").asString(), null), 200);
        assertThat(opened.path("suppression").path("profile_id").asString()).isEqualTo(blocked);
        assertThat(opened.path("active_count").asInt()).isEqualTo(2);
        assertThat(opened.path("same_person")).hasSize(2);
    }

    /** 前端「上傳沒有回應」時靠這幾個欄位比對上傳紀錄。 */
    @Test
    void importRecordCarriesTheSameNumbersAsPreviewAndSubmission() throws Exception {
        String known = email();
        putIdentifiers(EngineTestSupport.ulid(), ident("EMAIL", known));
        List<String> values = List.of(known, known, email(), "not-an-email");
        JsonNode preview = ok(as(editor, "POST", "/api/v1/suppression-imports/preview",
                obj("type", "EMAIL", "values", values)), 200);
        assertThat(preview.path("added").asInt()).isEqualTo(2);
        assertThat(preview.path("duplicated").asInt()).isEqualTo(1);
        assertThat(preview.path("invalid").asInt()).isEqualTo(1);

        String importId = ok(as(editor, "POST", "/api/v1/suppression-imports",
                        obj("type", "EMAIL", "values", values, "file_name", "退訂.csv", "note", "客服回報")), 201)
                .path("import").path("import_id").asString();

        JsonNode record = null;
        for (JsonNode item : ok(as(editor, "GET", "/api/v1/suppression-imports?limit=100", null), 200).path("items")) {
            if (importId.equals(item.path("import_id").asString())) record = item;
        }
        assertThat(record).as("上傳紀錄裡找得到這一批").isNotNull();
        for (String f : List.of("added", "duplicated", "invalid")) {
            assertThat(record.path(f).asInt()).as(f).isEqualTo(preview.path(f).asInt());
        }
        assertThat(record.path("file_name").asString()).isEqualTo("退訂.csv");
        assertThat(record.path("note").asString()).isEqualTo("客服回報");
    }

    @Test
    void blockedBeforeTheNodeAndAfterEnqueue_neitherIsSent_andBothSayWhy() throws Exception {
        String event = "evt_two_ways_" + uniq();
        String journey = create(def(obj(), start(), src(event, "wait_1"),
                waitDelay("wait_1", "PT1H", "send_m"),
                send("send_m", "MARKETING", obj("sent", "send_t")),
                send("send_t", "TRANSACTIONAL", obj("sent", "end_1")),
                end("end_1")));
        String early = customer();
        String late = customer();
        fire(event, early);
        fire(event, late);
        String earlyId = enrollment(journey, early);
        String lateId = enrollment(journey, late);

        editorMarks(early);
        advance(Duration.ofHours(1).plusSeconds(1));
        // 第 1 則當場擋下、第 2 則還在排隊：只有第 1 則有紀錄
        assertThat(deliveries(earlyId)).hasSize(1);
        assertSkippedAtNode(earlyId, "send_m");
        assertThat(tasks(lateId)).isEmpty();
        assertThat(outboxStatuses(lateId)).containsExactly("PENDING", "PENDING");

        editorMarks(late);
        drainRelay();

        awaitTasks(earlyId, "send_m:SKIPPED", "send_t:SENT");
        awaitTasks(lateId, "send_m:SKIPPED", "send_t:SENT");
        assertThat(sentCount(earlyId)).isEqualTo(1);
        assertThat(sentCount(lateId)).isEqualTo(1);
        // 排入後才被擋：軌跡仍是 sent，原因在發送紀錄
        assertThat(step(detail(lateId), "send_m").path("out_port").asString()).isEqualTo("sent");
        assertSuppressedDelivery(delivery(lateId, "send_m"), "send_m");

        // 排入後被擋的那一則，解除後也不補送
        ok(liftPerson(admin, late, "客戶來電要求恢復"), 200);
        drainRelay();
        awaitTasks(lateId, "send_m:SKIPPED", "send_t:SENT");
        assertThat(sentCount(lateId)).isEqualTo(1);
    }

    @Test
    void allThreeSourcesBlock_andLiftingOneOfSeveralIsNotEnough() throws Exception {
        JsonNode field = newStringField();
        String attribute = field.path("key").asString();
        String ruleId = createRule(field, "yes");
        String sender = createSender();

        String uploadedMail = email();
        String uploaded = customer();
        putIdentifiers(uploaded, ident("EMAIL", uploadedMail));
        editorUploads(uploadedMail);
        String marked = customer();
        editorMarks(marked);
        String optedOut = land(sender, email(), obj(attribute, "yes"));
        for (String p : List.of(uploaded, marked, optedOut)) {
            assertActive(p, 1);
            assertBlockedButTransactionalArrives(p);
        }

        String everyMail = email();
        String every = land(sender, everyMail, obj(attribute, "yes"));
        String importId = editorUploads(everyMail).path("import").path("import_id").asString();
        editorMarks(every);
        assertActive(every, 3);

        assertThat(ok(as(admin, "POST", "/api/v1/suppression-imports/" + importId + "/lift",
                        obj("reason", "傳錯名單")), 200).path("lifted_count").asInt()).isEqualTo(1);
        assertActive(every, 2);
        assertBlockedButTransactionalArrives(every);

        ok(as(admin, "POST", "/api/v1/suppression-rules/" + ruleId + "/remove", null), 200);
        assertThat(ok(as(admin, "POST", "/api/v1/suppression-rules/" + ruleId + "/lift",
                        obj("reason", "欄位指定錯了")), 200).path("lifted_count").asInt()).isEqualTo(2);
        assertActive(every, 1);
        assertBlockedButTransactionalArrives(every);

        ok(liftPerson(admin, every, "客戶要求恢復"), 200);
        assertReceivesBoth(every);
    }

    @Test
    void onlyAdminLifts_laterNodesSend_andTheBlockedOneIsNotResent() throws Exception {
        String event = "evt_lift_" + uniq();
        String journey = create(def(obj(), start(), src(event, "send_1"),
                send("send_1", "MARKETING", obj("sent", "wait_1")),
                waitDelay("wait_1", "P1D", "send_2"),
                send("send_2", "MARKETING", obj("sent", "end_1")), end("end_1")));
        String mail = email();
        String p = customer();
        putIdentifiers(p, ident("EMAIL", mail));
        String importId = editorUploads(mail).path("import").path("import_id").asString();
        fire(event, p);
        String id = enrollment(journey, p);
        assertSkippedAtNode(id, "send_1");

        assertProblem(liftPerson(editor, p, "客戶要求恢復"), 403, "FORBIDDEN");
        assertProblem(as(editor, "POST", "/api/v1/suppression-imports/" + importId + "/lift",
                obj("reason", "傳錯名單")), 403, "FORBIDDEN");
        assertProblem(liftPerson(admin, p, "   "), 400, "VALIDATION_FAILED");
        assertActive(p, 1);

        ok(liftPerson(admin, p, "客戶來電要求恢復"), 200);
        assertActive(p, 0);
        JsonNode lifted = suppressionOf(p).path("lifted").get(0);
        assertThat(lifted.path("lift_reason").asString()).isEqualTo("客戶來電要求恢復");
        drainRelay();
        assertThat(sentCount(id)).isZero();

        advance(Duration.ofDays(1).plusSeconds(1));
        drainRelay();
        awaitTasks(id, "send_1:SKIPPED", "send_2:SENT");
        assertThat(sentCount(id)).isEqualTo(1);
    }

    @Test
    void batchLift_keepsPeopleWithAnotherSuppressionBlocked() throws Exception {
        String onlyMail = email();
        String alsoMail = email();
        String only = customer();
        String also = customer();
        putIdentifiers(only, ident("EMAIL", onlyMail));
        putIdentifiers(also, ident("EMAIL", alsoMail));
        String importId = editorUploads(onlyMail, alsoMail).path("import").path("import_id").asString();
        editorMarks(also);

        assertThat(ok(as(admin, "POST", "/api/v1/suppression-imports/" + importId + "/lift",
                        obj("reason", "整批傳錯")), 200).path("lifted_count").asInt()).isEqualTo(2);

        assertActive(only, 0);
        assertActive(also, 1);
        assertReceivesBoth(only);
        assertBlockedButTransactionalArrives(also);
    }

    /** D-110。 */
    @Test
    void afterAdminLift_sameOptOutValueDoesNotBlockAgain_untilItChangesAwayAndBack() throws Exception {
        JsonNode field = newStringField();
        String attribute = field.path("key").asString();
        createRule(field, "yes");
        String sender = createSender();
        String mail = email();

        String p = land(sender, mail, obj(attribute, "no"));
        assertActive(p, 0);
        assertReceivesBoth(p);

        land(sender, mail, obj(attribute, "yes"));
        assertActive(p, 1);
        assertThat(suppressionOf(p).path("active").get(0).path("source").asString()).isEqualTo("FIELD");
        assertBlockedButTransactionalArrives(p);

        ok(liftPerson(admin, p, "客戶要求恢復"), 200);
        assertActive(p, 0);

        land(sender, mail, obj(attribute, "yes"));
        assertActive(p, 0);
        assertReceivesBoth(p);

        land(sender, mail, obj(attribute, "no"));
        assertActive(p, 0);

        land(sender, mail, obj(attribute, "yes"));
        assertActive(p, 1);
        assertBlockedButTransactionalArrives(p);
    }
}
