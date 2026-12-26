package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

/** journeys.md §4、§4.1、§4.2：條件節點判斷在不在受眾；{@code CONTAINS} 的數字元素（向量 26～29）。 */
class ConditionSegmentAcceptanceTest extends AudienceJourneyBase {

    private String endOf(String event, String journey, String profileId) throws Exception {
        send(event, profileId);
        return currentNode(onlyEnrollment(journey, profileId));
    }

    @Test
    void conditionNode_takesDifferentOutputs_andRecordsMembershipInPlainText() throws Exception {
        DictionarySetup.enableProfileField(port, "city");
        DictionarySetup.enableProfileField(port, "tier");
        String seg = audience(audienceDef(attr("city", "EQ", "cond_1")));
        String ev = "evt_c_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        String journey = publish(conditionJourney(ev, segment(seg, true)));
        String in = person("city", "cond_1");
        String out = person("city", "elsewhere");

        assertThat(endOf(ev, journey, in)).isEqualTo("end_yes");
        assertThat(endOf(ev, journey, out)).isEqualTo("end_no");

        for (Map.Entry<String, Boolean> c : Map.of(in, true, out, false).entrySet()) {
            JsonNode detail = ok(key("GET", "/api/v1/enrollments/" + onlyEnrollment(journey, c.getKey()), null), 200);
            JsonNode memberships = null;
            for (JsonNode t : detail.path("trace")) {
                if ("cond_1".equals(t.path("node_id").asString())) {
                    memberships = t.path("evaluated").path("segment_memberships");
                }
            }
            assertThat(memberships).isNotNull();
            assertThat(memberships.path(seg).isBoolean()).as("明文布林：" + memberships).isTrue();
            assertThat(memberships.path(seg).asBoolean()).isEqualTo(c.getValue());
            for (JsonNode path : detail.path("masked_paths")) {
                assertThat(path.asString()).doesNotContain("segment_memberships");
            }
        }
    }

    @Test
    void segmentLeaf_mixesWithAttributesAndNot() throws Exception {
        DictionarySetup.enableProfileField(port, "city");
        DictionarySetup.enableProfileField(port, "tier");
        String seg = audience(audienceDef(attr("city", "EQ", "cond_2")));
        String ev = "evt_m_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        // 在受眾內且 tier = gold，或不在受眾內（NOT）且 tier = vip
        Object condition = group("OR",
                group("AND", segment(seg, true), attr("tier", "EQ", "gold")),
                group("AND", group("NOT", segment(seg, true)), attr("tier", "EQ", "vip")));
        String journey = publish(conditionJourney(ev, condition));

        assertThat(endOf(ev, journey, person("city", "cond_2", "tier", "gold"))).isEqualTo("end_yes");
        assertThat(endOf(ev, journey, person("city", "cond_2", "tier", "vip"))).isEqualTo("end_no");
        assertThat(endOf(ev, journey, person("city", "other", "tier", "vip"))).isEqualTo("end_yes");
        assertThat(endOf(ev, journey, person("city", "other", "tier", "gold"))).isEqualTo("end_no");
    }

    @Test
    void conditionNode_withMissingAudience_isRejected() throws Exception {
        String ev = "evt_nx_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, conditionJourney(ev, segment("01JF0SEGMENT00000000000ZZ", true)));

        JsonNode report = ok(validateRaw(editor, id), 200);

        assertThat(report.path("valid").asBoolean()).isFalse();
        JsonNode issue = errorAt(report, "cond_1");
        assertThat(issue).as(report.toString()).isNotNull();
        assertThat(issue.path("field").asString()).startsWith("definition.nodes[2].config.condition");
    }

    @Test
    void contains_comparesNumericArrayElementsByValue() throws Exception {
        String field = newProfileField("ARRAY");
        String ev = "evt_v_" + uniq();
        record Vector(int no, List<Object> actual, Object value, String end) {}
        List<Vector> vectors = List.of(
                new Vector(26, List.of(5, 7), "5", "end_yes"),
                new Vector(27, List.of(5.0), "5", "end_yes"),
                new Vector(28, List.of(5), "abc", "end_no"),
                new Vector(29, List.of("1"), 1, "end_no"));
        for (Vector v : vectors) {
            DictionarySetup.enableEvent(port, ev + "_" + v.no());
            String journey = publish(conditionJourney(ev + "_" + v.no(), attr(field, "CONTAINS", v.value())));
            String p = person(field, v.actual());
            assertThat(endOf(ev + "_" + v.no(), journey, p)).as("向量 " + v.no()).isEqualTo(v.end());
        }
    }

    /** audience-core-api review 建議 9：ARRAY 值含逗號、引號，以及 CONTAINS_ALL 混合字串與數字（真資料庫）。 */
    @Test
    void audienceArrayValues_withCommaQuoteAndMixedTypes() throws Exception {
        String field = newProfileField("ARRAY");
        person(field, List.of("a,b", "say \"hi\""));
        person(field, List.of("x", 5));
        person(field, List.of("x", "5"));
        person(field, List.of("a", "b"));

        assertThat(count(attr(field, "CONTAINS_ALL", List.of("a,b", "say \"hi\"")))).isEqualTo(1);
        assertThat(count(attr(field, "CONTAINS_ANY", List.of("a,b")))).isEqualTo(1);
        assertThat(count(attr(field, "CONTAINS_ALL", List.of("x", "5")))).isEqualTo(2);
    }

    private int count(Object tree) throws Exception {
        return ok(key("POST", "/api/v1/audiences/estimate", obj("definition", audienceDef(tree))), 200)
                .path("count")
                .asInt();
    }
}
