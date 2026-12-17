package com.cdp.landing;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.SortedSet;
import java.util.TreeSet;

import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;

import com.cdp.ingest.EventStore;
import com.cdp.ingest.EventValidator;
import com.cdp.ingest.NormalizedEvent;
import com.cdp.ingest.UndispatchedEvent;
import com.cdp.landing.LandingStore.EventImportRow;
import com.cdp.profile.IdentifierNormalizer;
import com.cdp.profile.PhoneProperties;

import tools.jackson.databind.json.JsonMapper;

/** 事件列吸收的判斷邏輯；認人與落地以替身取代。 */
class LandingEventImporterTest {

    private static final Instant SUBMITTED = Instant.parse("2026-12-01T00:00:00Z");
    private static final String IDS = "[{\"type\":\"EMAIL\",\"value\":\" A@B.com \"}]";

    private SortedSet<String> owners = new TreeSet<>();
    private boolean exists;
    private int ownerCalls;
    private boolean insertResult = true;
    private final List<NormalizedEvent> inserted = new ArrayList<>();
    private final List<Boolean> backfills = new ArrayList<>();

    private final EventStore store =
            new EventStore() {
                public boolean insertIfAbsent(NormalizedEvent event) {
                    return insertIfAbsent(event, false);
                }

                public boolean insertIfAbsent(NormalizedEvent event, boolean backfill) {
                    inserted.add(event);
                    backfills.add(backfill);
                    return insertResult;
                }

                public boolean exists(String eventId) {
                    return exists;
                }

                public List<UndispatchedEvent> lockUndispatched(int limit, Instant now) {
                    return List.of();
                }

                public void markDispatched(String eventId, Instant dispatchedAt, String outcome) {}

                public int recordFailure(String eventId, String error) {
                    return 0;
                }

                public void scheduleRetry(String eventId, Instant nextDispatchAt) {}
            };

    private final ProfileResolver resolver =
            new ProfileResolver(null) {
                @Override
                public SortedSet<String> owners(List<LandingIdentifier> identifiers) {
                    ownerCalls++;
                    return owners;
                }
            };

    private final LandingEventImporter importer =
            new LandingEventImporter(
                    new JsonMapper(),
                    new ProfileUpsertProcessor(
                            new JsonMapper(),
                            new IdentifierNormalizer(new PhoneProperties("886")),
                            resolver,
                            null,
                            () -> "X",
                            (PlatformTransactionManager) null),
                    resolver,
                    new EventValidator(),
                    store,
                    new LandingProperties(
                            Duration.ofSeconds(2), 10, Duration.ZERO, Duration.ofHours(1), 3,
                            Duration.ofDays(7), Duration.ofDays(30)));

    private EventImportRow row(String key, String name, Instant occurred, String ids, String props, boolean bf) {
        return new EventImportRow(7, "b", "etl", SUBMITTED, key, name, occurred, ids, props, bf, 0);
    }

    private LandingOutcome run(EventImportRow r, Instant now) {
        return importer.process(r, now);
    }

    private EventImportRow ok() {
        return row("K1", "order", SUBMITTED.minusSeconds(60), IDS, null, false);
    }

    @Test
    void knownProfile_isApplied_withSubmittedAtAsReceivedAt() {
        owners.add("P1");
        LandingOutcome o = run(ok(), SUBMITTED.plusSeconds(30));
        assertThat(o.status()).isEqualTo(LandingStatus.APPLIED);
        assertThat(o.profileId()).isEqualTo("P1");
        assertThat(o.eventId()).isEqualTo(EventIdDeriver.derive("etl", "K1"));
        NormalizedEvent e = inserted.get(0);
        assertThat(e.receivedAt()).isEqualTo(SUBMITTED);
        assertThat(e.identity().profileId()).isEqualTo("P1");
        assertThat(e.identity().identifiers().get(0).value()).isEqualTo("a@b.com");
        assertThat(e.context().trustLevel()).isEqualTo("VERIFIED");
        assertThat(backfills).containsExactly(false);
    }

    @Test
    void backfillFlag_isPassedToStore() {
        owners.add("P1");
        run(row("K1", "order", SUBMITTED.minusSeconds(60), IDS, "{\"a\":1}", true), SUBMITTED);
        assertThat(backfills).containsExactly(true);
        assertThat(inserted.get(0).properties()).containsEntry("a", 1);
    }

    @Test
    void existingValidEvent_isDuplicate_withoutResolvingOwner() {
        exists = true;
        owners.add("P1");
        LandingOutcome o = run(ok(), SUBMITTED);
        assertThat(o.status()).isEqualTo(LandingStatus.DUPLICATE);
        assertThat(o.eventId()).isEqualTo(EventIdDeriver.derive("etl", "K1"));
        assertThat(ownerCalls).isZero();
        assertThat(inserted).isEmpty();
    }

    @Test
    void existingButInvalidEvent_isRejected_notDuplicate() {
        exists = true;
        LandingOutcome o = run(row("K1", "Bad Name", SUBMITTED, "nonsense", null, false), SUBMITTED);
        assertThat(o.status()).isEqualTo(LandingStatus.REJECTED);
        assertThat(o.errors().stream().map(e -> e.field()).toList()).contains("name", "identifiers");
    }

