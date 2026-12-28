package com.cdp.acceptance.suppressioncoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.engine.EngineTestSupport;

import tools.jackson.databind.JsonNode;

/** suppression.md §5：送件資料的退訂欄位（D-102、D-110）。 */
class OptOutFieldAcceptanceTest extends SuppressionBase {

    @Test
    void previewWritesNothing_andCreatingBlocksExistingMatches() throws Exception {
        String admin = login("ADMIN");
        JsonNode f = field("STRING");
        String upper = withAttribute(fkey(f), "  YES ");
        String marked = withAttribute(fkey(f), "yes");
        String no = withAttribute(fkey(f), "no");
        mark(marked, null);

        JsonNode preview =
                ok(as(admin, "POST", "/api/v1/suppression-rules/preview", ruleBody(f, "yes")), 200);
        assertThat(preview.path("matched").asInt()).isEqualTo(2);
        assertThat(preview.path("already_suppressed").asInt()).isEqualTo(1);
        assertThat(preview.path("with_value").asInt()).isEqualTo(3);
        assertThat(preview.path("as_of").asString()).isNotBlank();
        assertSuppressed(upper, 0);

        JsonNode created = ok(as(admin, "POST", "/api/v1/suppression-rules", ruleBody(f, "yes")), 201);
        assertThat(created.path("field_id").asString()).isEqualTo(fid(f));
        assertThat(created.path("key").asString()).isEqualTo(fkey(f));
        assertThat(created.path("display_name").asString()).isEqualTo(f.path("display_name").asString());
        assertThat(created.path("status").asString()).isEqualTo("ACTIVE");
        assertThat(created.path("values").get(0).asString()).isEqualTo("yes");
        assertThat(created.path("active_count").asInt()).isEqualTo(2);
        assertThat(created.path("created_by").path("user_id").asString()).isEqualTo(userId(admin));
        assertThat(created.path("removed_at").isNull()).isTrue();

        assertSuppressed(upper, 1);
        assertSuppressed(marked, 2);
        assertSuppressed(no, 0);
        JsonNode row = of(upper).path("active").get(0);
        assertThat(row.path("source").asString()).isEqualTo("FIELD");
        assertThat(row.path("rule_id").asString()).isEqualTo(created.path("rule_id").asString());
        assertThat(row.path("source_name").asString()).isEqualTo(f.path("display_name").asString());
        assertThat(row.path("note").isNull()).isTrue();
        assertThat(row.path("target").path("type").asString()).isEqualTo("PROFILE");
    }

    @Test
    void laterWrites_blockOnlyOnTransitionIntoOptOut() throws Exception {
        JsonNode f = field("STRING");
        String k = fkey(f);
        String p = withAttribute(k, "no");
        String r = rule(f, "yes", "stop");
        assertSuppressed(p, 0);

        set(p, k, "Stop");
        assertSuppressed(p, 1);
        assertThat(of(p).path("active").get(0).path("created_by").isNull()).isTrue();
        set(p, k, "yes");
        set(p, "unrelated_" + uniq(), 1);
        assertSuppressed(p, 1);
        // 改回不是退訂值、刪除屬性都不解除
        set(p, k, "no");
        set(p, k, null);
        assertSuppressed(p, 1);
        // 同一條規則已有未解除的就不再加
        set(p, k, "yes");
        assertSuppressed(p, 1);

        String fresh = withAttribute(k, "yes");
        assertSuppressed(fresh, 1);
        assertThat(ruleView(r).path("active_count").asInt()).isEqualTo(2);
    }

    @Test
    void afterAdminLift_resendingTheSameValueDoesNotBlockAgain() throws Exception {
        JsonNode f = field("STRING");
        String k = fkey(f);
        rule(f, "yes");
        String p = withAttribute(k, "yes");
        String removed = withAttribute(k, "yes");
        liftAll(p);
        liftAll(removed);

        set(p, k, "yes");
        set(p, k, " YES ");
        assertSuppressed(p, 0);
        set(p, k, "no");
        set(p, k, "yes");
        assertSuppressed(p, 1);
        // 屬性刪掉再給 = 先變成不是退訂值
        set(removed, k, null);
        set(removed, k, "yes");
        assertSuppressed(removed, 1);
    }

    @Test
    void landingWritesAreCheckedToo() throws Exception {
        String sender = createSender();
        JsonNode f = field("STRING");
        String k = fkey(f);
        rule(f, "yes");
        String mail = email();
        String member = "M-" + uniq();
        String existing = customer(ident("MEMBER_ID", member));

        land(sender, List.of(ident("EMAIL", mail)), obj(k, "yes"));
        land(sender, List.of(ident("MEMBER_ID", member)), obj(k, "yes"));

        String created = jdbc.queryForObject(
                "select profile_id from profile_identifier where id_type = 'EMAIL' and id_value = ?",
                String.class,
                mail);
        assertSuppressed(created, 1);
        assertSuppressed(existing, 1);
        liftAll(existing);
        land(sender, List.of(ident("MEMBER_ID", member)), obj(k, "yes"));
        assertSuppressed(existing, 0);
    }

