package com.cdp.acceptance.audiencecoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.slf4j.LoggerFactory;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** audience.md §1、§3～§6；fields.md §3、§4：驗證錯誤、停用沿用、高度敏感、注入。 */
@ExtendWith(OutputCaptureExtension.class)
class DefinitionValidationAcceptanceTest extends AudienceBase {

    private static final String LEAF = "definition.tree.children[1]";

    /** 把葉節點放在 children[1]，確認路徑指得準。 */
    private void invalidLeaf(Map<String, Object> leaf, String suffix) throws Exception {
        assertInvalid(leaf.toString(), def(and(attr("city", "IS_NULL"), leaf)), LEAF + suffix);
    }

    @Test
    void attributeValueAndOperatorRules() throws Exception {
        invalidLeaf(attr("age", "CONTAINS", "1"), "");
        invalidLeaf(attr("city", "GT", 1), "");
        invalidLeaf(attr("vip", "NEQ", true), "");
        invalidLeaf(attr("tags", "EQ", "a"), "");
        invalidLeaf(attr("signup_at", "ANNIVERSARY_WITHIN_NEXT", "P7D"), "");
        invalidLeaf(attr("city", "NO_SUCH", "a"), "");
        invalidLeaf(attr("city", "EQ", 5), ".value");
        invalidLeaf(attr("city", "EQ", ""), ".value");
        invalidLeaf(attr("city", "EQ", "x".repeat(201)), ".value");
        invalidLeaf(attr("city", "EQ"), ".value");
        invalidLeaf(attr("city", "IN", List.of()), ".value");
        invalidLeaf(attr("city", "IN", "a"), ".value");
        invalidLeaf(attr("city", "IN", java.util.Collections.nCopies(101, "a")), ".value");
        invalidLeaf(attr("city", "IS_NULL", "a"), ".value");
        invalidLeaf(attr("age", "GT", "500"), ".value");
        invalidLeaf(attr("age", "BETWEEN", List.of(2, 1)), ".value");
        invalidLeaf(attr("age", "BETWEEN", List.of(1)), ".value");
        invalidLeaf(attr("vip", "EQ", "true"), ".value");
        invalidLeaf(attr("tier", "EQ", "PLATINUM"), ".value");
        invalidLeaf(attr("tier", "IN", List.of("GOLD", "PLATINUM")), ".value");
        invalidLeaf(attr("birthday", "BEFORE", "2026/01/01"), ".value");
        invalidLeaf(attr("birthday", "BEFORE", "2026-02-30"), ".value");
        invalidLeaf(attr("signup_at", "BEFORE", "2026-01-01T00:00:00"), ".value");
        invalidLeaf(attr("signup_at", "BETWEEN", List.of("2026-02-01T00:00:00Z", "2026-01-01T00:00:00Z")), ".value");
        invalidLeaf(attr("signup_at", "WITHIN_LAST", "P0D"), ".value");
        invalidLeaf(attr("signup_at", "WITHIN_LAST", "P3651D"), ".value");
        invalidLeaf(attr("signup_at", "WITHIN_LAST", "PT8761H"), ".value");
        invalidLeaf(attr("signup_at", "WITHIN_LAST", "P1M"), ".value");
        invalidLeaf(attr("birthday", "WITHIN_LAST", "PT24H"), ".value");
        invalidLeaf(attr("birthday", "ANNIVERSARY_WITHIN_NEXT", "P367D"), ".value");
        invalidLeaf(attr("tags", "CONTAINS_ANY", List.of()), ".value");
        invalidLeaf(attr("tags", "CONTAINS_ANY", List.of(5)), ".value");
        invalidLeaf(attr("tags", "NOT_CONTAINS", List.of("a")), ".value");
        invalidLeaf(attr("tags", "IS_EMPTY", "a"), ".value");

        // 邊界內的值可以
        estimate(def(and(
                attr("city", "EQ", "x".repeat(200)),
                attr("city", "IN", java.util.Collections.nCopies(100, "a")),
                attr("signup_at", "WITHIN_LAST", "P3650D"),
                attr("signup_at", "WITHIN_NEXT", "PT8760H"),
                attr("birthday", "ANNIVERSARY_WITHIN_NEXT", "P366D"))));
    }

