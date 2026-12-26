package com.cdp.landing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.delivery.LoopProperties;
import com.cdp.landing.LandingStore.EventImportRow;
import com.cdp.landing.LandingStore.ProfileUpsertRow;
import com.cdp.profile.IdentifierNormalizer;
import com.cdp.profile.PhoneProperties;

import tools.jackson.databind.json.JsonMapper;

/** 取件迴圈的流程：每列一個交易、失敗隔離與重試、事件列接點、清理。存取與吸收器以替身取代。 */
class LandingImporterTest {

    private static final Instant NOW = Instant.parse("2026-12-01T00:00:00Z");
    private static final Duration RETRY = Duration.ofMinutes(1);

    /** 記錄呼叫的 in-memory 存取。 */
    private static class FakeStore implements LandingStore {
        final Deque<ProfileUpsertRow> profiles = new ArrayDeque<>();
        final Deque<EventImportRow> events = new ArrayDeque<>();
        final List<String> calls = new ArrayList<>();
        int attempts;
        int deleteResult;
        int deleteCalls;
        Instant doneBefore;
        Instant failedBefore;
        boolean lockFails;

        @Override
        public Optional<ProfileUpsertRow> lockNextProfileRow(Instant now) {
            if (lockFails) {
                throw new IllegalStateException("db down");
            }
            return Optional.ofNullable(profiles.pollFirst());
        }

        @Override
        public Optional<EventImportRow> lockNextEventRow(Instant now) {
            return Optional.ofNullable(events.pollFirst());
        }

        @Override
        public void completeProfile(long seq, LandingOutcome outcome, Instant now) {
            calls.add("completeProfile " + seq + " " + outcome.status() + " " + outcome.reason());
        }

        @Override
        public void completeEvent(long seq, LandingOutcome outcome, Instant now) {
            calls.add("completeEvent " + seq + " " + outcome.status());
        }

        @Override
        public void deferEvent(long seq, Instant next) {
            calls.add("deferEvent " + seq + " " + next);
        }

        @Override
        public int recordProfileFailure(long seq, Instant next) {
            calls.add("failProfile " + seq + " " + next);
            return ++attempts;
        }

        @Override
        public int recordEventFailure(long seq, Instant next) {
            calls.add("failEvent " + seq + " " + next);
            return ++attempts;
        }

        @Override
        public int deleteExpired(Instant done, Instant failed, int limit) {
            deleteCalls++;
            doneBefore = done;
            failedBefore = failed;
            return deleteResult;
        }
    }

    private final FakeStore store = new FakeStore();
    private final List<String> txEvents = new ArrayList<>();
    private RuntimeException processFailure;
    private Error processError;

    private final PlatformTransactionManager tm =
            new PlatformTransactionManager() {
                @Override
                public TransactionStatus getTransaction(TransactionDefinition definition) {
                    return new SimpleTransactionStatus();
                }

                @Override
                public void commit(TransactionStatus status) {
                    txEvents.add("commit");
                }

                @Override
                public void rollback(TransactionStatus status) {
                    txEvents.add("rollback");
                }
            };

    private final ProfileUpsertProcessor profileProcessor =
            new ProfileUpsertProcessor(
                    new JsonMapper(),
                    new IdentifierNormalizer(new PhoneProperties("886")),
                    new ProfileResolver(null),
                    null,
                    () -> "X",
                    tm) {
                @Override
                public LandingOutcome process(ProfileUpsertRow row, Instant now) {
                    if (processError != null && row.seq() == 1) {
                        throw processError;
                    }
                    if (processFailure != null) {
                        throw processFailure;
                    }
                    return LandingOutcome.applied("P" + row.seq());
                }
            };

    private LandingImporter importer(int batch, int maxAttempts, EventImportProcessor events) {
        LandingProperties props =
                new LandingProperties(Duration.ofSeconds(2), batch, RETRY, Duration.ofHours(1), maxAttempts,
                        Duration.ofDays(7), Duration.ofDays(30));
        return new LandingImporter(
                store, profileProcessor, Optional.ofNullable(events), props,
                new LoopProperties(Duration.ofMillis(200)), new TransactionTemplate(tm),
                Clock.fixed(NOW, ZoneOffset.UTC));
    }

    private static ProfileUpsertRow profile(long seq) {
        return new ProfileUpsertRow(seq, "b", "etl", NOW, "[]", null, 0);
    }

