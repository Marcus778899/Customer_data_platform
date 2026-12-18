package com.cdp.acceptance.landingeventimport;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** landing-event-import 驗收：契約 landing.md §3、§4 #3～#6；事件列吸收、重送、衝突、格式錯誤、先到事件後到客戶。 */
class EventImportAcceptanceTest extends LandingEventBase {

    @Test
    void knownProfile_isApplied_andTriggersJourney_visibleInTraceApi() throws Exception {
        String sender = createSender();
        String email = "ev-" + uniq() + "@example.com";
        String profileId = createCoreProfile(List.of(ident("EMAIL", email)));
        String evName = newEventName();
        String journeyId = createDelayJourney(evName);

        long seq = sendEvent(sender, "b1", "ORD-1", evName, List.of(ident("EMAIL", " " + email.toUpperCase() + " ")));
        Map<String, Object> r = awaitEvent(sender, seq);

        assertThat(r.get("status")).isEqualTo("APPLIED");
        assertThat(r.get("reason")).isNull();
        assertThat(r.get("profile_id")).isEqualTo(profileId);
        assertThat((String) r.get("event_id")).isEqualTo(expectedEventId(sender, "ORD-1"));
        assertThat(r.get("processed_at")).isNotNull();

        List<Map<String, Object>> events = coreEvents(sender);
        assertThat(events).hasSize(1);
        Map<String, Object> e = events.get(0);
        assertThat(e.get("event_id")).isEqualTo(r.get("event_id"));
        assertThat(e.get("source_type")).isEqualTo("EXTERNAL_SYSTEM");
        assertThat(e.get("name")).isEqualTo(evName);
        assertThat(JSON.readTree((String) e.get("identity")).path("profile_id").asString()).isEqualTo(profileId);
        assertThat(JSON.readTree((String) e.get("context")).path("trust_level").asString()).isEqualTo("VERIFIED");
        assertThat(e.get("backfill")).isEqualTo(false);

        dispatcher.runOnce();
        assertThat(enrollments(profileId)).containsEntry(journeyId, "WAITING");
    }

    @Test
    void eventDoesNotAddIdentifiers_toTheOwner() throws Exception {
        String sender = createSender();
        String email = "own-" + uniq() + "@example.com";
        String extra = "m" + uniq();
        String profileId = createCoreProfile(List.of(ident("EMAIL", email)));

        long seq = sendEvent(sender, "b1", "K1", newEventName(),
                List.of(ident("EMAIL", email), ident("MEMBER_ID", extra)));
        assertThat(awaitEvent(sender, seq).get("status")).isEqualTo("APPLIED");

        assertThat(profile(profileId).path("identifiers")).hasSize(1);
        assertThat(searchProfileIds(extra)).isEmpty();
    }

    @Test
    void resend_isDuplicate_sameEventId_noSecondRow_evenWhenContentDiffers() throws Exception {
        String sender = createSender();
        String email = "dup-" + uniq() + "@example.com";
        createCoreProfile(List.of(ident("EMAIL", email)));
        String evName = newEventName();

        long first = sendEvent(sender, "crm-1", "ORD-9", evName, List.of(ident("EMAIL", email)));
        Map<String, Object> r1 = awaitEvent(sender, first);
        assertThat(r1.get("status")).isEqualTo("APPLIED");

        // occurred_at、內容、甚至識別碼都不同，仍是同一事件；DUPLICATE 先於認人判斷
        long second = sendEvent(sender, "crm-1", "ORD-9", evName, OffsetDateTime.now().minusHours(3),
                List.of(ident("EMAIL", "nobody-" + uniq() + "@example.com")), Map.of("amount", 5), false);
        Map<String, Object> r2 = awaitEvent(sender, second);

        assertThat(r2.get("status")).isEqualTo("DUPLICATE");
        assertThat(r2.get("reason")).isNull();
        assertThat(r2.get("event_id")).isEqualTo(r1.get("event_id"));
        assertThat(coreEvents(sender)).hasSize(1);
    }

    @Test
    void batchSummary_countsAppliedAndDuplicate_visibleToSender() throws Exception {
        String sender = createSender();
        String email = "sum-" + uniq() + "@example.com";
        createCoreProfile(List.of(ident("EMAIL", email)));
        long a = sendEvent(sender, "bs", "K1", newEventName(), List.of(ident("EMAIL", email)));
        awaitEvent(sender, a);
        long b = sendEvent(sender, "bs", "K1", newEventName(), List.of(ident("EMAIL", email)));
        awaitEvent(sender, b);

        try (var c = connect(sender);
                var ps = c.prepareStatement(
                        "select total, applied, duplicate, rejected, conflict, pending, complete"
                                + " from landing.batch_summary where kind = 'EVENT' and batch_id = 'bs'");
                var rs = ps.executeQuery()) {
            assertThat(rs.next()).isTrue();
            assertThat(rs.getLong("total")).isEqualTo(2);
            assertThat(rs.getLong("applied")).isEqualTo(1);
            assertThat(rs.getLong("duplicate")).isEqualTo(1);
            assertThat(rs.getLong("rejected") + rs.getLong("conflict") + rs.getLong("pending")).isZero();
            assertThat(rs.getBoolean("complete")).isTrue();
        }
    }

