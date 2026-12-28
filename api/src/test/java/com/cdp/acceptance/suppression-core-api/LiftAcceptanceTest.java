package com.cdp.acceptance.suppressioncoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.engine.EngineTestSupport;

import tools.jackson.databind.JsonNode;

/** suppression.md §3 解除、§6 整批解除。 */
class LiftAcceptanceTest extends SuppressionBase {

    @Test
    void onlyAdminLifts_andReasonIsRequired() throws Exception {
        String editor = login("EDITOR");
        String viewer = login("VIEWER");
        String admin = login("ADMIN");
        String p = customer(ident("EMAIL", email()));
        String id = mark(p, null).path("suppression_id").asString();
        JsonNode seen = of(p);
        String path = "/api/v1/suppressions/" + id + "/lift";

        assertProblem(as(editor, "POST", path, liftBody(seen, "x")), 403, "FORBIDDEN");
        assertProblem(as(viewer, "POST", path, liftBody(seen, "x")), 403, "FORBIDDEN");
        for (String reason : new String[] {null, "", "   ", "a".repeat(201)}) {
            var r = as(admin, "POST", path, liftBody(seen, reason));
            assertProblem(r, 400, "VALIDATION_FAILED");
            assertThat(r.json().path("errors").get(0).path("field").asString()).isEqualTo("reason");
        }
        Map<String, Object> noCount = liftBody(seen, "x");
        noCount.remove("active_count");
        assertProblem(as(admin, "POST", path, noCount), 400, "VALIDATION_FAILED");
        Map<String, Object> noTime = liftBody(seen, "x");
        noTime.remove("as_of");
        assertProblem(as(admin, "POST", path, noTime), 400, "VALIDATION_FAILED");
        assertSuppressed(p, 1);

        assertThat(ok(as(admin, "POST", path, liftBody(seen, "  客戶來電要求恢復  ")), 200)
                        .path("lifted_count")
                        .asInt())
                .isEqualTo(1);
        assertSuppressed(p, 0);
        JsonNode lifted = of(p).path("lifted").get(0);
        assertThat(lifted.path("status").asString()).isEqualTo("LIFTED");
        assertThat(lifted.path("lift_reason").asString()).isEqualTo("客戶來電要求恢復");
        assertThat(lifted.path("lifted_at").asString()).isNotBlank();
        assertThat(lifted.path("lifted_by").path("user_id").asString()).isEqualTo(userId(admin));
    }

    @Test
    void unknownIdIs404_andLiftedRowIsReportedBeforeAnyOtherMismatch() throws Exception {
        assertProblem(
                key("GET", "/api/v1/suppressions/" + EngineTestSupport.ulid(), null),
                404,
                "SUPPRESSION_NOT_FOUND");
        String p = customer(ident("EMAIL", email()));
        String id = mark(p, null).path("suppression_id").asString();
        JsonNode seen = of(p);
        assertProblem(
                liftRaw(EngineTestSupport.ulid(), liftBody(seen, "x")), 404, "SUPPRESSION_NOT_FOUND");
        ok(liftRaw(id, liftBody(seen, "x")), 200);

        // 帶的這筆已解除：即使筆數也不同，先回 SUPPRESSION_LIFTED
        assertProblem(liftRaw(id, liftBody(seen, "x")), 409, "SUPPRESSION_LIFTED");
        JsonNode again = mark(p, null);
        assertThat(again.path("suppression_id").asString()).isNotEqualTo(id);
        assertProblem(liftRaw(id, liftBody(seen, "x")), 409, "SUPPRESSION_LIFTED");
        assertSuppressed(p, 1);
    }

