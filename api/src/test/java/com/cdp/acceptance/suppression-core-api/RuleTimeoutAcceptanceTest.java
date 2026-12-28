package com.cdp.acceptance.suppressioncoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

import tools.jackson.databind.JsonNode;

/** suppression.md §5：預覽與指定的計算逾時 → 503，整筆不生效（沿用 CDP_AUDIENCE_QUERY_TIMEOUT）。 */
@TestPropertySource(properties = "cdp.audience.query-timeout=PT1S")
class RuleTimeoutAcceptanceTest extends SuppressionBase {

    @Test
    void slowCalculationReturns503_andLeavesNothingBehind() throws Exception {
        JsonNode f = field("STRING");
        String p = withAttribute(fkey(f), "yes");

        try (Held held = new Held("lock table profile in access exclusive mode")) {
            for (String path : List.of("/api/v1/suppression-rules/preview", "/api/v1/suppression-rules")) {
                assertProblem(key("POST", path, ruleBody(f, "yes")), 503, "SERVICE_UNAVAILABLE");
            }
        }

        assertThat(ok(key("GET", "/api/v1/suppression-rules", null), 200).path("items").size()).isZero();
        assertSuppressed(p, 0);
        rule(f, "yes");
        assertSuppressed(p, 1);
    }
}
