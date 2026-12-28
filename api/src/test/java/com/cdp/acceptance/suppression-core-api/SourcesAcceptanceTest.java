package com.cdp.acceptance.suppressioncoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.engine.EngineTestSupport;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** suppression.md §1～§3：客戶頁標記、上傳名單兩種來源與「怎樣算被封鎖」。 */
class SourcesAcceptanceTest extends SuppressionBase {

    @Test
    void unknownCustomerIs404_andUnmarkedCustomerIsNotSuppressed() throws Exception {
        assertProblem(
                key("GET", "/api/v1/profiles/" + EngineTestSupport.ulid() + "/suppression", null),
                404,
                "PROFILE_NOT_FOUND");
        String p = customer(ident("EMAIL", email()));

        JsonNode s = of(p);
        assertThat(s.path("suppressed").asBoolean()).isFalse();
        assertThat(s.path("active_count").asInt()).isZero();
        assertThat(s.path("active").size()).isZero();
        assertThat(s.path("lifted").size()).isZero();
        assertThat(s.path("as_of").asString()).isNotBlank();
    }

    @Test
    void manualMark_createsOnce_andRepeatReturnsTheOriginalUnchanged() throws Exception {
        String editor = login("EDITOR");
        String p = EngineTestSupport.ulid();
        put(p, obj("attributes", obj("name", "王小明"), "identifiers", List.of(ident("EMAIL", email()))));

        JsonNode created =
                ok(as(editor, "POST", "/api/v1/suppressions", obj("profile_id", p, "note", "來電要求")), 201);
        assertThat(created.path("suppression_id").asString()).hasSize(26);
        assertThat(created.path("source").asString()).isEqualTo("MANUAL");
        assertThat(created.path("status").asString()).isEqualTo("ACTIVE");
        assertThat(created.path("target").path("type").asString()).isEqualTo("PROFILE");
        assertThat(created.path("target").path("value").asString()).isEqualTo(p);
        assertThat(created.path("target").path("masked").asBoolean()).isFalse();
        assertThat(created.path("profile_id").asString()).isEqualTo(p);
        assertThat(created.path("profile_name").asString()).isEqualTo("王小明");
        assertThat(created.path("note").asString()).isEqualTo("來電要求");
        for (String nil : List.of("import_id", "rule_id", "source_name", "lifted_by", "lifted_at", "lift_reason")) {
            assertThat(created.path(nil).isNull()).as(nil).isTrue();
        }
        assertThat(created.path("created_by").path("user_id").asString()).isEqualTo(userId(editor));

        JsonNode again = ok(key("POST", "/api/v1/suppressions", obj("profile_id", p, "note", "別的說明")), 200);
        assertThat(again.path("suppression_id").asString()).isEqualTo(created.path("suppression_id").asString());
        assertThat(again.path("note").asString()).isEqualTo("來電要求");
        assertSuppressed(p, 1);
    }

    @Test
    void manualMark_byAdminKeyHasNoOperator_andBadInputIsRejected() throws Exception {
        String p = customer(ident("EMAIL", email()));
        assertProblem(
                key("POST", "/api/v1/suppressions", obj("profile_id", EngineTestSupport.ulid())),
                404,
                "PROFILE_NOT_FOUND");
        assertProblem(key("POST", "/api/v1/suppressions", obj()), 400, "VALIDATION_FAILED");
        assertProblem(
                key("POST", "/api/v1/suppressions", obj("profile_id", p, "note", "a".repeat(201))),
                400,
                "VALIDATION_FAILED");
        assertSuppressed(p, 0);

        JsonNode created = mark(p, "a".repeat(200));
        assertThat(created.path("created_by").isNull()).isTrue();
    }