    @Test
    void liftingOnePerson_liftsEverythingPointingAtHim_evenBeyondTheFirstHundred() throws Exception {
        List<Object> identifiers = new ArrayList<>();
        String[] members = new String[105];
        for (int i = 0; i < members.length; i++) {
            members[i] = "M" + uniq() + "-" + i;
            identifiers.add(ident("MEMBER_ID", members[i]));
        }
        String p = EngineTestSupport.ulid();
        put(p, obj("identifiers", identifiers));
        upload("MEMBER_ID", members);
        mark(p, null);
        String other = customer(ident("EMAIL", email()));
        mark(other, null);

        JsonNode seen = of(p);
        assertThat(seen.path("active_count").asInt()).isEqualTo(106);
        assertThat(seen.path("active").size()).isEqualTo(100);
        String first = seen.path("active").get(0).path("suppression_id").asString();
        JsonNode one = suppression(first);
        assertThat(one.path("active_count").asInt()).isEqualTo(106);
        assertThat(one.path("same_person").size()).isEqualTo(100);
        assertThat(ids(one.path("same_person"))).contains(first);

        assertThat(ok(liftRaw(first, liftBody(one, "整人解除")), 200).path("lifted_count").asInt())
                .isEqualTo(106);
        assertSuppressed(p, 0);
        assertSuppressed(other, 1);
        JsonNode after = of(p);
        assertThat(after.path("lifted").size()).isEqualTo(20);
        assertThat(suppressions("status=LIFTED&limit=100&q=" + p).path("items").size()).isEqualTo(100);
    }

    @Test
    void changedSinceSeen_nothingIsLifted() throws Exception {
        String mail = email();
        String p = customer(ident("EMAIL", mail));
        String id = mark(p, null).path("suppression_id").asString();
        JsonNode seen = of(p);
        Thread.sleep(20);
        upload("EMAIL", mail);

        // 筆數不同
        assertProblem(liftRaw(id, liftBody(seen, "x")), 409, "SUPPRESSION_CHANGED");
        // 筆數相同但有看完才新加的
        Map<String, Object> body = liftBody(seen, "x");
        body.put("active_count", 2);
        assertProblem(liftRaw(id, body), 409, "SUPPRESSION_CHANGED");
        // 看到的比實際多
        JsonNode now = of(p);
        Map<String, Object> tooMany = liftBody(now, "x");
        tooMany.put("active_count", 3);
        assertProblem(liftRaw(id, tooMany), 409, "SUPPRESSION_CHANGED");

        assertSuppressed(p, 2);
        assertThat(of(p).path("lifted").size()).isZero();
        assertThat(ok(liftRaw(id, liftBody(now, "x")), 200).path("lifted_count").asInt()).isEqualTo(2);
    }

    @Test
    void unknownIdentifier_samePersonMeansSameIdentifier() throws Exception {
        String mail = email();
        upload("EMAIL", mail);
        upload("EMAIL", mail);
        upload("EMAIL", email());
        JsonNode rows = suppressions("q=" + enc(mail)).path("items");
        assertThat(rows.size()).isEqualTo(2);
        String id = rows.get(0).path("suppression_id").asString();
        assertThat(rows.get(0).path("profile_id").isNull()).isTrue();
        assertThat(rows.get(0).path("profile_name").isNull()).isTrue();
        assertThat(rows.get(0).path("profile_identifier").isNull()).isTrue();

        JsonNode one = suppression(id);
        assertThat(one.path("active_count").asInt()).isEqualTo(2);
        assertThat(ids(one.path("same_person"))).containsExactlyElementsOf(ids(rows));
        assertThat(ok(liftRaw(id, liftBody(one, "x")), 200).path("lifted_count").asInt()).isEqualTo(2);
        assertThat(suppressions("q=" + enc(mail)).path("items").size()).isZero();
        assertThat(suppressions("status=LIFTED&q=" + enc(mail)).path("items").size()).isEqualTo(2);
    }

    // ---------- 整批解除（D-109） ----------