    @Test
    void valuesAreComparedAsText() throws Exception {
        JsonNode numbers = field("NUMBER");
        rule(numbers, "1");
        assertSuppressed(withAttribute(fkey(numbers), 1), 1);
        assertSuppressed(withAttribute(fkey(numbers), "1"), 1);
        assertSuppressed(withAttribute(fkey(numbers), 1.0), 0);
        assertSuppressed(withAttribute(fkey(numbers), 2), 0);

        JsonNode flags = field("BOOLEAN");
        String consented = withAttribute(fkey(flags), true);
        String refused = withAttribute(fkey(flags), false);
        String refusedText = withAttribute(fkey(flags), "FALSE");
        String unknown = customer(ident("EMAIL", email()));
        rule(flags, "false");
        assertSuppressed(refused, 1);
        assertSuppressed(refusedText, 1);
        assertSuppressed(consented, 0);
        assertSuppressed(unknown, 0);

        JsonNode enums = field("ENUM");
        rule(enums, "OUT");
        assertSuppressed(withAttribute(fkey(enums), "out"), 1);
        assertSuppressed(withAttribute(fkey(enums), "IN"), 0);
    }

    @Test
    void anyValueRule_ignoresBlankObjectsAndArrays() throws Exception {
        for (String type : List.of("STRING", "DATE", "DATETIME")) {
            JsonNode f = field(type);
            String k = fkey(f);
            String dated = withAttribute(k, "2026-12-01");
            String blank = withAttribute(k, "   ");
            String object = withAttribute(k, Map.of("a", 1));
            String array = withAttribute(k, List.of("x"));
            String r = rule(f, (String[]) null);
            assertThat(ruleView(r).path("values").isNull()).isTrue();
            assertSuppressed(dated, 1);
            assertSuppressed(blank, 0);
            assertSuppressed(object, 0);
            assertSuppressed(array, 0);
            // 寫入時也用同一套比對
            assertSuppressed(withAttribute(k, 0), 1);
            assertSuppressed(withAttribute(k, false), 1);
            assertSuppressed(withAttribute(k, ""), 0);
            assertSuppressed(withAttribute(k, Map.of("a", 1)), 0);
            set(blank, k, "2026-12-02");
            assertSuppressed(blank, 1);
        }
    }

    @Test
    void invalidDesignationsAreRejected() throws Exception {
        JsonNode string = field("STRING");
        List<String> many = new ArrayList<>();
        for (int i = 0; i < 21; i++) many.add("v" + i);
        List<Object> bad = new ArrayList<>();
        bad.add(obj("field_id", fid(string), "values", many));
        bad.add(obj("field_id", fid(string), "values", List.of()));
        bad.add(obj("field_id", fid(string), "values", List.of("yes", " yes ")));
        bad.add(obj("field_id", fid(string), "values", List.of("  ")));
        bad.add(obj("field_id", fid(string), "values", List.of("a".repeat(201))));
        bad.add(obj("field_id", fid(string)));
        JsonNode flag = field("BOOLEAN");
        bad.add(ruleBody(flag, "true", "false"));
        bad.add(ruleBody(flag, "yes"));
        bad.add(ruleBody(flag, (String[]) null));
        bad.add(ruleBody(field("DATE"), "2026-01-01"));
        bad.add(ruleBody(field("DATETIME"), "x"));
        JsonNode array = field("ARRAY");
        bad.add(ruleBody(array, (String[]) null));
        bad.add(ruleBody(array, "x"));

        String ev = "evt_" + uniq();
        ok(key("POST", "/api/v1/event-definitions", obj("event_name", ev, "display_name", ev)), 201);
        JsonNode eventField = ok(
                key("POST", "/api/v1/fields", obj(
                        "scope", "EVENT", "event_name", ev, "key", "k", "display_name", "k",
                        "data_type", "STRING", "sensitivity", "PUBLIC")),
                201);
        bad.add(ruleBody(eventField, "yes"));
        JsonNode disabled = field("STRING");
        ok(key("PATCH", "/api/v1/fields/" + fid(disabled), obj("status", "DISABLED")), 200);
        bad.add(ruleBody(disabled, "yes"));

        for (Object body : bad) {
            for (String path : List.of("/api/v1/suppression-rules/preview", "/api/v1/suppression-rules")) {
                assertProblem(key("POST", path, body), 400, "VALIDATION_FAILED");
            }
        }
        Map<String, Object> missing = obj("field_id", EngineTestSupport.ulid(), "values", List.of("yes"));
        assertProblem(key("POST", "/api/v1/suppression-rules/preview", missing), 404, "FIELD_NOT_FOUND");
        assertProblem(createRuleRaw(missing), 404, "FIELD_NOT_FOUND");
    }