    @Test
    void sameExternalKey_fromDifferentSenders_areDifferentEvents() throws Exception {
        String s1 = createSender();
        String s2 = createSender();
        String email = "two-" + uniq() + "@example.com";
        createCoreProfile(List.of(ident("EMAIL", email)));
        long a = sendEvent(s1, "b", "SAME", newEventName(), List.of(ident("EMAIL", email)));
        long b = sendEvent(s2, "b", "SAME", newEventName(), List.of(ident("EMAIL", email)));
        Map<String, Object> ra = awaitEvent(s1, a);
        Map<String, Object> rb = awaitEvent(s2, b);
        assertThat(ra.get("status")).isEqualTo("APPLIED");
        assertThat(rb.get("status")).isEqualTo("APPLIED");
        assertThat(ra.get("event_id")).isNotEqualTo(rb.get("event_id"));
    }

    @Test
    void duplicateOfEventAlreadyIngestedOverHttp_sharesDeduplication() throws Exception {
        String sender = createSender();
        String email = "http-" + uniq() + "@example.com";
        String profileId = createCoreProfile(List.of(ident("EMAIL", email)));
        String evName = newEventName();
        String eventId = expectedEventId(sender, "HTTP-1");

        Map<String, Object> body = new java.util.LinkedHashMap<>();
        body.put("event_id", eventId);
        body.put("source_type", "EXTERNAL_SYSTEM");
        body.put("source_id", sender);
        body.put("name", evName);
        body.put("occurred_at", OffsetDateTime.now().minusMinutes(2).toInstant().toString());
        body.put("identity", Map.of("profile_id", profileId));
        var resp = com.cdp.acceptance.security.AuthHttp.bearer(
                port, "POST", "/api/v1/events", com.cdp.acceptance.security.AuthHttp.INGEST_KEY, json(body));
        assertThat(resp.status()).as(resp.body()).isEqualTo(202);

        long seq = sendEvent(sender, "b", "HTTP-1", evName, List.of(ident("EMAIL", email)));
        Map<String, Object> r = awaitEvent(sender, seq);
        assertThat(r.get("status")).isEqualTo("DUPLICATE");
        assertThat(r.get("event_id")).isEqualTo(eventId);
        assertThat(coreEvents(sender)).hasSize(1);
    }

    @Test
    void identifiersOwnedByDifferentProfiles_isConflict_andWritesNothing() throws Exception {
        String sender = createSender();
        String email = "c1-" + uniq() + "@example.com";
        String member = "m" + uniq();
        String p1 = createCoreProfile(List.of(ident("EMAIL", email)));
        String p2 = createCoreProfile(List.of(ident("MEMBER_ID", member)));

        long seq = sendEvent(sender, "b", "CF-1", newEventName(),
                List.of(ident("EMAIL", email), ident("MEMBER_ID", member)));
        Map<String, Object> r = awaitEvent(sender, seq);

        assertThat(r.get("status")).isEqualTo("CONFLICT");
        assertThat(r.get("reason")).isEqualTo("IDENTIFIER_CONFLICT");
        assertThat(String.valueOf(r.get("errors"))).doesNotContain(p1).doesNotContain(p2);
        assertThat(coreEvents(sender)).isEmpty();
        assertThat(profile(p1).path("identifiers")).hasSize(1);
        assertThat(profile(p2).path("identifiers")).hasSize(1);
    }

    @Test
    void invalidRows_areRejected_withReasonAndFieldPath_andNotWritten() throws Exception {
        String sender = createSender();
        String email = "bad-" + uniq() + "@example.com";
        createCoreProfile(List.of(ident("EMAIL", email)));
        OffsetDateTime ok = OffsetDateTime.now().minusMinutes(1);
        String goodIds = json(List.of(ident("EMAIL", email)));

        long badName = sendEventRaw(sender, "bad", "K-name", "Bad-Name", ok, goodIds, null, false);
        long badIdent = sendEventRaw(sender, "bad", "K-ident", newEventName(), ok,
                json(List.of(ident("EMAIL", email), ident("EMAIL", "not-an-email"))), null, false);
        long future = sendEventRaw(sender, "bad", "K-future", newEventName(), OffsetDateTime.now().plusHours(1),
                goodIds, null, false);
        long badProps = sendEventRaw(sender, "bad", "K-props", newEventName(), ok, goodIds, "[1,2]", false);
        long blankKey = sendEventRaw(sender, "bad", "   ", newEventName(), ok, goodIds, null, false);
        long noIds = sendEventRaw(sender, "bad", "K-noids", newEventName(), ok, "[]", null, false);

        Map<String, String> expectedField = new java.util.LinkedHashMap<>();
        expectedField.put("K-name", "name");
        expectedField.put("K-ident", "identifiers[1].value");
        expectedField.put("K-future", "occurred_at");
        expectedField.put("K-props", "properties");
        expectedField.put("   ", "external_key");
        expectedField.put("K-noids", "identifiers");
        long[] seqs = {badName, badIdent, future, badProps, blankKey, noIds};
        String[] keys = {"K-name", "K-ident", "K-future", "K-props", "   ", "K-noids"};
        for (int i = 0; i < seqs.length; i++) {
            Map<String, Object> r = awaitEvent(sender, seqs[i]);
            assertThat(r.get("status")).as(keys[i]).isEqualTo("REJECTED");
            assertThat(r.get("reason")).as(keys[i]).isEqualTo("VALIDATION_FAILED");
            assertThat(hasField(r.get("errors"), expectedField.get(keys[i])))
                    .as("%s errors=%s", keys[i], r.get("errors")).isTrue();
            assertThat(String.valueOf(r.get("errors"))).as("不含輸入值").doesNotContain("not-an-email").doesNotContain(email);
        }
        assertThat(coreEvents(sender)).isEmpty();
    }

