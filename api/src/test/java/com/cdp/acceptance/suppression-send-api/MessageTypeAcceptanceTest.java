package com.cdp.acceptance.suppressionsendapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

import com.cdp.acceptance.journeyaudienceapi.DictionarySetup;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** 驗收條件 6：訊息類型只接受兩種值（journeys.md §4.4）。 */
class MessageTypeAcceptanceTest extends SendBase {

    static Object[] badValues() {
        return new Object[] {"PROMOTION", "marketing", "Transactional", "", 1, true};
    }

    private static Map<String, Object> journey(Object messageType) {
        return delayedSend("evt_type_" + uniq(), messageType);
    }

    private String draft(String editor, Map<String, Object> definition) throws Exception {
        DictionarySetup.enableFor(port, definition);
        String id = ok(as(editor, "POST", "/api/v1/journeys/drafts", obj("name", definition.get("name"))), 201)
                .path("journey_id")
                .asString();
        ok(as(editor, "PUT", "/api/v1/journeys/" + id + "/draft",
                obj("revision", 1, "definition", definition, "layout", null)), 200);
        return id;
    }

    private static boolean pointsAtMessageType(JsonNode report) {
        for (JsonNode e : report.path("errors")) {
            // send_1 是 nodes 陣列的第 4 個
            if ("definition.nodes[3].config.message_type".equals(e.path("field").asString())) return true;
        }
        return false;
    }

    @ParameterizedTest
    @MethodSource("badValues")
    void otherValues_areValidationErrors(Object value) throws Exception {
        String editor = AuthHttp.loginNewUser(port, "EDITOR");
        String id = draft(editor, journey(value));

        JsonNode report = ok(as(editor, "POST", "/api/v1/journeys/" + id + "/draft/validate", null), 200);
        assertThat(report.path("valid").asBoolean()).as(report.toString()).isFalse();
        assertThat(pointsAtMessageType(report)).as(report.toString()).isTrue();

        Resp submit = as(editor, "POST", "/api/v1/journeys/" + id + "/draft/submit", obj("revision", 2));
        assertThat(submit.status()).as(submit.body()).isEqualTo(400);
        assertThat(submit.code()).isEqualTo("VALIDATION_FAILED");

        Resp created = key("POST", "/api/v1/journeys", journey(value));
        assertThat(created.status()).as(created.body()).isEqualTo(400);
        assertThat(created.code()).isEqualTo("VALIDATION_FAILED");
        assertThat(created.json().path("errors").toString()).contains("nodes[3]");
    }

    @Test
    void theTwoValues_omittedAndNull_areAccepted() throws Exception {
        String editor = AuthHttp.loginNewUser(port, "EDITOR");
        for (Object value : new Object[] {OMIT, null, "MARKETING", "TRANSACTIONAL"}) {
            String id = draft(editor, journey(value));
            JsonNode report = ok(as(editor, "POST", "/api/v1/journeys/" + id + "/draft/validate", null), 200);
            assertThat(report.path("valid").asBoolean()).as(report.toString()).isTrue();
            create(journey(value));
        }
    }
}