    private static EventImportRow event(long seq) {
        return new EventImportRow(seq, "b", "etl", NOW, "k" + seq, "n", NOW, "[]", null, false, 0);
    }

    @Test
    void profileRows_areProcessedInOrder_andCompleted() {
        store.profiles.add(profile(1));
        store.profiles.add(profile(2));
        int n = importer(10, 5, null).runOnce();
        assertThat(n).isEqualTo(2);
        assertThat(store.calls).containsExactly("completeProfile 1 APPLIED null", "completeProfile 2 APPLIED null");
    }

    @Test
    void batchSizeCapsRowsPerRound() {
        for (int i = 1; i <= 5; i++) {
            store.profiles.add(profile(i));
        }
        assertThat(importer(2, 5, null).runOnce()).isEqualTo(2);
        assertThat(store.profiles).hasSize(3);
    }

    @Test
    void unexpectedError_rollsBackRow_recordsFailureInNewTransaction_andContinues() {
        store.profiles.add(profile(1));
        processFailure = new IllegalStateException("boom");
        int n = importer(10, 5, null).runOnce();
        assertThat(n).isEqualTo(1);
        assertThat(store.calls).containsExactly("failProfile 1 " + NOW.plus(RETRY));
        assertThat(txEvents).containsExactly("rollback", "commit", "commit"); // 回滾該列、新交易記失敗、再一次空取件
    }

    @Test
    void reachingMaxAttempts_writesProcessingFailed() {
        store.profiles.add(profile(1));
        store.attempts = 4;
        processFailure = new IllegalStateException("boom");
        importer(10, 5, null).runOnce();
        assertThat(store.calls)
                .containsExactly("failProfile 1 " + NOW.plus(RETRY), "completeProfile 1 REJECTED PROCESSING_FAILED");
    }

    @Test
    void lockFailure_propagates_andTickLogsInsteadOfThrowing() {
        store.lockFails = true;
        LandingImporter importer = importer(10, 5, null);
        assertThatThrownBy(importer::runOnce).isInstanceOf(IllegalStateException.class);
        importer.tick(); // 不丟例外；仍會清理
        assertThat(store.deleteCalls).isEqualTo(1);
    }

    @Test
    void withoutEventProcessor_eventRowsAreNotTaken() {
        store.events.add(event(1));
        assertThat(importer(10, 5, null).runOnce()).isZero();
        assertThat(store.events).hasSize(1);
    }

    @Test
    void eventRows_completedDeferredOrFailedByProcessor() {
        store.events.add(event(1));
        store.events.add(event(2));
        store.events.add(event(3));
        EventImportProcessor processor =
                (row, now) -> {
                    if (row.seq() == 1) return LandingOutcome.appliedEvent("P", "E");
                    if (row.seq() == 2) return LandingOutcome.pending();
                    throw new IllegalStateException("boom");
                };
        assertThat(importer(10, 5, processor).runOnce()).isEqualTo(3);
        assertThat(store.calls)
                .containsExactly(
                        "completeEvent 1 APPLIED", "deferEvent 2 " + NOW.plus(RETRY), "failEvent 3 " + NOW.plus(RETRY));
    }

    @Test
    void eventFailure_atMaxAttempts_writesProcessingFailed() {
        store.events.add(event(1));
        store.attempts = 0;
        EventImportProcessor processor =
                (row, now) -> {
                    throw new IllegalStateException("boom");
                };
        importer(10, 1, processor).runOnce();
        assertThat(store.calls).contains("completeEvent 1 REJECTED");
    }

