package com.cdp.acceptance.audiencecoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

/** 驗收條件 1（audience.md §7）：近一年消費滿 5 萬、超過 90 天沒買、排除某受眾。 */
class ScenarioAcceptanceTest extends AudienceBase {

    private static final Duration SECOND = Duration.ofSeconds(1);

    private static Map<String, Object> spentAndDormant() {
        return and(
                with(aggregate("SUM", "amount", "GTE", 50000), "time_window", relative("P365D")),
                behavior("order_completed", "LAST_OCCURRED", "operator", "MORE_THAN_AGO", "value", "P90D"));
    }

    @Test
    void highValueDormantCustomersExcludingAnotherAudience() throws Exception {
        String exact50k = person("city", "台北");
        order(exact50k, 30000, daysAgo(200));
        order(exact50k, 20000, daysAgo(100));

        String oneShort = person("city", "台北");
        order(oneShort, 49999, daysAgo(100));

        String boughtExactly90DaysAgo = person("city", "台北");
        order(boughtExactly90DaysAgo, 60000, daysAgo(90));

        String boughtJustOver90DaysAgo = person("city", "台北");
        order(boughtJustOver90DaysAgo, 60000, daysAgo(90).minus(SECOND));

        String neverBought = person("city", "台北");

        String atWindowStart = person("city", "台北");
        order(atWindowStart, 60000, daysAgo(365));

        String beforeWindow = person("city", "台北");
        order(beforeWindow, 60000, daysAgo(365).minus(SECOND));

        String excluded = person("city", "高雄");
        order(excluded, 90000, daysAgo(120));

        // 晚於現在的事件不算：不能靠它湊金額
        String onlyFuture = person("city", "台北");
        order(onlyFuture, 90000, NOW.plusSeconds(120));
        // 也不能讓它變成「最近才買」
        String futureAfterOld = person("city", "台北");
        order(futureAfterOld, 70000, daysAgo(150));
        order(futureAfterOld, 100, NOW.plusSeconds(120));

        String blocklist = createId(def(attr("city", "EQ", "高雄")));
        Map<String, Object> definition = def(spentAndDormant(), exclude(blocklist));

        JsonNode e = estimate(definition);
        assertThat(e.path("matched").asInt()).as(e.toString()).isEqualTo(5);
        assertThat(e.path("excluded").asInt()).isEqualTo(1);
        assertThat(e.path("count").asInt()).isEqualTo(4);
        assertThat(e.path("total").asInt()).isEqualTo(10);
        assertThat(Instant.parse(e.path("as_of").asString())).isEqualTo(NOW);

        assertMembers("scenario", definition, exact50k, boughtJustOver90DaysAgo, atWindowStart, futureAfterOld);

        JsonNode saved = create("高價值沉睡客", definition);
        String id = saved.path("segment_id").asString();
        assertThat(saved.path("references").size()).isEqualTo(1);
        assertThat(saved.path("references").get(0).path("segment_id").asString()).isEqualTo(blocklist);
        JsonNode savedEstimate = savedEstimate(id);
        assertThat(savedEstimate.path("matched").asInt()).isEqualTo(5);
        assertThat(savedEstimate.path("excluded").asInt()).isEqualTo(1);
        assertThat(Instant.parse(savedSample(id).path("as_of").asString())).isEqualTo(NOW);
    }

    @Test
    void overlappingExclusionsCountEachPersonOnce() throws Exception {
        String keep = person("city", "台北", "age", 20);
        String both = person("city", "高雄", "age", 70);
        String onlyCity = person("city", "高雄", "age", 20);
        person("city", "高雄"); // 不符合樹的人即使在排除名單也不算進 excluded

        String byCity = createId(def(attr("city", "EQ", "高雄")));
        String byAge = createId(def(attr("age", "GT", 60)));
        Map<String, Object> definition = def(attr("age", "IS_NOT_NULL"), exclude(byCity), exclude(byAge));

        JsonNode e = estimate(definition);
        assertThat(e.path("matched").asInt()).as(e.toString()).isEqualTo(3);
        assertThat(e.path("excluded").asInt()).isEqualTo(2);
        assertThat(e.path("count").asInt()).isEqualTo(1);
        assertThat(e.path("total").asInt()).isEqualTo(4);
        assertMembers("exclusions", definition, keep);
        assertThat(List.of(both, onlyCity)).doesNotContain(keep);
    }

    @Test
    void emptyPlatform() throws Exception {
        JsonNode e = estimate(def(attr("city", "IS_NULL")));
        assertThat(e.path("count").asInt()).isZero();
        assertThat(e.path("total").asInt()).isZero();
        JsonNode s = sample(def(attr("city", "IS_NULL")));
        assertThat(s.path("items").size()).isZero();
        assertThat(s.path("columns").size()).isEqualTo(1);
    }
}