    @Test
    void behaviorRules() throws Exception {
        invalidLeaf(behavior("order_completed", "SOMETIMES"), "");
        invalidLeaf(behavior("order_completed", "ANY", "operator", "GT", "value", 1), "");
        invalidLeaf(behavior("order_completed", "COUNT"), "");
        invalidLeaf(behavior("order_completed", "COUNT", "operator", "GT", "value", -1), ".value");
        invalidLeaf(behavior("order_completed", "COUNT", "operator", "GT", "value", 1.5), ".value");
        invalidLeaf(behavior("order_completed", "COUNT", "operator", "CONTAINS", "value", 1), "");
        invalidLeaf(behavior("order_completed", "AGGREGATE", "operator", "GT", "value", 1), "");
        invalidLeaf(behavior("order_completed", "ANY",
                "aggregation", obj("function", "SUM", "field", "properties.amount")), "");
        invalidLeaf(aggregate("SUM", "category", "GT", 1), "");
        invalidLeaf(aggregate("MEDIAN", "amount", "GT", 1), "");
        invalidLeaf(aggregate("SUM", "amount", "GT", "1"), ".value");
        invalidLeaf(behavior("order_completed", "LAST_OCCURRED", "operator", "BEFORE", "value", "P1D"), "");
        invalidLeaf(behavior("order_completed", "LAST_OCCURRED", "operator", "WITHIN_LAST", "value", "P1D",
                "time_window", relative("P30D")), "");
        invalidLeaf(behavior("order_completed", "ANY",
                "time_window", obj("kind", "ABSOLUTE", "from", "2026-02-01T00:00:00Z", "to", "2026-02-01T00:00:00Z")),
                ".time_window");
        invalidLeaf(behavior("order_completed", "ANY",
                "time_window", obj("kind", "PROFILE_RELATIVE", "anchor_field", "city", "offset", "P1D",
                        "direction", "AFTER")), ".time_window");
        invalidLeaf(behavior("order_completed", "ANY", "event_filter", attr("city", "EQ", "a")),
                ".event_filter");
        invalidLeaf(behavior("order_completed", "ANY", "event_filter", behavior("order_completed", "ANY")),
                ".event_filter");

        Map<String, Object> badFilter = behavior("order_completed", "ANY",
                "event_filter", and(attr("properties.nope", "EQ", "a")));
        assertInvalid("filter field path", def(and(attr("city", "IS_NULL"), badFilter)),
                LEAF + ".event_filter.children[0].field");
    }

    @Test
    void unknownPendingAndForeignReferences() throws Exception {
        invalidLeaf(attr("no_such_field", "EQ", "a"), ".field");
        invalidLeaf(attr("amount", "GT", 1), ".field"); // 事件屬性不是客戶屬性
        invalidLeaf(behavior("no_such_event", "ANY"), "");
        invalidLeaf(aggregate("SUM", "no_such_prop", "GT", 1), "");
        invalidLeaf(segment("01JF0SEGMENT00000000000ZZ", true), ".segment_id");
        assertInvalid("missing exclusion", def(attr("city", "IS_NULL"), exclude("01JF0SEGMENT00000000000ZZ")),
                "definition.exclusions[0].segment_id");

        // PENDING 欄位與事件：寫入資料後自動登記，但不能選
        String pendingKey = "p_" + uniq();
        String pendingEvent = "pe_" + uniq();
        String someone = person(pendingKey, "v");
        event(someone, pendingEvent, daysAgo(1));
        long deadline = System.currentTimeMillis() + 20_000;
        while (count("select count(*) from field_definition where key = ?", pendingKey) == 0
                || count("select count(*) from event_definition where event_name = ?", pendingEvent) == 0) {
            assertThat(System.currentTimeMillis()).as("auto registration").isLessThan(deadline);
            Thread.sleep(100);
        }
        invalidLeaf(attr(pendingKey, "EQ", "v"), ".field");
        invalidLeaf(behavior(pendingEvent, "ANY"), "");
    }