    @Test
    void eventLockFailure_propagates() {
        EventImportProcessor processor = (row, now) -> LandingOutcome.pending();
        store.events.add(event(1));
        FakeStore failing =
                new FakeStore() {
                    @Override
                    public Optional<EventImportRow> lockNextEventRow(Instant now) {
                        throw new IllegalStateException("db down");
                    }
                };
        LandingProperties props =
                new LandingProperties(Duration.ofSeconds(2), 5, RETRY, Duration.ofHours(1), 5, Duration.ofDays(7), Duration.ofDays(30));
        LandingImporter importer =
                new LandingImporter(failing, profileProcessor, Optional.of(processor), props,
                        new LoopProperties(Duration.ofMillis(200)), new TransactionTemplate(tm), Clock.fixed(NOW, ZoneOffset.UTC));
        assertThatThrownBy(importer::runOnce).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void tick_cleansUpWithRetentionBoundaries() {
        importer(10, 5, null).tick();
        assertThat(store.doneBefore).isEqualTo(NOW.minus(Duration.ofDays(7)));
        assertThat(store.failedBefore).isEqualTo(NOW.minus(Duration.ofDays(30)));
        assertThat(store.deleteCalls).isEqualTo(1);
    }

    @Test
    void cleanup_repeatsWhileFull_andSurvivesErrors() {
        store.deleteResult = LandingImporter.CLEANUP_LIMIT;
        importer(10, 5, null).tick();
        assertThat(store.deleteCalls).isGreaterThan(1); // 滿批續做，直到 maxDrain 到期
        FakeStore broken =
                new FakeStore() {
                    @Override
                    public int deleteExpired(Instant d, Instant f, int limit) {
                        throw new IllegalStateException("db down");
                    }
                };
        LandingProperties props =
                new LandingProperties(Duration.ofSeconds(2), 5, RETRY, Duration.ofHours(1), 5, Duration.ofDays(7), Duration.ofDays(30));
        new LandingImporter(broken, profileProcessor, Optional.empty(), props,
                new LoopProperties(Duration.ofMillis(1)), new TransactionTemplate(tm), Clock.fixed(NOW, ZoneOffset.UTC))
                .tick();
    }

    @Test
    void errorOnProfileRow_recordsFailureForThatRowOnly_andContinues() {
        store.profiles.add(profile(1));
        store.profiles.add(profile(2));
        processError = new OutOfMemoryError("simulated");
        assertThat(importer(10, 5, null).runOnce()).isEqualTo(2);
        assertThat(store.calls)
                .containsExactly("failProfile 1 " + NOW.plus(RETRY), "completeProfile 2 APPLIED null");
    }

    @Test
    void errorOnEventRow_atMaxAttempts_writesProcessingFailed_andContinues() {
        store.events.add(event(1));
        store.events.add(event(2));
        EventImportProcessor processor =
                (row, now) -> {
                    if (row.seq() == 1) throw new StackOverflowError("simulated");
                    return LandingOutcome.appliedEvent("P", "E");
                };
        assertThat(importer(10, 1, processor).runOnce()).isEqualTo(2);
        assertThat(store.calls)
                .containsExactly(
                        "failEvent 1 " + NOW.plus(RETRY), "completeEvent 1 REJECTED", "completeEvent 2 APPLIED");
    }

    @Test
    void errorOnEventRow_belowMaxAttempts_rollsBackThatRow_defersRetry_andTickStillCleansUp() {
        store.events.add(event(1));
        EventImportProcessor processor =
                (row, now) -> {
                    throw new StackOverflowError("simulated");
                };
        importer(10, 5, processor).tick();
        assertThat(store.calls).containsExactly("failEvent 1 " + NOW.plus(RETRY)); // 未達上限：不寫終態
        // 客戶佇列空取件、事件列回滾、新交易記失敗、事件佇列空取件、清理
        assertThat(txEvents).containsExactly("commit", "rollback", "commit", "commit", "commit");
        assertThat(store.deleteCalls).isEqualTo(1);
    }

    @Test
    void errorWhileRecordingFailure_doesNotStopCleanup() {
        FakeStore broken =
                new FakeStore() {
                    @Override
                    public int recordProfileFailure(long seq, Instant next) {
                        throw new OutOfMemoryError("simulated");
                    }
                };
        broken.profiles.add(profile(1));
        processError = new OutOfMemoryError("simulated");
        LandingProperties props =
                new LandingProperties(Duration.ofSeconds(2), 5, RETRY, Duration.ofHours(1), 5, Duration.ofDays(7), Duration.ofDays(30));
        new LandingImporter(broken, profileProcessor, Optional.empty(), props,
                new LoopProperties(Duration.ofMillis(200)), new TransactionTemplate(tm), Clock.fixed(NOW, ZoneOffset.UTC))
                .tick();
        assertThat(broken.deleteCalls).isEqualTo(1);
    }

    @Test
    void tick_drainsFullBatchesUntilEmpty() {
        for (int i = 1; i <= 5; i++) {
            store.profiles.add(profile(i));
        }
        importer(2, 5, null).tick();
        assertThat(store.profiles).isEmpty();
    }

}
