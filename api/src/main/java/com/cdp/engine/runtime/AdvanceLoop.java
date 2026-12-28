package com.cdp.engine.runtime;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.audience.DbErrors;
import com.cdp.delivery.LoopProperties;
import com.cdp.engine.StateStore;
import com.cdp.engine.model.EnrollmentState;
import com.cdp.engine.model.WakeCondition;
import com.cdp.engine.model.WakeSignal;
import com.cdp.ingest.DispatchProperties;

/**
 * 計時器喚醒（R1）：每 cdp.engine.poll-interval 以 Clock 的現在時間逐筆推進到期的 Enrollment。
 * 每一筆一個交易（lockDue → advance(TimerFired)，DESIGN-03「relay 與迴圈」）：失敗只回滾那一筆。
 *
 * <p>失敗的進度記在記憶體（多實例各記各的、重啟歸零），依 ENGINE_DISPATCH_BACKOFF_* 退避，不改 next_wake_at（等事件的
 * 逾時時刻從那欄讀回）。每輪先推進沒失敗過的，最後才重試到期的失敗者，遇到第一個失敗就停：一直失敗的進度再多，也擋不住
 * 其他人。不設放棄次數。tick 滿批續做到 CDP_LOOP_MAX_DRAIN，批次中超過時間也收手（至少各做一筆）。
 */
@Component
public class AdvanceLoop {

    private static final Logger log = LoggerFactory.getLogger(AdvanceLoop.class);

    private final StateStore stateStore;
    private final EnrollmentAdvancer advancer;
    private final EngineProperties properties;
    private final DispatchProperties retry;
    private final LoopProperties loop;
    private final TransactionTemplate tx;
    private final Clock clock;

    /** enrollment_id → 目前那次等待的失敗紀錄。 */
    private final Map<String, Failure> failures = new ConcurrentHashMap<>();

    private record Failure(StateStore.WaitKey key, int count, Instant nextAttemptAt) {}