    @Test
    void externalKey_countsCodePoints_notUtf16Units() {
        owners.add("P1");
        String emoji = "\uD83D\uDE00".repeat(200); // 200 個字元、400 個 UTF-16 單位
        assertThat(run(row(emoji, "order", SUBMITTED.minusSeconds(1), IDS, null, false), SUBMITTED).status())
                .isEqualTo(LandingStatus.APPLIED);
        assertThat(run(row(emoji + "a", "order", SUBMITTED.minusSeconds(1), IDS, null, false), SUBMITTED).status())
                .isEqualTo(LandingStatus.REJECTED);
    }

    @Test
    void propertiesSize_isMeasuredOnCompactSerialization() {
        owners.add("P1");
        // 緊湊序列化剛好 32768 位元組（{"a":"…"} 共 8 位元組外框）；jsonb 文字帶空白會超過，但仍須通過
        String atLimit = "{\"a\": \"" + "x".repeat(32 * 1024 - 8) + "\"}";
        assertThat(run(row("K", "order", SUBMITTED, IDS, atLimit, false), SUBMITTED).status())
                .isEqualTo(LandingStatus.APPLIED);
        String over = "{\"a\": \"" + "x".repeat(32 * 1024 - 7) + "\"}";
        assertThat(run(row("K2", "order", SUBMITTED, IDS, over, false), SUBMITTED).errors().get(0).field())
                .isEqualTo("properties");
    }

    @Test
    void insertLosingRace_isDuplicate() {
        owners.add("P1");
        insertResult = false;
        LandingOutcome o = run(ok(), SUBMITTED);
        assertThat(o.status()).isEqualTo(LandingStatus.DUPLICATE);
        assertThat(o.profileId()).isEqualTo("P1");
    }

    @Test
    void invalidKey_isRejected() {
        for (String key : new String[] {"   ", "", "k".repeat(201)}) {
            LandingOutcome o = run(row(key, "order", SUBMITTED, IDS, null, false), SUBMITTED);
            assertThat(o.status()).isEqualTo(LandingStatus.REJECTED);
            assertThat(o.errors().get(0).field()).isEqualTo("external_key");
        }
        assertThat(run(row("k".repeat(200), "order", SUBMITTED.minusSeconds(1), IDS, null, false), SUBMITTED).status())
                .isEqualTo(LandingStatus.PENDING);
    }

    @Test
    void invalidFields_areRejected_withContractPaths() {
        owners.add("P1");
        LandingOutcome o =
                run(
                        row("K", "Bad-Name", SUBMITTED.plusSeconds(3600),
                                "[{\"type\":\"EMAIL\",\"value\":\"x\"}]", "[1]", false),
                        SUBMITTED);
        assertThat(o.status()).isEqualTo(LandingStatus.REJECTED);
        assertThat(o.reason()).isEqualTo(LandingReason.VALIDATION_FAILED);
        assertThat(o.errors().stream().map(e -> e.field()).toList())
                .contains("name", "occurred_at", "identifiers[0].value", "properties");
        assertThat(inserted).isEmpty();
    }

    @Test
    void identifiersMissing_orPropertiesTooBig_areRejected() {
        assertThat(run(row("K", "order", SUBMITTED, "[]", null, false), SUBMITTED).errors().get(0).field())
                .isEqualTo("identifiers");
        String big = "{\"a\":\"" + "x".repeat(33 * 1024) + "\"}";
        assertThat(run(row("K", "order", SUBMITTED, IDS, big, false), SUBMITTED).errors().get(0).field())
                .isEqualTo("properties");
        assertThat(run(row("K", "order", SUBMITTED, IDS, "not json", false), SUBMITTED).errors().get(0).field())
                .isEqualTo("properties");
    }

    @Test
    void nullJsonProperties_isAccepted() {
        owners.add("P1");
        assertThat(run(row("K", "order", SUBMITTED, IDS, "null", false), SUBMITTED).status())
                .isEqualTo(LandingStatus.APPLIED);
        assertThat(inserted.get(0).properties()).isNull();
    }

    @Test
    void multipleOwners_isConflict() {
        owners.add("P1");
        owners.add("P2");
        LandingOutcome o = run(ok(), SUBMITTED);
        assertThat(o.status()).isEqualTo(LandingStatus.CONFLICT);
        assertThat(inserted).isEmpty();
    }

    @Test
    void noOwner_waits_thenGivesUpAtProfileWait() {
        assertThat(run(ok(), SUBMITTED.plus(Duration.ofMinutes(59))).status()).isEqualTo(LandingStatus.PENDING);
        LandingOutcome o = run(ok(), SUBMITTED.plus(Duration.ofHours(1)));
        assertThat(o.status()).isEqualTo(LandingStatus.REJECTED);
        assertThat(o.reason()).isEqualTo(LandingReason.PROFILE_NOT_FOUND);
        assertThat(o.errors()).isEmpty();
        assertThat(inserted).isEmpty();
    }
}