    @Test
    void structureRules() throws Exception {
        Map<String, Object> leaf = attr("city", "IS_NULL");
        for (Object tree : new Object[] {
                and(), or(), group("NOT", leaf, leaf), group("NOT"), group("XOR", leaf),
                with(and(leaf), "extra", 1), with(leaf, "extra", 1), obj("type", "nope")}) {
            assertInvalid(String.valueOf(tree), def(tree), "definition");
        }
        assertInvalid("unknown definition key", with(def(leaf), "extra", 1), "definition");
        assertProblem(key("POST", "/api/v1/audiences/estimate", obj("definition", obj("exclusions", List.of()))),
                400, "VALIDATION_FAILED");
        assertProblem(key("POST", "/api/v1/audiences", obj("name", "x")), 400, "VALIDATION_FAILED");

        Object deep = leaf;
        for (int i = 0; i < 8; i++) deep = and(deep);
        assertInvalid("too deep", def(deep), "definition.tree");
        estimate(def(and(or(not(leaf)))));

        estimate(def(and(java.util.Collections.nCopies(50, (Object) leaf).toArray())));
        assertInvalid("51 leaves", def(and(java.util.Collections.nCopies(51, (Object) leaf).toArray())), "definition");
        // event_filter 的葉節點併入上限
        Object filter = and(java.util.Collections.nCopies(50, (Object) attr("properties.amount", "GT", 1)).toArray());
        assertInvalid("filter leaves count too",
                def(behavior("order_completed", "ANY", "event_filter", filter)), "definition");

        String other = createId(def(leaf));
        assertProblem(key("POST", "/api/v1/audiences/estimate",
                        obj("definition", def(obj("type", "segment", "segment_id", other)))),
                400, "VALIDATION_FAILED"); // is_member 必填
        assertInvalid("exclusion with is_member", def(leaf, segment(other, true)), "definition.exclusions[0]");

        List<Object> ids = new ArrayList<>();
        for (int i = 0; i < 21; i++) ids.add(exclude(createId(def(leaf))));
        assertInvalid("21 exclusions", def(leaf, ids.toArray()), "definition.exclusions");
        estimate(def(leaf, ids.subList(0, 20).toArray()));
    }

    @Test
    void nameAndDescriptionRules() throws Exception {
        Map<String, Object> d = def(attr("city", "IS_NULL"));
        for (Map<String, Object> body : List.of(
                audienceBody("", d),
                audienceBody("   ", d),
                audienceBody("x".repeat(101), d),
                obj("description", null, "definition", d),
                with(audienceBody(audienceName(), d), "description", "x".repeat(201)))) {
            assertProblem(key("POST", "/api/v1/audiences", body), 400, "VALIDATION_FAILED");
        }
        ok(key("POST", "/api/v1/audiences",
                with(audienceBody("y".repeat(100), d), "description", "x".repeat(200))), 201);

        String name = audienceName();
        String id = create(name, d).path("segment_id").asString();
        assertProblem(key("POST", "/api/v1/audiences", audienceBody(name, d)), 409, "AUDIENCE_NAME_TAKEN");
        assertProblem(key("POST", "/api/v1/audiences", audienceBody("  " + name + " ", d)),
                409, "AUDIENCE_NAME_TAKEN");
        String second = audienceName();
        String secondId = create(second, d).path("segment_id").asString();
        assertProblem(update(secondId, 1, name, d), 409, "AUDIENCE_NAME_TAKEN");
        ok(update(secondId, 1, second, d), 200); // 自己的名稱不算重複

        assertThat(key("DELETE", "/api/v1/audiences/" + id, null).status()).isEqualTo(204);
        ok(key("POST", "/api/v1/audiences", audienceBody(name, d)), 201);
    }

