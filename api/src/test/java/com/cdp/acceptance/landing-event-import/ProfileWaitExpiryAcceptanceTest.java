package com.cdp.acceptance.landingeventimport;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** landing-event-import 驗收：契約 landing.md §3、§4 #6；等客戶滿 CDP_LANDING_PROFILE_WAIT → REJECTED / PROFILE_NOT_FOUND。 */
@TestPropertySource(properties = "cdp.landing.profile-wait=PT3S")
class ProfileWaitExpiryAcceptanceTest extends LandingEventBase {

    @Test
    void eventWithUnknownProfile_isRejectedProfileNotFound_afterWait_andNothingWritten() throws Exception {
        String sender = createSender();
        String email = "ghost-" + uniq() + "@example.com";

        long seq = sendEvent(sender, "b", "G-1", newEventName(), List.of(ident("EMAIL", email)));
        Map<String, Object> r = awaitEvent(sender, seq);

        assertThat(r.get("status")).isEqualTo("REJECTED");
        assertThat(r.get("reason")).isEqualTo("PROFILE_NOT_FOUND");
        assertThat(String.valueOf(r.get("errors"))).isEqualTo("[]");
        assertThat(r.get("event_id")).isNull();

        java.time.Instant submitted = jdbc.queryForObject(
                "select submitted_at from landing.event_import where seq = ?", java.time.OffsetDateTime.class, seq)
                .toInstant();
        assertThat(Duration.between(submitted, instantOf(r.get("processed_at"))))
                .as("不可早於等待時間").isGreaterThanOrEqualTo(Duration.ofSeconds(3));

        assertThat(coreEvents(sender)).isEmpty();
        assertThat(searchProfileIds(email)).as("不建客戶").isEmpty();
    }

    @Test
    void rejectedForWait_canBeResent_andAppliedOnceProfileExists() throws Exception {
        String sender = createSender();
        String email = "again-" + uniq() + "@example.com";
        long first = sendEvent(sender, "b", "R-1", newEventName(), List.of(ident("EMAIL", email)));
        assertThat(awaitEvent(sender, first).get("reason")).isEqualTo("PROFILE_NOT_FOUND");

        createCoreProfile(List.of(ident("EMAIL", email)));
        long second = sendEvent(sender, "b", "R-1", newEventName(), List.of(ident("EMAIL", email)));
        Map<String, Object> r = awaitEvent(sender, second);
        assertThat(r.get("status")).as("放棄後重送不算重複").isEqualTo("APPLIED");
    }
}
