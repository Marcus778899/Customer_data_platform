// 目錄是 audience-count-timeout-fix，package 沿用 audiencecoreapi：AudienceBase 是 package-private。
package com.cdp.acceptance.audiencecoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

/** 改寫人數的 SQL 後數字不可變（判定第 6 題「人數的 SQL」）。這些在改寫前就該通過，是改寫的防護網。 */
class EstimateCountDataAcceptanceTest extends AudienceBase {

    private void assertCounts(Map<String, Object> definition, int total, int matched, int excluded)
            throws Exception {
        for (JsonNode e : List.of(estimate(definition), savedEstimate(createId(definition)))) {
            assertThat(e.path("total").asInt()).as("total %s", e).isEqualTo(total);
            assertThat(e.path("matched").asInt()).as("matched %s", e).isEqualTo(matched);
            assertThat(e.path("excluded").asInt()).as("excluded %s", e).isEqualTo(excluded);
            assertThat(e.path("count").asInt()).as("count %s", e).isEqualTo(matched - excluded);
        }
    }

    private String older(int age) throws Exception {
        return createId(def(attr("age", "GT", age)));
    }

    @Test
    void noCustomersAtAll() throws Exception {
        assertCounts(def(attr("age", "GT", 30)), 0, 0, 0);
        assertCounts(def(attr("age", "GT", 30), exclude(older(50))), 0, 0, 0);
    }

    @Test
    void nobodyMatches() throws Exception {
        for (int i = 0; i < 3; i++) person("age", 20);
        assertCounts(def(attr("age", "GT", 30)), 3, 0, 0);
        // 不符合的人即使符合排除條件，也不算排除
        assertCounts(def(attr("age", "GT", 30), exclude(older(10))), 3, 0, 0);
    }

    @Test
    void everyMatchedCustomerIsExcluded_overlappingExclusionsCountOnce() throws Exception {
        person("age", 40);
        person("age", 60);
        person("age", 20);
        assertCounts(def(attr("age", "GT", 30), exclude(older(35)), exclude(older(15))), 3, 2, 2);
    }

    @Test
    void missingNullAndWrongTypedAttributes() throws Exception {
        String vip = createId(def(attr("vip", "EQ", true)));
        person("age", 40);
        person("age", 20);
        person("city", "台北");
        String text = person("city", "台北");
        String nul = person("city", "台北");
        person("age", 50, "vip", false);
        person("age", 50, "vip", true);
        jdbc.update("update profile set attributes = attributes || '{\"age\": \"forty\"}' where profile_id = ?", text);
        jdbc.update("update profile set attributes = attributes || '{\"age\": null}' where profile_id = ?", nul);
        jdbc.update("update profile set attributes = attributes || '{\"vip\": \"true\"}'"
                + " where attributes ->> 'vip' = 'false'");
        assertThat(count("select count(*) from profile where jsonb_typeof(attributes -> 'age') = 'string'"))
                .isEqualTo(1);
        assertThat(count("select count(*) from profile where jsonb_typeof(attributes -> 'vip') = 'string'"))
                .isEqualTo(1);

        assertCounts(def(attr("age", "GT", 30), exclude(vip)), 7, 3, 1);
    }

    @Test
    void behaviorConditionsAndReferencedAudiences() throws Exception {
        String big = createId(def(aggregate("SUM", "amount", "GTE", 1000)));
        String buyer = createId(def(behavior("order_completed", "COUNT", "operator", "GTE", "value", 1)));
        String p1 = person("age", 40);
        String p2 = person("age", 40);
        person("age", 40);
        String p4 = person("age", 20);
        order(p1, 2000, daysAgo(1));
        order(p2, 10, daysAgo(1));
        order(p4, 2000, daysAgo(1));

        assertCounts(def(attr("age", "GT", 30), exclude(big)), 4, 3, 1);
        assertCounts(def(segment(buyer, true), exclude(big)), 4, 3, 2);
        assertCounts(def(segment(buyer, false), exclude(big)), 4, 1, 0);
        assertCounts(def(and(segment(buyer, true), attr("age", "GT", 30))), 4, 2, 0);
    }
}