    @Test
    void disabledFieldAndEventOnlyCarryOverFromPreviousVersion() throws Exception {
        JsonNode field = newField("STRING", "PUBLIC");
        String k = field.path("key").asString();
        String event = "dis_" + uniq();
        ok(key("POST", "/api/v1/event-definitions", obj("event_name", event, "display_name", "事件" + uniq())), 201);
        String a = person(k, "x", "city", "a");
        event(a, event, daysAgo(1));

        Map<String, Object> original = def(and(attr(k, "EQ", "x"), behavior(event, "ANY")));
        String id = createId(original);
        ok(patchField(field, obj("status", "DISABLED")), 200);
        ok(key("PATCH", "/api/v1/event-definitions/" + event, obj("status", "DISABLED")), 200);

        // 已存的照常計算
        assertThat(savedEstimate(id).path("count").asInt()).isEqualTo(1);
        assertThat(savedSample(id).path("items").size()).isEqualTo(1);

        // 新引用一律擋；訊息提到欄位時用顯示名稱，不用代碼
        Resp fresh = key("POST", "/api/v1/audiences/estimate", obj("definition", def(attr(k, "EQ", "x"))));
        assertThat(errorUnder(fresh, "definition.tree").path("message").asString()).doesNotContain(k);
        assertInvalid("disabled event", def(behavior(event, "ANY")), "definition.tree");

        // 帶 segment_id 試算與儲存可沿用
        Map<String, Object> changed = def(and(attr(k, "EQ", "y"), behavior(event, "ANY")));
        ok(key("POST", "/api/v1/audiences/estimate", obj("definition", changed, "segment_id", id)), 200);
        ok(key("POST", "/api/v1/audiences/sample", obj("definition", changed, "segment_id", id)), 200);
        redefine(id, changed);

        // 拿掉之後不能再加回
        redefine(id, def(attr("city", "EQ", "a")));
        errorUnder(update(id, 3, audienceName(), original), "definition.tree");
        errorUnder(key("POST", "/api/v1/audiences/estimate", obj("definition", original, "segment_id", id)),
                "definition.tree");
    }

    @Test
    void renamingDoesNotRevalidateUnchangedDefinition() throws Exception {
        JsonNode field = newField("STRING", "PUBLIC");
        String k = field.path("key").asString();
        String editor = AuthHttp.loginNewUser(port, "EDITOR");
        String id = createId(def(attr(k, "EQ", "x")));
        // 改成高度敏感：editor 不能新用，但只改名稱不重驗
        ok(patchField(field, obj("sensitivity", "RESTRICTED")), 200);

        JsonNode renamed = ok(as(editor, "PUT", "/api/v1/audiences/" + id,
                with(audienceBody(audienceName(), def(attr(k, "EQ", "x"))), "version", 1)), 200);
        assertThat(renamed.path("version").asInt()).isEqualTo(1);
    }

    @Test
    void restrictedFieldsNeedAdmin() throws Exception {
        String editor = AuthHttp.loginNewUser(port, "EDITOR");
        String admin = AuthHttp.loginNewUser(port, "ADMIN");
        String viewer = AuthHttp.loginNewUser(port, "VIEWER");
        String a = person("income", 100);
        event(a, "order_completed", daysAgo(1), "amount", 1, "risk_score", 9);

        List<Map<String, Object>> uses = List.of(
                attr("income", "GT", 1),
                aggregate("SUM", "risk_score", "GT", 1),
                behavior("order_completed", "ANY", "event_filter", attr("properties.risk_score", "GT", 1)));
        for (Map<String, Object> leaf : uses) {
            Map<String, Object> d = def(leaf);
            for (Resp r : List.of(
                    as(editor, "POST", "/api/v1/audiences/estimate", obj("definition", d)),
                    as(editor, "POST", "/api/v1/audiences/sample", obj("definition", d)),
                    as(editor, "POST", "/api/v1/audiences", audienceBody(audienceName(), d)))) {
                assertThat(errorUnder(r, "definition.tree").path("message").asString()).contains("管理員");
            }
            ok(as(admin, "POST", "/api/v1/audiences/estimate", obj("definition", d)), 200);
            ok(key("POST", "/api/v1/audiences/estimate", obj("definition", d)), 200);
        }

        String id = ok(as(admin, "POST", "/api/v1/audiences", audienceBody(audienceName(), def(uses.get(0)))), 201)
                .path("segment_id").asString();
        for (String who : List.of(editor, viewer)) {
            assertThat(ok(as(who, "GET", "/api/v1/audiences/" + id + "/estimate", null), 200).path("count").asInt())
                    .isEqualTo(1);
            ok(as(who, "GET", "/api/v1/audiences/" + id + "/sample", null), 200);
        }
    }

