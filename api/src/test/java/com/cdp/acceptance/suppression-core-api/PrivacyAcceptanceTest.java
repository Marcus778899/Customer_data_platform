package com.cdp.acceptance.suppressioncoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** 識別碼在所有回應依規則遮罩；錯誤與 log 不含輸入值。 */
@ExtendWith(OutputCaptureExtension.class)
class PrivacyAcceptanceTest extends SuppressionBase {

    @Test
    void responsesErrorsAndLogsNeverEchoIdentifiers(CapturedOutput output) throws Exception {
        String marker = "zz" + uniq();
        String known = marker + "a@example.com";
        String unknown = marker + "b@example.com";
        String phone = mobile();
        String member = marker + "-member";
        String broken = marker + "-broken-row";
        String viewer = login("VIEWER");
        String p = customer(ident("EMAIL", known), ident("PHONE", "+886" + phone), ident("MEMBER_ID", member));

        List<String> bodies = new ArrayList<>();
        Resp preview = key(
                "POST",
                "/api/v1/suppression-imports/preview",
                obj("type", "EMAIL", "values", List.of(known, unknown, broken)));
        bodies.add(ok(preview, 200).toString());
        JsonNode done = upload("EMAIL", known, unknown, broken);
        bodies.add(done.toString());
        bodies.add(upload("PHONE", "0" + phone).toString());
        bodies.add(upload("MEMBER_ID", member).toString());

        for (String path : List.of(
                "/api/v1/suppressions?limit=100",
                "/api/v1/suppressions?q=" + enc(unknown),
                "/api/v1/suppression-imports",
                "/api/v1/profiles/" + p + "/suppression")) {
            bodies.add(ok(as(viewer, "GET", path, null), 200).toString());
        }
        for (JsonNode row : suppressions("q=" + p).path("items")) {
            assertThat(row.path("target").path("masked").asBoolean()).as(row.toString()).isTrue();
            JsonNode one = ok(as(viewer, "GET",
                    "/api/v1/suppressions/" + row.path("suppression_id").asString(), null), 200);
            bodies.add(one.toString());
        }
        Resp tooLong = key("POST", "/api/v1/suppression-imports", obj(
                "type", "EMAIL", "values", List.of(known), "note", marker.repeat(20)));
        assertProblem(tooLong, 400, "VALIDATION_FAILED");
        bodies.add(tooLong.body());
        Resp allBad = key("POST", "/api/v1/suppression-imports", obj("type", "EMAIL", "values", List.of(broken)));
        assertProblem(allBad, 400, "VALIDATION_FAILED");
        bodies.add(allBad.body());
        Resp longQ = key("GET", "/api/v1/suppressions?q=" + marker.repeat(20), null);
        assertProblem(longQ, 400, "VALIDATION_FAILED");
        bodies.add(longQ.body());

        for (String body : bodies) {
            assertThat(body).doesNotContain(marker, phone);
        }
        assertThat(output.getAll()).doesNotContain(marker, phone);
    }
}
