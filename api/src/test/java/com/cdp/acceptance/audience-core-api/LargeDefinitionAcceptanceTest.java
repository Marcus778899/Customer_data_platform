package com.cdp.acceptance.audiencecoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

import tools.jackson.databind.JsonNode;

/**
 * 回歸：上限內、值很多的 {@code ARRAY} 條件要算得出來（audience.md §5「已存的受眾因此一定算得出來」；
 * §2 試算與樣本沒有 500）。原本樣本查詢的參數超過 JDBC 一個敘述的上限。
 *
 * <p>只驗「算得出來、結果對」，不驗速度：資料只有三位客戶，查詢逾時放寬，慢的機器不會偶發回 503。
 */
@TestPropertySource(properties = {"cdp.audience.query-timeout=PT60S", "CDP_AUDIENCE_ESTIMATE_TIMEOUT=PT60S"})
class LargeDefinitionAcceptanceTest extends AudienceBase {

    private static final List<String> VALUES =
            IntStream.range(0, 100).mapToObj(String::valueOf).toList();

    private static Object[] leaves(int n, String field) {
        return Collections.nCopies(n, attr(field, "CONTAINS_ANY", VALUES)).toArray();
    }

    @Test
    void manyArrayValuesWithinLimits_canBeEstimatedAndSampled() throws Exception {
        String event = "bulk_" + uniq();
        ok(key("POST", "/api/v1/event-definitions", obj("event_name", event, "display_name", "大量條件" + uniq())), 201);
        createField(event, "items", "品項" + uniq(), "ARRAY", "PUBLIC", null);

        String member = person("tags", List.of("other"));
        String excluded = person("tags", List.of("99"));
        person("tags", List.of("other")); // 沒有事件
        event(member, event, daysAgo(1), "items", List.of("99"));
        event(excluded, event, daysAgo(1), "items", List.of("99"));

        // 葉節點 50；展開引用後 200
        String referenced = createId(def(and(leaves(50, "tags"))));
        Map<String, Object> definition = def(
                and(with(
                        behavior(event, "COUNT", "operator", "GTE", "value", 1),
                        "event_filter", and(leaves(49, "properties.items")))),
                exclude(referenced),
                exclude(referenced),
                exclude(referenced));

        assertResult("試算", estimate(definition), sample(definition), member);

        String id = createId(definition);
        assertResult("已存", savedEstimate(id), savedSample(id), member);
    }

    private static void assertResult(String label, JsonNode estimate, JsonNode sample, String member) {
        assertThat(estimate.path("matched").asInt()).as("%s: %s", label, estimate).isEqualTo(2);
        assertThat(estimate.path("excluded").asInt()).as("%s: %s", label, estimate).isEqualTo(1);
        assertThat(estimate.path("count").asInt()).as("%s: %s", label, estimate).isEqualTo(1);
        assertThat(new ArrayList<>(sampleIds(sample))).as("%s: %s", label, sample).containsExactly(member);
    }
}
