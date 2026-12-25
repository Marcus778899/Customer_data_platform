package com.cdp.landing;

import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.delivery.LoopProperties;
import com.cdp.landing.LandingStore.EventImportRow;
import com.cdp.landing.LandingStore.ProfileUpsertRow;

/**
 * 收件區取件迴圈（設計做法 #3、#8、#9；landing.md §4）：每個 tick 先客戶列、後事件列，各依 seq；滿批續做到
 * CDP_LOOP_MAX_DRAIN；結尾清理過期列。每列一個交易（{@code FOR UPDATE SKIP LOCKED}，多實例安全），失敗不連坐：
 * 非預期例外或 {@code Error}（記憶體不足、堆疊溢位等，#362）時該列交易回滾，另一交易記一次失敗並延後重試，
 * 連續失敗次數（客戶列 attempts、事件列 failures；等客戶不算）達上限寫 REJECTED（PROCESSING_FAILED）。
 *
 * <p>事件列的吸收由 {@link EventImportProcessor} 的實作承擔（landing-event-import）；沒有實作時不取事件列。
 */
@Component
public class LandingImporter {

    private static final Logger log = LoggerFactory.getLogger(LandingImporter.class);
    static final int CLEANUP_LIMIT = 1000;

    private final LandingStore store;
    private final ProfileUpsertProcessor profiles;
    private final Optional<EventImportProcessor> events;
    private final LandingProperties properties;
    private final LoopProperties loop;
    private final TransactionTemplate tx;
    private final Clock clock;

    public LandingImporter(
            LandingStore store,
            ProfileUpsertProcessor profiles,
            Optional<EventImportProcessor> events,
            LandingProperties properties,
            LoopProperties loop,
            TransactionTemplate tx,
            Clock clock) {
        this.store = store;
        this.profiles = profiles;
        this.events = events;
        this.properties = properties;
        this.loop = loop;
        this.tx = tx;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${cdp.landing.poll-interval}")
    public void tick() {
        long deadline = System.nanoTime() + loop.maxDrain().toNanos();
        try {
            int n;
            do {
                n = runOnce();
            } while (n >= properties.batchSize() && System.nanoTime() < deadline);
        } catch (Throwable e) { // 含 Error：取件失敗也要照常清理
            log.error("landing import failed", e);
        }
        cleanup(deadline);
    }

    /** 一輪：先客戶列（最多 batchSize 列）、後事件列，回傳處理的列數（測試可直接呼叫）。 */
    public int runOnce() {
        int processed = 0;
        while (processed < properties.batchSize() && importProfileRow()) {
            processed++;
        }
        if (events.isPresent()) {
            int eventRows = 0;
            while (eventRows < properties.batchSize() && importEventRow(events.get())) {
                eventRows++;
            }
            processed += eventRows;
        }
        return processed;
    }

    private void cleanup(long deadline) {
        try {
            int deleted;
            do {
                Instant now = clock.instant();
                Integer n =
                        tx.execute(
                                status ->
                                        store.deleteExpired(
                                                now.minus(properties.retention()),
                                                now.minus(properties.failedRetention()),
                                                CLEANUP_LIMIT));
                deleted = n == null ? 0 : n;
            } while (deleted >= CLEANUP_LIMIT && System.nanoTime() < deadline);
        } catch (RuntimeException e) {
            log.error("landing cleanup failed", e);
        }
    }

    /** 一個交易處理一列客戶列；回傳 false = 沒有可處理的列。 */
    private boolean importProfileRow() {
        AtomicReference<ProfileUpsertRow> current = new AtomicReference<>();
        try {
            Boolean found =
                    tx.execute(
                            status -> {
                                Instant now = clock.instant();
                                Optional<ProfileUpsertRow> next = store.lockNextProfileRow(now);
                                if (next.isEmpty()) {
                                    return Boolean.FALSE;
                                }
                                ProfileUpsertRow row = next.get();
                                current.set(row);
                                store.completeProfile(row.seq(), profiles.process(row, now), now);
                                return Boolean.TRUE;
                            });
            return Boolean.TRUE.equals(found);
        } catch (Throwable e) { // 含 Error：放過的話這一列永遠不會記失敗，佇列卡住（#362）
            ProfileUpsertRow row = current.get();
            if (row == null) {
                throw e; // 連取件都失敗（資料庫斷線等）：交給 tick 記錄
            }
            recordFailure(
                    "profile_upsert",
                    "attempts",
                    row.seq(),
                    row.sourceId(),
                    row.batchId(),
                    store::recordProfileFailure,
                    store::completeProfile,
                    e);
            return true;
        }
    }

    private boolean importEventRow(EventImportProcessor processor) {
        AtomicReference<EventImportRow> current = new AtomicReference<>();
        try {
            Boolean found =
                    tx.execute(
                            status -> {
                                Instant now = clock.instant();
                                Optional<EventImportRow> next = store.lockNextEventRow(now);
                                if (next.isEmpty()) {
                                    return Boolean.FALSE;
                                }
                                EventImportRow row = next.get();
                                current.set(row);
                                LandingOutcome outcome = processor.process(row, now);
                                if (processor.isWaiting(outcome)) {
                                    store.deferEvent(row.seq(), now.plus(properties.retryInterval()));
                                } else {
                                    store.completeEvent(row.seq(), outcome, now);
                                }
                                return Boolean.TRUE;
                            });
            return Boolean.TRUE.equals(found);
        } catch (Throwable e) { // 同客戶列
            EventImportRow row = current.get();
            if (row == null) {
                throw e;
            }
            recordFailure(
                    "event_import",
                    "failures",
                    row.seq(),
                    row.sourceId(),
                    row.batchId(),
                    store::recordEventFailure,
                    store::completeEvent,
                    e);
            return true;
        }
    }

    /** 該列的交易已回滾：在新的交易記失敗、延後重試；達上限寫 PROCESSING_FAILED。log 只帶 seq、來源、批次，不帶識別碼。 */
    private void recordFailure(
            String table,
            String countName,
            long seq,
            String sourceId,
            String batchId,
            FailureRecorder recorder,
            Completer completer,
            Throwable cause) {
        tx.executeWithoutResult(
                status -> {
                    Instant now = clock.instant();
                    int attempts = recorder.record(seq, now.plus(properties.retryInterval()));
                    if (attempts >= properties.maxAttempts()) {
                        completer.complete(seq, LandingOutcome.processingFailed(), now);
                        log.error(
                                "landing_processing_failed table={} seq={} source_id={} batch_id={} {}={}",
                                table,
                                seq,
                                sourceId,
                                batchId,
                                countName,
                                attempts,
                                cause);
                    } else {
                        log.warn(
                                "landing_row_failed table={} seq={} source_id={} batch_id={} {}={} error={}",
                                table,
                                seq,
                                sourceId,
                                batchId,
                                countName,
                                attempts,
                                cause.getClass().getSimpleName());
                    }
                });
    }

    @FunctionalInterface
    private interface FailureRecorder {
        int record(long seq, Instant next);
    }

    @FunctionalInterface
    private interface Completer {
        void complete(long seq, LandingOutcome outcome, Instant now);
    }
}
