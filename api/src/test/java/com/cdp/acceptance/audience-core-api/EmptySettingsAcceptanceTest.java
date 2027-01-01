package com.cdp.acceptance.audiencecoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** 派工單背景：Makefile 把 .env 沒有的變數 export 成空字串，cdp.audience.* 要當成預設值。 */
@TestPropertySource(properties = {
    "cdp.audience.query-timeout=",
    "CDP_AUDIENCE_ESTIMATE_TIMEOUT=",
    "cdp.audience.query-concurrency=",
    "cdp.audience.scan-interval=",
    "cdp.audience.scan-timeout=",
    "cdp.audience.entry-hold-threshold="
})
class EmptySettingsAcceptanceTest extends AudienceBase {

    @Test
    void emptyStringsMeanDefaults() throws Exception {
        String a = person("city", "台北");
        assertThat(estimate(def(attr("city", "EQ", "台北"))).path("count").asInt()).isEqualTo(1);
        assertThat(sampleIds(sample(def(attr("city", "EQ", "台北"))))).containsExactly(a);
    }
}