    @Test
    void preview_writesNothing_andMatchesTheRealUpload() throws Exception {
        String known = email();
        String unknown = email();
        String already = email();
        customer(ident("EMAIL", known));
        String blocked = customer(ident("EMAIL", already));
        mark(blocked, null);
        Map<String, Object> body = obj(
                "type", "EMAIL",
                "values",
                        List.of(
                                "  " + known.toUpperCase() + " ",
                                known,
                                unknown,
                                "not-an-email",
                                already,
                                "   "));
        JsonNode before = suppressions("");

        JsonNode preview = ok(key("POST", "/api/v1/suppression-imports/preview", body), 200);
        assertThat(preview.path("total").asInt()).isEqualTo(6);
        assertThat(preview.path("added").asInt()).isEqualTo(3);
        assertThat(preview.path("duplicated").asInt()).isEqualTo(1);
        assertThat(preview.path("invalid").asInt()).isEqualTo(2);
        assertThat(preview.path("matched").asInt()).isEqualTo(2);
        assertThat(preview.path("unmatched").asInt()).isEqualTo(1);
        assertThat(preview.path("already_suppressed").asInt()).isEqualTo(1);
        assertThat(preview.path("invalid_rows").size()).isEqualTo(2);
        assertThat(preview.path("invalid_rows").get(0).path("row").asInt()).isEqualTo(4);
        assertThat(preview.path("invalid_rows").get(1).path("row").asInt()).isEqualTo(6);
        assertThat(preview.toString()).doesNotContain("not-an-email");

        JsonNode after = suppressions("");
        assertThat(after.path("unmatched_identifiers").asInt())
                .isEqualTo(before.path("unmatched_identifiers").asInt());
        assertThat(after.path("suppressed_customers").asInt())
                .isEqualTo(before.path("suppressed_customers").asInt());

        JsonNode done = ok(key("POST", "/api/v1/suppression-imports", body), 201);
        JsonNode result = done.path("result");
        for (String n : List.of(
                "total", "added", "duplicated", "invalid", "matched", "unmatched", "already_suppressed")) {
            assertThat(result.path(n).asInt()).as(n).isEqualTo(preview.path(n).asInt());
        }
        assertThat(result.path("invalid_rows")).isEqualTo(preview.path("invalid_rows"));
        assertThat(done.path("import").path("active_count").asInt()).isEqualTo(3);
        assertThat(suppressions("import_id=" + importId(done)).path("items").size()).isEqualTo(3);
        assertSuppressed(blocked, 2);
        JsonNode totals = suppressions("");
        assertThat(totals.path("unmatched_identifiers").asInt())
                .isEqualTo(before.path("unmatched_identifiers").asInt() + 1);
        assertThat(totals.path("suppressed_customers").asInt())
                .isEqualTo(before.path("suppressed_customers").asInt() + 1);
    }

    @Test
    void upload_recordsBatchAndRows_andUploadingAgainAddsAnotherBatch() throws Exception {
        String editor = login("EDITOR");
        String known = email();
        String p = customer(ident("EMAIL", known));
        String unknown = email();
        Map<String, Object> body = obj(
                "type", "EMAIL",
                "values", List.of(known, unknown),
                "file_name", "退訂-12月.csv",
                "note", "年底名單");

        JsonNode first = ok(as(editor, "POST", "/api/v1/suppression-imports", body), 201);
        JsonNode batch = first.path("import");
        assertThat(batch.path("type").asString()).isEqualTo("EMAIL");
        assertThat(batch.path("file_name").asString()).isEqualTo("退訂-12月.csv");
        assertThat(batch.path("note").asString()).isEqualTo("年底名單");
        assertThat(batch.path("total").asInt()).isEqualTo(2);
        assertThat(batch.path("added").asInt()).isEqualTo(2);
        assertThat(batch.path("created_by").path("user_id").asString()).isEqualTo(userId(editor));

        JsonNode row = of(p).path("active").get(0);
        assertThat(row.path("source").asString()).isEqualTo("IMPORT");
        assertThat(row.path("source_name").asString()).isEqualTo("退訂-12月.csv");
        assertThat(row.path("note").asString()).isEqualTo("年底名單");
        assertThat(row.path("import_id").asString()).isEqualTo(importId(first));
        assertThat(row.path("target").path("type").asString()).isEqualTo("EMAIL");
        assertThat(row.path("target").path("masked").asBoolean()).isTrue();

        JsonNode second = ok(key("POST", "/api/v1/suppression-imports", body), 201);
        assertThat(second.path("result").path("already_suppressed").asInt()).isEqualTo(2);
        assertSuppressed(p, 2);

        JsonNode imports = ok(key("GET", "/api/v1/suppression-imports?limit=2", null), 200);
        assertThat(imports.path("items").get(0).path("import_id").asString()).isEqualTo(importId(second));
        assertThat(imports.path("items").get(1).path("import_id").asString()).isEqualTo(importId(first));
        JsonNode page = ok(key("GET", "/api/v1/suppression-imports?limit=1", null), 200);
        JsonNode next = ok(
                key(
                        "GET",
                        "/api/v1/suppression-imports?limit=1&cursor=" + enc(page.path("next_cursor").asString()),
                        null),
                200);
        assertThat(next.path("items").get(0).path("import_id").asString()).isEqualTo(importId(first));
        assertProblem(key("GET", "/api/v1/suppression-imports?limit=101", null), 400, "VALIDATION_FAILED");
    }