    @Test
    void pendingFieldCannotBeDesignated() throws Exception {
        String k = "pending_" + uniq();
        withAttribute(k, "yes");
        JsonNode found = null;
        long deadline = System.currentTimeMillis() + 20_000;
        while (found == null && System.currentTimeMillis() < deadline) {
            for (JsonNode n : ok(key("GET", "/api/v1/fields?scope=PROFILE&status=PENDING", null), 200)
                    .path("items")) {
                if (k.equals(n.path("key").asString())) found = n;
            }
            Thread.sleep(100);
        }
        assertThat(found).isNotNull();
        assertProblem(createRuleRaw(ruleBody(found, "yes")), 400, "VALIDATION_FAILED");
    }

    @Test
    void onlyAdminDesignates_oneRulePerField_tenInTotal() throws Exception {
        String editor = login("EDITOR");
        JsonNode f = field("STRING");
        for (String path : List.of("/api/v1/suppression-rules/preview", "/api/v1/suppression-rules")) {
            assertProblem(as(editor, "POST", path, ruleBody(f, "yes")), 403, "FORBIDDEN");
        }
        String first = rule(f, "yes");
        assertProblem(as(editor, "POST", "/api/v1/suppression-rules/" + first + "/remove", null), 403, "FORBIDDEN");
        assertProblem(createRuleRaw(ruleBody(f, "other")), 409, "SUPPRESSION_RULE_EXISTS");
        assertProblem(
                key("POST", "/api/v1/suppression-rules/preview", ruleBody(f, "other")),
                409,
                "SUPPRESSION_RULE_EXISTS");

        for (int i = 0; i < 9; i++) rule(field("STRING"), "yes");
        JsonNode eleventh = field("STRING");
        assertProblem(createRuleRaw(ruleBody(eleventh, "yes")), 400, "VALIDATION_FAILED");
        ok(removeRaw(first), 200);
        rule(eleventh, "yes");
    }

    @Test
    void removing_stopsNewOnes_keepsOldOnes_andRedesignatingStartsAgain() throws Exception {
        String admin = login("ADMIN");
        JsonNode f = field("STRING");
        String k = fkey(f);
        String a = withAttribute(k, "yes");
        String r1 = rule(f, "yes");

        JsonNode removed = ok(as(admin, "POST", "/api/v1/suppression-rules/" + r1 + "/remove", null), 200);
        assertThat(removed.path("status").asString()).isEqualTo("REMOVED");
        assertThat(removed.path("removed_at").asString()).isNotBlank();
        assertThat(removed.path("removed_by").path("user_id").asString()).isEqualTo(userId(admin));
        assertProblem(removeRaw(r1), 409, "SUPPRESSION_RULE_REMOVED");
        assertProblem(removeRaw(EngineTestSupport.ulid()), 404, "SUPPRESSION_RULE_NOT_FOUND");
        String later = withAttribute(k, "yes");
        assertSuppressed(later, 0);
        assertSuppressed(a, 1);
        assertThat(ruleView(r1).path("active_count").asInt()).isEqualTo(1);

        String r2 = rule(f, "yes");
        assertThat(r2).isNotEqualTo(r1);
        assertThat(ruleView(r2).path("active_count").asInt()).isEqualTo(2);
        assertSuppressed(a, 2);
        assertSuppressed(later, 1);
        ok(key("POST", "/api/v1/suppression-rules/" + r1 + "/lift", obj("reason", "舊規則")), 200);
        assertSuppressed(a, 1);

        JsonNode active = ok(key("GET", "/api/v1/suppression-rules", null), 200).path("items");
        assertThat(active.size()).isEqualTo(1);
        assertThat(active.get(0).path("rule_id").asString()).isEqualTo(r2);
    }

    @Test
    void redesignating_blocksThoseLiftedUnderTheOldRule() throws Exception {
        JsonNode f = field("STRING");
        String p = withAttribute(fkey(f), "yes");
        String r1 = rule(f, "yes");
        liftAll(p);
        ok(removeRaw(r1), 200);
        rule(f, "yes");
        assertSuppressed(p, 1);
    }

    @Test
    void disabledFieldKeepsItsRule() throws Exception {
        JsonNode f = field("STRING");
        String k = fkey(f);
        String before = withAttribute(k, "yes");
        rule(f, "yes");
        ok(key("PATCH", "/api/v1/fields/" + fid(f), obj("status", "DISABLED")), 200);

        assertSuppressed(before, 1);
        assertSuppressed(withAttribute(k, "yes"), 1);
    }
}
