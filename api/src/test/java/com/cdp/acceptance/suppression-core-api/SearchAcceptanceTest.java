package com.cdp.acceptance.suppressioncoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.engine.EngineTestSupport;

import tools.jackson.databind.JsonNode;

/** suppression.md §3：清單、篩選與「用 q 查人」。 */
class SearchAcceptanceTest extends SuppressionBase {

    private List<String> find(String q) throws Exception {
        return ids(suppressions("q=" + enc(q)).path("items"));
    }

    /** 契約 §3 的例子：識別碼換成每次不同的值（契約的客戶 ID 不是合法 ULID）。 */
    @Test
    void contractExampleRowByRow() throws Exception {
        String local = "amy" + uniq();
        String mail = local + "@example.com";
        String mine = mobile();
        String other = mobile();
        String member = "M-" + uniq();
        String amy = customer(ident("EMAIL", mail), ident("PHONE", "+886" + mine), ident("MEMBER_ID", member));
        String s3 = mark(amy, null).path("suppression_id").asString();
        liftAll(amy);
        upload("EMAIL", mail);
        upload("PHONE", "+886" + other);
        String s1 = find(mail).get(0);
        String s2 = find("+886" + other).get(0);

        String mixedCase = "A" + local.substring(1) + "@Example.com";
        String dashed = "0" + mine.substring(0, 3) + "-" + mine.substring(3, 6) + "-" + mine.substring(6);
        List<String> fourWays = List.of(mixedCase, dashed, member, amy);
        String otherDashed = "0" + other.substring(0, 3) + "-" + other.substring(3, 6) + "-" + other.substring(6);

        for (String q : fourWays) {
            assertThat(find(q)).as(q).containsExactly(s1);
            assertThat(ids(suppressions("status=LIFTED&q=" + enc(q)).path("items"))).as(q).containsExactly(s3);
        }
        assertThat(find(otherDashed)).containsExactly(s2);
        assertThat(find(local + "@")).isEmpty();
        assertThat(find(member.substring(0, 5))).isEmpty();
        assertThat(find(local + ".work@example.com")).isEmpty();

        // 這支電話之後歸到 Amy
        put(amy, obj("identifiers", List.of(ident("PHONE", "+886" + other))));
        List<String> five = new ArrayList<>(fourWays);
        five.add(otherDashed);
        for (String q : five) {
            assertThat(find(q)).as(q).containsExactlyInAnyOrder(s1, s2);
        }
    }

    @Test
    void qCombinesWithOtherFilters_andPagesNewestFirst() throws Exception {
        String mail = email();
        String p = customer(ident("EMAIL", mail));
        String manual = mark(p, null).path("suppression_id").asString();
        Thread.sleep(20);
        String first = importId(upload("EMAIL", mail));
        Thread.sleep(20);
        String second = importId(upload("EMAIL", mail));
        JsonNode f = field("STRING");
        Thread.sleep(20);
        set(p, fkey(f), "yes");
        String r = rule(f, "yes");
        String q = "q=" + p;

        JsonNode all = suppressions(q).path("items");
        assertThat(all.size()).isEqualTo(4);
        List<String> sources = new ArrayList<>();
        for (JsonNode n : all) sources.add(n.path("source").asString());
        assertThat(sources).containsExactly("FIELD", "IMPORT", "IMPORT", "MANUAL");

        assertThat(ids(suppressions(q + "&source=MANUAL").path("items"))).containsExactly(manual);
        assertThat(suppressions(q + "&source=IMPORT").path("items").size()).isEqualTo(2);
        assertThat(suppressions(q + "&import_id=" + first).path("items").size()).isEqualTo(1);
        assertThat(suppressions("import_id=" + second).path("items").size()).isEqualTo(1);
        assertThat(suppressions("rule_id=" + r).path("items").size()).isEqualTo(1);
        assertThat(suppressions(q + "&matched=true").path("items").size()).isEqualTo(4);
        assertThat(suppressions(q + "&matched=false").path("items").size()).isZero();
        assertThat(suppressions(q + "&status=LIFTED").path("items").size()).isZero();

        List<String> paged = new ArrayList<>();
        String cursor = "";
        for (int i = 0; i < 10; i++) {
            JsonNode page = suppressions(q + "&limit=3" + cursor);
            paged.addAll(ids(page.path("items")));
            if (page.path("next_cursor").isNull()) break;
            cursor = "&cursor=" + enc(page.path("next_cursor").asString());
        }
        assertThat(paged).containsExactlyElementsOf(ids(all));
    }

    @Test
    void matchedFilter_separatesRememberedIdentifiers() throws Exception {
        String mail = email();
        String batch = importId(upload("EMAIL", mail, email()));
        customer(ident("EMAIL", mail));

        assertThat(suppressions("import_id=" + batch + "&matched=true").path("items").size()).isEqualTo(1);
        assertThat(suppressions("import_id=" + batch + "&matched=false").path("items").size()).isEqualTo(1);
    }

    @Test
    void totalsIgnoreFilters_andUnknownQueryReturnsEmpty() throws Exception {
        JsonNode before = suppressions("");
        upload("EMAIL", email());
        JsonNode filtered = suppressions("q=" + EngineTestSupport.ulid() + "&source=MANUAL");
        assertThat(filtered.path("items").size()).isZero();
        assertThat(filtered.path("unmatched_identifiers").asInt())
                .isEqualTo(before.path("unmatched_identifiers").asInt() + 1);
        assertThat(filtered.path("suppressed_customers").asInt())
                .isEqualTo(before.path("suppressed_customers").asInt());
    }

    @Test
    void badParametersAre400() throws Exception {
        for (String query : List.of(
                "q=" + enc("   "), "q=" + "a".repeat(201), "status=NOPE", "source=NOPE", "limit=0", "limit=101",
                "cursor=%21%21%21")) {
            assertProblem(key("GET", "/api/v1/suppressions?" + query, null), 400, "VALIDATION_FAILED");
        }
    }
}