    @Test
    void eventBeforeProfile_waits_thenApplied_whenProfileArrives() throws Exception {
        String sender = createSender();
        String email = "late-" + uniq() + "@example.com";
        String evName = newEventName();
        String journeyId = createDelayJourney(evName);

        long seq = sendEvent(sender, "b", "WAIT-1", evName, List.of(ident("EMAIL", email)));
        Thread.sleep(1500);
        Map<String, Object> waiting = eventResult(sender, seq);
        assertThat(waiting.get("status")).isEqualTo("PENDING");
        assertThat(waiting.get("processed_at")).isNull();
        assertThat(searchProfileIds(email)).as("事件列不建客戶").isEmpty();
        assertThat(coreEvents(sender)).isEmpty();

        long pseq = sendProfile(sender, "b", List.of(ident("EMAIL", email)), Map.of("name", "Late"));
        String profileId = (String) awaitProfile(sender, pseq).get("profile_id");

        Map<String, Object> r = awaitEvent(sender, seq);
        assertThat(r.get("status")).isEqualTo("APPLIED");
        assertThat(r.get("profile_id")).isEqualTo(profileId);
        dispatcher.runOnce();
        assertThat(enrollments(profileId)).containsEntry(journeyId, "WAITING");
    }

    @Test
    void waitingForProfile_doesNotMakeEventLate_receivedAtIsSubmittedAt() throws Exception {
        String sender = createSender();
        String email = "nl-" + uniq() + "@example.com";
        String evName = newEventName();
        String journeyId = createDelayJourney(evName);

        // occurred_at 距離遲到門檻（24 小時）只剩約 4 秒；等客戶超過 4 秒後，若以處理時間當 received_at 就會變遲到
        OffsetDateTime occurred = OffsetDateTime.now().minusHours(24).plusSeconds(4);
        long seq = sendEvent(sender, "b", "NL-1", evName, occurred, List.of(ident("EMAIL", email)), null, false);
        Thread.sleep(6000);
        assertThat(eventResult(sender, seq).get("status")).isEqualTo("PENDING");
        long pseq = sendProfile(sender, "b", List.of(ident("EMAIL", email)), null);
        String profileId = (String) awaitProfile(sender, pseq).get("profile_id");
        assertThat(awaitEvent(sender, seq).get("status")).isEqualTo("APPLIED");

        Map<String, Object> e = coreEvents(sender).get(0);
        java.time.Instant submitted = jdbc.queryForObject(
                "select submitted_at from landing.event_import where seq = ?", java.time.OffsetDateTime.class, seq)
                .toInstant();
        assertThat(instantOf(e.get("received_at"))).isEqualTo(submitted);

        dispatcher.runOnce();
        assertThat(jdbc.queryForObject("select dispatch_outcome from event where event_id = ?", String.class,
                (String) e.get("event_id"))).isEqualTo("DISPATCHED");
        assertThat(enrollments(profileId)).containsEntry(journeyId, "WAITING");
    }

    @Test
    void lateEvent_notBackfill_followsLateRule_noNewEnrollment() throws Exception {
        String sender = createSender();
        String email = "old-" + uniq() + "@example.com";
        String profileId = createCoreProfile(List.of(ident("EMAIL", email)));
        String evName = newEventName();
        createDelayJourney(evName);

        long seq = sendEvent(sender, "b", "OLD-1", evName, OffsetDateTime.now().minusHours(25),
                List.of(ident("EMAIL", email)), null, false);
        assertThat(awaitEvent(sender, seq).get("status")).isEqualTo("APPLIED");
        dispatcher.runOnce();

        assertThat(jdbc.queryForObject("select dispatch_outcome from event where event_id = ?", String.class,
                expectedEventId(sender, "OLD-1"))).isEqualTo("LATE");
        assertThat(enrollments(profileId)).isEmpty();
    }
}
