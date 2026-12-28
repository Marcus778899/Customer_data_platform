package com.cdp.acceptance.suppressionsendapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.cdp.acceptance.journeyaudienceapi.DictionarySetup;
import com.cdp.acceptance.security.AuthHttp;

import tools.jackson.databind.JsonNode;

/** 驗收條件 7：送審、送審前檢查與金鑰建立的版本列出交易通知節點（journeys.md §4.4「給審核者的提示」）。 */
class TransactionalNodesAcceptanceTest extends SendBase {

    private static final String TX = "TRANSACTIONAL";

    private String editor;
    private String admin;

    @BeforeEach
    void users() throws Exception {
        editor = AuthHttp.loginNewUser(port, "EDITOR");
        admin = AuthHttp.loginNewUser(port, "ADMIN");
    }

    // ---------- 定義 ----------

    /** 一串發送節點；陣列順序 = 參數順序，連線也照這個順序。 */
    @SafeVarargs
    private static Map<String, Object> chain(String event, Map<String, Object>... sends) {
        List<Map<String, Object>> nodes = new ArrayList<>();
        nodes.add(start());
        nodes.add(src(event, (String) sends[0].get("id")));
        for (int i = 0; i < sends.length; i++) {
            String next = i + 1 < sends.length ? (String) sends[i + 1].get("id") : "end_1";
            if ("SendMessageNode".equals(sends[i].get("type"))) {
                sends[i].put("outputs", obj("sent", next));
            } else {
                sends[i].put("outputs", obj("next", next));
            }
            nodes.add(sends[i]);
        }
        nodes.add(end("end_1"));
        return obj("name", "交易通知-" + uniq(), "description", null, "settings", obj(),
                "entry_node", "start", "nodes", nodes);
    }

    private static Map<String, Object> s(String id, String template, String channel, Object type) {
        return send(id, template, channel, type, obj());
    }

    private static Map<String, Object> named(Map<String, Object> node, String name) {
        node.put("name", name);
        return node;
    }

    private static List<String> summary(JsonNode items) {
        assertThat(items.isArray()).as("transactional_nodes 一定是陣列: " + items).isTrue();
        List<String> out = new ArrayList<>();
        for (JsonNode n : items) {
            out.add(String.join("|",
                    n.path("node_id").asString(),
                    n.path("template_id").asString(),
                    n.path("channel_id").asString(),
                    n.path("change").asString()));
        }
        return out;
    }

    // ---------- 草稿與審核 ----------

    private String newDraft(Map<String, Object> definition) throws Exception {
        DictionarySetup.enableFor(port, definition);
        String id = ok(as(editor, "POST", "/api/v1/journeys/drafts", obj("name", definition.get("name"))), 201)
                .path("journey_id")
                .asString();
        save(id, 1, definition);
        return id;
    }

    private void save(String journey, int revision, Map<String, Object> definition) throws Exception {
        ok(as(editor, "PUT", "/api/v1/journeys/" + journey + "/draft",
                obj("revision", revision, "definition", definition, "layout", null)), 200);
    }

    private JsonNode validate(String journey) throws Exception {
        return ok(as(editor, "POST", "/api/v1/journeys/" + journey + "/draft/validate", null), 200);
    }

    private JsonNode submit(String journey) throws Exception {
        int revision = ok(as(editor, "GET", "/api/v1/journeys/" + journey + "/draft", null), 200)
                .path("revision")
                .asInt();
        return ok(as(editor, "POST", "/api/v1/journeys/" + journey + "/draft/submit",
                obj("revision", revision)), 201);
    }

    private JsonNode approve(String journey, JsonNode review) throws Exception {
        return ok(as(admin, "POST", "/api/v1/journeys/" + journey + "/reviews/"
                + review.path("review_id").asString() + "/approve", obj()), 200);
    }

    private JsonNode reviews(String journey) throws Exception {
        return ok(as(admin, "GET", "/api/v1/journeys/" + journey + "/reviews", null), 200).path("items");
    }

    // ---------- 測試 ----------

    @Test
    void firstVersion_listsOnlyTransactionalNodes_inNodesOrder_asNew() throws Exception {
        String ev = "evt_tn_" + uniq();
        String j = newDraft(chain(ev,
                named(s("z_ship", "tpl_ship", "ch_a", TX), "出貨通知"),
                s("m_promo", "tpl_promo", "ch_a", "MARKETING"),
                s("m_default", "tpl_def", "ch_a", OMIT),
                s("a_otp", "tpl_otp", "ch_b", TX)));
        List<String> expected = List.of("z_ship|tpl_ship|ch_a|NEW", "a_otp|tpl_otp|ch_b|NEW");

        JsonNode report = validate(j);
        assertThat(report.path("valid").asBoolean()).as(report.toString()).isTrue();
        assertThat(summary(report.path("transactional_nodes"))).isEqualTo(expected);
        assertThat(report.path("transactional_nodes").get(0).path("node_name").asString()).isEqualTo("出貨通知");
        assertThat(report.path("transactional_nodes").get(1).path("node_name").isNull()).isTrue();

        JsonNode review = submit(j);
        assertThat(summary(review.path("transactional_nodes"))).isEqualTo(expected);
        assertThat(review.path("transactional_nodes").get(0).path("node_name").asString()).isEqualTo("出貨通知");
        JsonNode draft = ok(as(editor, "GET", "/api/v1/journeys/" + j + "/draft", null), 200);
        assertThat(summary(draft.path("latest_review").path("transactional_nodes"))).isEqualTo(expected);
        assertThat(summary(reviews(j).get(0).path("transactional_nodes"))).isEqualTo(expected);

        assertThat(summary(approve(j, review).path("transactional_nodes"))).isEqualTo(expected);
        assertThat(summary(reviews(j).get(0).path("transactional_nodes"))).as("核准後仍查得到").isEqualTo(expected);
    }

