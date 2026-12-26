package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Timestamp;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.test.context.TestPropertySource;

import tools.jackson.databind.JsonNode;

/** 派工單背景：cdp.audience.* 的空字串當成預設值；門檻預設 1,000（D-108）。 */
@TestPropertySource(properties = {
    "cdp.audience.scan-interval=",
    "cdp.audience.scan-timeout=",
    "cdp.audience.entry-hold-threshold="
})
@Timeout(value = 90, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class EntryDefaultThresholdAcceptanceTest extends EntryEngineBase {

    @Test
    void emptySettings_meanDefaults_andMoreThanOneThousandIsHeld() throws Exception {
        String seg = fieldAudience();
        String journey = publishEntry(entryJourney(seg));
        Timestamp now = Timestamp.from(clock.instant());
        assertThat(jdbc.update(
                        "insert into profile (profile_id, attributes, created_at, updated_at)"
                                + " select '01' || lpad(g::text, 24, '0'), jsonb_build_object(cast(? as text), 'in'),"
                                + " ?, ? from generate_series(1, 1001) g",
                        field, now, now))
                .isEqualTo(1001);

        scan();

        JsonNode hold = onlyHold(journey);
        assertThat(hold.path("waiting_count").asInt()).isEqualTo(1001);
        assertThat(hold.path("threshold").asInt()).isEqualTo(1000);
        assertThat(count(journey)).isZero();
    }
}