    @Test
    void conditionValuesStayOutOfErrorsAndLogs(CapturedOutput output) throws Exception {
        // 先確認攔得到應用程式的 log
        String canary = "canary-" + uniq();
        LoggerFactory.getLogger("com.cdp.audience").warn(canary);
        assertThat(output.getAll()).contains(canary);

        String editor = AuthHttp.loginNewUser(port, "EDITOR");
        String secret = "SECRET-" + uniq();
        Map<String, Object> restricted = def(attr("income", "EQ", 918273645));
        List<Map<String, Object>> bad = List.of(
                def(attr("age", "EQ", secret)),
                def(attr("tier", "EQ", secret)),
                def(attr("signup_at", "BEFORE", secret)),
                def(attr("phone_no", "IN", List.of(secret, 5))),
                def(attr("phone_no", "EQ", secret + "x".repeat(200))));
        for (Map<String, Object> d : bad) {
            Resp r = key("POST", "/api/v1/audiences/estimate", obj("definition", d));
            assertProblem(r, 400, "VALIDATION_FAILED");
            assertThat(r.body()).doesNotContain(secret);
        }
        Resp r = as(editor, "POST", "/api/v1/audiences", audienceBody(audienceName(), restricted));
        assertProblem(r, 400, "VALIDATION_FAILED");
        assertThat(r.body()).doesNotContain("918273645");
        // 正常的查詢也不記值
        estimate(def(attr("phone_no", "EQ", secret)));
        createId(def(attr("phone_no", "EQ", secret)));

        assertThat(output.getAll()).doesNotContain(secret).doesNotContain("918273645");
    }

    @Test
    void codesAndValuesCannotInjectSql() throws Exception {
        String evil = "x'; drop table profile; --";
        String a = person("city", evil, "tags", List.of(evil));
        event(a, "order_completed", daysAgo(1), "category", evil);
        String b = person("city", "台北");

        invalidLeaf(attr(evil, "EQ", "a"), ".field");
        invalidLeaf(behavior(evil, "ANY"), "");
        invalidLeaf(aggregate("SUM", "amount') from event; --", "GT", 1), "");
        invalidLeaf(behavior("order_completed", "ANY",
                "event_filter", attr("properties." + evil, "EQ", "a")), ".event_filter");
        invalidLeaf(attr("city", "EQ) or (1=1", "a"), "");

        assertMembers("eq", def(attr("city", "EQ", evil)), a);
        assertMembers("contains", def(attr("city", "CONTAINS", "' or '1'='1")));
        assertMembers("in", def(attr("city", "IN", List.of(evil, "') or ('1'='1"))), a);
        assertMembers("array", def(attr("tags", "CONTAINS_ANY", List.of(evil))), a);
        assertMembers("filter",
                def(behavior("order_completed", "ANY", "event_filter", attr("properties.category", "EQ", evil))), a);
        assertMembers("neq", def(attr("city", "NEQ", evil)), b);
        assertThat(count("select count(*) from profile")).isEqualTo(2);

        Resp r = key("GET", "/api/v1/audiences?q=" + java.net.URLEncoder.encode("' or 1=1 --", "UTF-8"), null);
        assertThat(ok(r, 200).path("items").size()).isZero();
    }
}