    public AdvanceLoop(
            StateStore stateStore,
            EnrollmentAdvancer advancer,
            EngineProperties properties,
            DispatchProperties retry,
            LoopProperties loop,
            TransactionTemplate tx,
            Clock clock) {
        this.stateStore = stateStore;
        this.advancer = advancer;
        this.properties = properties;
        this.retry = retry;
        this.loop = loop;
        this.tx = tx;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${cdp.engine.poll-interval}")
    public void tick() {
        long deadline = System.nanoTime() + loop.maxDrain().toNanos();
        Set<String> failed = new HashSet<>();
        try {
            int n;
            do {
                n = runFresh(clock.instant(), deadline, failed);
            } while (n >= properties.batchSize() && System.nanoTime() < deadline);
            runRetries(clock.instant(), deadline, failed);
        } catch (RuntimeException e) {
            log.error("advance loop failed error={}", DbErrors.describe(e));
        }
    }

    /** 推進一批沒失敗過的到期 Enrollment，再重試到期的失敗者；回傳處理筆數（測試可直接呼叫）。 */
    public int runOnce() {
        long deadline = System.nanoTime() + loop.maxDrain().toNanos();
        Set<String> failed = new HashSet<>();
        Instant now = clock.instant();
        int fresh = runFresh(now, deadline, failed);
        return fresh + runRetries(now, deadline, failed);
    }

    private int runFresh(Instant now, long deadline, Set<String> failed) {
        int processed = 0;
        while (processed < properties.batchSize()) {
            Boolean ok = attempt(now, failed, () -> nextFresh(now));
            if (ok == null) {
                break; // 沒有可處理的到期列
            }
            processed++;
            if (System.nanoTime() >= deadline) {
                break;
            }
        }
        return processed;
    }

    /** 本輪剛失敗的不再試。 */
    private int runRetries(Instant now, long deadline, Set<String> failed) {
        List<Failure> due = failures.values().stream()
                .filter(f -> !f.nextAttemptAt().isAfter(now) && !failed.contains(f.key().enrollmentId()))
                .sorted(Comparator.comparing(Failure::nextAttemptAt).thenComparingInt(Failure::count))
                .toList();
        int processed = 0;
        for (Failure failure : due) {
            Boolean ok = attempt(now, failed, () -> relock(failure, now));
            if (ok == null) {
                continue;
            }
            processed++;
            if (!ok || processed >= properties.batchSize() || System.nanoTime() >= deadline) {
                break;
            }
        }
        return processed;
    }

    private EnrollmentState nextFresh(Instant now) {
        List<StateStore.WaitKey> excluded = failures.values().stream().map(Failure::key).toList();
        List<EnrollmentState> due = excluded.isEmpty()
                ? stateStore.lockDue(now, 1)
                : stateStore.lockDueExcluding(now, 1, excluded);
        return due.isEmpty() ? null : due.get(0);
    }

    /** 鎖不到且已離開原本的等待（事件喚醒、旅程停止）就忘掉它；只是被別人鎖住則留著。 */
    private EnrollmentState relock(Failure failure, Instant now) {
        EnrollmentState state = stateStore.lockDueWait(failure.key(), now).orElse(null);
        if (state == null && !stateStore.isWaiting(failure.key())) {
            failures.remove(failure.key().enrollmentId(), failure);
        }
        return state;
    }

    /** 一個交易：鎖一筆並推進。回傳 null = 沒有可處理的列；true／false = 成功／失敗。 */
    private Boolean attempt(Instant now, Set<String> failed, Supplier<EnrollmentState> lock) {
        AtomicReference<EnrollmentState> picked = new AtomicReference<>();
        try {
            tx.executeWithoutResult(status -> {
                EnrollmentState state = lock.get();
                if (state == null) {
                    return;
                }
                picked.set(state);
                // 等事件逾時送 Timeout，其餘為計時器到期
                WakeSignal signal =
                        state.wakeCondition() instanceof WakeCondition.Event
                                ? new WakeSignal.Timeout(now)
                                : new WakeSignal.TimerFired(now);
                advancer.advance(state, signal);
            });
        } catch (RuntimeException e) {
            EnrollmentState state = picked.get();
            if (state == null) {
                throw e;
            }
            failed.add(state.enrollmentId());
            recordFailure(state, now, e);
            return Boolean.FALSE;
        }
        EnrollmentState state = picked.get();
        if (state == null) {
            return null;
        }
        failures.remove(state.enrollmentId());
        return Boolean.TRUE;
    }

    private void recordFailure(EnrollmentState state, Instant now, RuntimeException e) {
        String id = state.enrollmentId();
        log.error("advance failed enrollment_id={} error={}", id, DbErrors.describe(e));
        StateStore.WaitKey wait = new StateStore.WaitKey(id, wakeAt(state.wakeCondition()));
        if (wait.wakeAt() == null) {
            return; // 到期列一定有喚醒時刻
        }
        Failure previous = failures.get(id);
        int count = previous != null && previous.key().equals(wait) ? previous.count() + 1 : 1;
        failures.put(id, new Failure(wait, count, now.plus(backoff(count))));
        if (count == retry.maxAttempts()) {
            log.error("advance keeps failing enrollment_id={} attempts={}", id, count);
        }
    }

    private static Instant wakeAt(WakeCondition wake) {
        if (wake instanceof WakeCondition.Timer t) {
            return t.wakeAt();
        }
        return wake instanceof WakeCondition.Event e ? e.timeoutAt() : null;
    }

    /** min(初始 × 2^(count−1), 上限)；先與上限比較再相乘，避免 Duration 溢位。 */
    private Duration backoff(int count) {
        Duration max = retry.backoffMax();
        Duration delay = retry.backoffInitial();
        for (int i = 1; i < count && !delay.isZero(); i++) {
            if (delay.compareTo(max.dividedBy(2)) > 0) {
                return max;
            }
            delay = delay.multipliedBy(2);
        }
        return delay.compareTo(max) > 0 ? max : delay;
    }
}