    @Test
    void laterVersions_markNewChangedAndUnchanged_againstTheLatestVersion() throws Exception {
        String ev = "evt_tn2_" + uniq();
        String j = newDraft(chain(ev,
                s("same", "tpl_1", "ch_a", TX),
                s("tpl", "tpl_2", "ch_a", TX),
                s("chan", "tpl_3", "ch_a", TX),
                s("was_marketing", "tpl_4", "ch_a", OMIT),
                waitDelay("was_wait", "PT1H", "end_1"),
                s("to_marketing", "tpl_6", "ch_a", TX)));
        approve(j, submit(j));
        List<String> first = summary(reviews(j).get(0).path("transactional_nodes"));

        Map<String, Object> v2 = chain(ev,
                named(s("same", "tpl_1", "ch_a", TX), "只改名稱"),
                s("tpl", "tpl_2b", "ch_a", TX),
                s("chan", "tpl_3", "ch_b", TX),
                s("was_marketing", "tpl_4", "ch_a", TX),
                s("was_wait", "tpl_5", "ch_a", TX),
                s("to_marketing", "tpl_6", "ch_a", "MARKETING"),
                s("added", "tpl_7", "ch_a", TX));
        save(j, 0, v2);
        List<String> expected = List.of(
                "same|tpl_1|ch_a|UNCHANGED",
                "tpl|tpl_2b|ch_a|CHANGED",
                "chan|tpl_3|ch_b|CHANGED",
                "was_marketing|tpl_4|ch_a|NEW",
                "was_wait|tpl_5|ch_a|NEW",
                "added|tpl_7|ch_a|NEW");
        assertThat(summary(validate(j).path("transactional_nodes"))).isEqualTo(expected);
        JsonNode review = submit(j);
        assertThat(review.path("base_version").asInt()).isEqualTo(1);
        assertThat(summary(review.path("transactional_nodes"))).isEqualTo(expected);
        approve(j, review);

        // 第三版跟第二版比：都一樣
        save(j, 0, v2);
        assertThat(summary(submit(j).path("transactional_nodes")))
                .hasSize(6)
                .allMatch(line -> line.endsWith("|UNCHANGED"));

        JsonNode all = reviews(j);
        assertThat(all).hasSize(3);
        assertThat(summary(all.get(1).path("transactional_nodes"))).as("舊紀錄之後不變").isEqualTo(expected);
        assertThat(summary(all.get(2).path("transactional_nodes"))).isEqualTo(first);
    }

    @Test
    void noTransactionalNode_isAnEmptyArray() throws Exception {
        String j = newDraft(chain("evt_tn3_" + uniq(), s("m", "tpl_1", "ch_a", OMIT)));

        assertThat(summary(validate(j).path("transactional_nodes"))).isEmpty();
        assertThat(summary(submit(j).path("transactional_nodes"))).isEmpty();
    }

    @Test
    void validate_listsThemEvenWhenTheDraftHasOtherErrors() throws Exception {
        Map<String, Object> definition = chain("evt_tn4_" + uniq(), s("t", "tpl_1", "ch_a", TX));
        String j = newDraft(definition);
        Map<String, Object> broken = s("t", "tpl_1", "ch_a", TX);
        save(j, 2, def(obj(), start(), src("evt_tn4_missing", "t"), broken));

        JsonNode report = validate(j);

        assertThat(report.path("valid").asBoolean()).isFalse();
        assertThat(summary(report.path("transactional_nodes"))).containsExactly("t|tpl_1|ch_a|NEW");
    }

    @Test
    void adminKeyVersions_keepTheListToo_comparedWithThePreviousVersion() throws Exception {
        String ev = "evt_tn5_" + uniq();
        String j = create(chain(ev, s("t", "tpl_1", "ch_a", TX), s("m", "tpl_m", "ch_a", OMIT)));
        assertThat(summary(reviews(j).get(0).path("transactional_nodes"))).containsExactly("t|tpl_1|ch_a|NEW");

        Map<String, Object> same = chain(ev, s("t", "tpl_1", "ch_a", TX), s("m", "tpl_m", "ch_a", OMIT));
        same.put("journey_id", j);
        create(same);
        assertThat(summary(reviews(j).get(0).path("transactional_nodes")))
                .containsExactly("t|tpl_1|ch_a|UNCHANGED");

        Map<String, Object> changed = chain(ev, s("t", "tpl_1b", "ch_a", TX), s("m", "tpl_m", "ch_a", TX));
        changed.put("journey_id", j);
        create(changed);
        assertThat(summary(reviews(j).get(0).path("transactional_nodes")))
                .containsExactly("t|tpl_1b|ch_a|CHANGED", "m|tpl_m|ch_a|NEW");
    }
}