    @Test
    void upload_limits() throws Exception {
        for (String path : List.of("/api/v1/suppression-imports/preview", "/api/v1/suppression-imports")) {
            assertProblem(key("POST", path, obj("type", "EMAIL", "values", List.of())), 400, "VALIDATION_FAILED");
            assertProblem(key("POST", path, obj("type", "EMAIL")), 400, "VALIDATION_FAILED");
            assertProblem(
                    key("POST", path, obj("type", "FAX", "values", List.of(email()))), 400, "VALIDATION_FAILED");
        }
        assertProblem(
                key(
                        "POST",
                        "/api/v1/suppression-imports",
                        obj("type", "MEMBER_ID", "values", java.util.Collections.nCopies(50_001, "M-1"))),
                400,
                "VALIDATION_FAILED");
        String v = "M-" + uniq();
        for (String extra : List.of("file_name", "note")) {
            assertProblem(
                    key(
                            "POST",
                            "/api/v1/suppression-imports",
                            obj("type", "MEMBER_ID", "values", List.of(v), extra, "a".repeat(201))),
                    400,
                    "VALIDATION_FAILED");
        }
        Resp nothing = key(
                "POST",
                "/api/v1/suppression-imports",
                obj("type", "EMAIL", "values", List.of("nope", "")));
        assertProblem(nothing, 400, "VALIDATION_FAILED");
        assertThat(nothing.json().path("errors").get(0).path("field").asString()).isEqualTo("values");
        assertThat(suppressions("q=" + enc(v)).path("items").size()).isZero();
    }

    @Test
    void upload_acceptsFiftyThousandValues_andListsOnlyTheFirstHundredBadRows() throws Exception {
        String prefix = "B" + uniq() + "-";
        java.util.List<String> values = new java.util.ArrayList<>();
        for (int i = 0; i < 150; i++) values.add(" ");
        for (int i = 150; i < 50_000; i++) values.add(prefix + i);

        JsonNode done = ok(
                key("POST", "/api/v1/suppression-imports", obj("type", "MEMBER_ID", "values", values)), 201);

        assertThat(done.path("result").path("added").asInt()).isEqualTo(49_850);
        assertThat(done.path("result").path("invalid").asInt()).isEqualTo(150);
        assertThat(done.path("result").path("invalid_rows").size()).isEqualTo(100);
        assertThat(done.path("result").path("invalid_rows").get(99).path("row").asInt()).isEqualTo(100);
    }

    // ---------- 先記住、之後才認得 ----------

    @Test
    void identifierUploadedFirst_blocksWhoeverLaterClaimsItThroughPutProfiles() throws Exception {
        String mail = email();
        String phone = mobile();
        String member = "M-" + uniq();
        upload("EMAIL", mail.toUpperCase());
        upload("PHONE", "0" + phone.substring(0, 3) + "-" + phone.substring(3));
        upload("MEMBER_ID", member);

        String byMail = customer(ident("EMAIL", mail));
        String byPhone = customer(ident("PHONE", "+886" + phone));
        String byMember = customer(ident("MEMBER_ID", member));

        assertSuppressed(byMail, 1);
        assertSuppressed(byPhone, 1);
        assertSuppressed(byMember, 1);
        JsonNode row = of(byMail).path("active").get(0);
        assertThat(row.path("profile_id").asString()).isEqualTo(byMail);
    }

    @Test
    void identifierUploadedFirst_blocksWhoeverLaterClaimsItThroughLanding() throws Exception {
        String sender = createSender();
        String mail = email();
        String onExisting = email();
        upload("EMAIL", mail);
        upload("EMAIL", onExisting);
        String member = "M-" + uniq();
        String existing = customer(ident("MEMBER_ID", member));

        land(sender, List.of(ident("EMAIL", mail)), null);
        land(sender, List.of(ident("MEMBER_ID", member), ident("EMAIL", onExisting)), null);

        String created = jdbc.queryForObject(
                "select profile_id from profile_identifier where id_type = 'EMAIL' and id_value = ?",
                String.class,
                mail);
        assertSuppressed(created, 1);
        assertSuppressed(existing, 1);
    }

    @Test
    void contractExample_uploadThenClaim() throws Exception {
        String amy = email();
        String bob = email();
        customer(ident("EMAIL", amy));
        JsonNode done = upload("EMAIL", amy.toUpperCase(), amy, bob, "not-an-email");
        assertThat(done.path("result").path("total").asInt()).isEqualTo(4);
        assertThat(done.path("result").path("added").asInt()).isEqualTo(2);
        assertThat(done.path("result").path("duplicated").asInt()).isEqualTo(1);
        assertThat(done.path("result").path("invalid").asInt()).isEqualTo(1);
        assertThat(done.path("result").path("matched").asInt()).isEqualTo(1);
        assertThat(done.path("result").path("unmatched").asInt()).isEqualTo(1);
        assertThat(done.path("result").path("invalid_rows").get(0).path("row").asInt()).isEqualTo(4);

        String p = customer(ident("EMAIL", bob));

        JsonNode s = of(p);
        assertThat(s.path("suppressed").asBoolean()).isTrue();
        assertThat(s.path("active_count").asInt()).isEqualTo(1);
        JsonNode row = s.path("active").get(0);
        assertThat(row.path("target").path("value").asString()).isEqualTo("s***@example.com");
        assertThat(row.path("profile_identifier").path("value").asString()).isEqualTo("s***@example.com");
        assertThat(row.path("profile_name").isNull()).isTrue();
        assertThat(row.path("source_name").isNull()).isTrue();
    }
}
