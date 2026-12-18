package com.cdp.acceptance.landingeventimport;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** landing-event-import 驗收：契約 landing.md §4 #8（回填）；寫入 event，但不建旅程進度、不喚醒等待中的旅程進度。 */
class BackfillAcceptanceTest extends LandingEventBase {

    @Test
    void backfillEvent_isWritten_butDoesNotCreateEnrollment() throws Exception {
        String sender = createSender();
        String email = "bf-" + uniq() + "@example.com";
        String profileId = createCoreProfile(List.of(ident("EMAIL", email)));
        String evName = newEventName();
        createDelayJourney(evName);

        long seq = sendEvent(sender, "hist", "H-1", evName, OffsetDateTime.now().minusMinutes(1),
                List.of(ident("EMAIL", email)), null, true);
        Map<String, Object> r = awaitEvent(sender, seq);
        assertThat(r.get("status")).isEqualTo("APPLIED");
        assertThat(r.get("backfill")).isEqualTo(true);

        List<Map<String, Object>> events = coreEvents(sender);
        assertThat(events).hasSize(1);
        assertThat(events.get(0).get("backfill")).isEqualTo(true);
        assertThat(events.get(0).get("dispatch_outcome")).isEqualTo("BACKFILL");
        assertThat(events.get(0).get("dispatched_at")).isNotNull();

        dispatcher.runOnce();
        assertThat(enrollments(profileId)).isEmpty();
    }

    @Test
    void backfillEvent_doesNotWakeWaitingEnrollment_butNormalEventDoes() throws Exception {
        String sender = createSender();
        String email = "bw-" + uniq() + "@example.com";
        String profileId = createCoreProfile(List.of(ident("EMAIL", email)));
        String startEv = newEventName();
        String waitEv = newEventName();
        String journeyId = createWaitForEventJourney(startEv, waitEv);

        long s = sendEvent(sender, "b", "S-1", startEv, List.of(ident("EMAIL", email)));
        assertThat(awaitEvent(sender, s).get("status")).isEqualTo("APPLIED");
        dispatcher.runOnce();
        assertThat(enrollments(profileId)).containsEntry(journeyId, "WAITING");

        long bf = sendEvent(sender, "b", "W-backfill", waitEv, OffsetDateTime.now().minusSeconds(30),
                List.of(ident("EMAIL", email)), null, true);
        assertThat(awaitEvent(sender, bf).get("status")).isEqualTo("APPLIED");
        dispatcher.runOnce();
        assertThat(enrollments(profileId)).as("回填不喚醒").containsEntry(journeyId, "WAITING");

        long live = sendEvent(sender, "b", "W-live", waitEv, List.of(ident("EMAIL", email)));
        assertThat(awaitEvent(sender, live).get("status")).isEqualTo("APPLIED");
        dispatcher.runOnce();
        assertThat(enrollments(profileId)).as("非回填照常喚醒").containsEntry(journeyId, "COMPLETED");
    }

    @Test
    void backfillResend_isDuplicate() throws Exception {
        String sender = createSender();
        String email = "bd-" + uniq() + "@example.com";
        createCoreProfile(List.of(ident("EMAIL", email)));
        String evName = newEventName();
        long a = sendEvent(sender, "h", "H-2", evName, OffsetDateTime.now().minusDays(30),
                List.of(ident("EMAIL", email)), null, true);
        Map<String, Object> ra = awaitEvent(sender, a);
        long b = sendEvent(sender, "h", "H-2", evName, OffsetDateTime.now().minusDays(30),
                List.of(ident("EMAIL", email)), null, true);
        Map<String, Object> rb = awaitEvent(sender, b);
        assertThat(rb.get("status")).isEqualTo("DUPLICATE");
        assertThat(rb.get("event_id")).isEqualTo(ra.get("event_id"));
        assertThat(coreEvents(sender)).hasSize(1);
    }
}