    @Test
    void liftingAnImport_touchesOnlyThatBatch() throws Exception {
        String editor = login("EDITOR");
        String admin = login("ADMIN");
        String a = email();
        String b = email();
        String pa = customer(ident("EMAIL", a));
        String pb = customer(ident("EMAIL", b));
        String wrong = importId(upload("EMAIL", a, b));
        String right = importId(upload("EMAIL", b));
        mark(pa, null);
        liftAll(pa);
        mark(pa, null);
        String path = "/api/v1/suppression-imports/" + importId(upload("EMAIL", a)) + "/lift";
        String wrongPath = "/api/v1/suppression-imports/" + wrong + "/lift";

        assertProblem(as(editor, "POST", wrongPath, obj("reason", "x")), 403, "FORBIDDEN");
        var noReason = as(admin, "POST", wrongPath, obj("reason", "  "));
        assertProblem(noReason, 400, "VALIDATION_FAILED");
        assertThat(noReason.json().path("errors").get(0).path("field").asString()).isEqualTo("reason");
        assertProblem(
                key(
                        "POST",
                        "/api/v1/suppression-imports/" + EngineTestSupport.ulid() + "/lift",
                        obj("reason", "x")),
                404,
                "SUPPRESSION_IMPORT_NOT_FOUND");

        // 只剩 pb 的那一筆（pa 的已被整人解除）
        JsonNode done = ok(as(admin, "POST", wrongPath, obj("reason", "傳錯名單")), 200);
        assertThat(done.path("lifted_count").asInt()).isEqualTo(1);
        assertThat(done.path("import").path("import_id").asString()).isEqualTo(wrong);
        assertThat(done.path("import").path("active_count").asInt()).isZero();
        assertThat(done.path("import").path("added").asInt()).isEqualTo(2);
        assertProblem(as(admin, "POST", wrongPath, obj("reason", "x")), 409, "SUPPRESSION_LIFTED");

        assertSuppressed(pb, 1);
        assertThat(of(pb).path("active").get(0).path("import_id").asString()).isEqualTo(right);
        assertThat(of(pb).path("lifted").get(0).path("lift_reason").asString()).isEqualTo("傳錯名單");
        assertThat(of(pb).path("lifted").get(0).path("lifted_by").path("user_id").asString())
                .isEqualTo(userId(admin));
        assertSuppressed(pa, 2);
        ok(as(admin, "POST", path, obj("reason", "x")), 200);
        assertSuppressed(pa, 1);
    }

    @Test
    void liftingARule_requiresRemovalFirst_andKeepsOtherSuppressions() throws Exception {
        String editor = login("EDITOR");
        String admin = login("ADMIN");
        JsonNode f = field("STRING");
        String onlyRule = withAttribute(fkey(f), "yes");
        String both = withAttribute(fkey(f), "yes");
        mark(both, null);
        String r = rule(f, "yes");
        String path = "/api/v1/suppression-rules/" + r + "/lift";

        assertProblem(as(editor, "POST", path, obj("reason", "x")), 403, "FORBIDDEN");
        assertProblem(as(admin, "POST", path, obj("reason", "x")), 409, "SUPPRESSION_RULE_ACTIVE");
        assertProblem(
                key("POST", "/api/v1/suppression-rules/" + EngineTestSupport.ulid() + "/lift", obj("reason", "x")),
                404,
                "SUPPRESSION_RULE_NOT_FOUND");
        ok(removeRaw(r), 200);
        assertProblem(as(admin, "POST", path, obj("reason", "")), 400, "VALIDATION_FAILED");

        JsonNode done = ok(as(admin, "POST", path, obj("reason", "指定錯值")), 200);
        assertThat(done.path("lifted_count").asInt()).isEqualTo(2);
        assertThat(done.path("rule").path("rule_id").asString()).isEqualTo(r);
        assertThat(done.path("rule").path("active_count").asInt()).isZero();
        assertSuppressed(onlyRule, 0);
        assertSuppressed(both, 1);
        assertThat(of(onlyRule).path("lifted").get(0).path("lift_reason").asString()).isEqualTo("指定錯值");
        assertProblem(as(admin, "POST", path, obj("reason", "x")), 409, "SUPPRESSION_LIFTED");
    }
}
