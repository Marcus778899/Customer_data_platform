package com.cdp.audience;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.SchedulingConfigurer;
import org.springframework.scheduling.config.ScheduledTaskRegistrar;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.common.IdGenerator;
import com.cdp.delivery.LoopProperties;
import com.cdp.engine.JourneyRuntime;
import com.cdp.engine.model.TriggerSnapshot;
import com.cdp.engine.runtime.EngineProperties;
import com.cdp.journey.JourneyDefinitionStore;
import com.cdp.journey.JourneyNodeDefinition;
import com.cdp.journey.JourneyStore;
import com.cdp.landing.EventIdDeriver;

/**
 * 「進入受眾就觸發」的背景迴圈（journeys.md §4.2、§4.3；spec 07「V19」）：到期的入口各一個交易重算成員，
 * 新進者每人一個交易建立旅程進度。多實例靠列鎖不重複；失敗的入口或客戶延後再試，不影響其他。
 */
@Component
public class AudienceEntryLoop implements SchedulingConfigurer {

    private static final Logger log = LoggerFactory.getLogger(AudienceEntryLoop.class);
    private static final Duration MAX_BACKOFF = Duration.ofDays(1);

    private final AudienceWatchStore watches;
    private final AudienceStore audiences;
    private final AudienceMembership membership;
    private final JourneyDefinitionStore definitions;
    private final JourneyStore journeys;
    private final JourneyRuntime runtime;
    private final IdGenerator ids;
    private final AudienceEntryProperties properties;
    private final EngineProperties engine;
    private final LoopProperties loop;
    private final Clock clock;
    private final TransactionTemplate tx;

    public AudienceEntryLoop(
            AudienceWatchStore watches,
            AudienceStore audiences,
            AudienceMembership membership,
            JourneyDefinitionStore definitions,
            JourneyStore journeys,
            JourneyRuntime runtime,
            IdGenerator ids,
            AudienceEntryProperties properties,
            EngineProperties engine,
            LoopProperties loop,
            Clock clock,
            PlatformTransactionManager transactions) {
        this.watches = watches;
        this.audiences = audiences;
        this.membership = membership;
        this.definitions = definitions;
        this.journeys = journeys;
        this.runtime = runtime;
        this.ids = ids;
        this.properties = properties;
        this.engine = engine;
        this.loop = loop;
        this.clock = clock;
        this.tx = new TransactionTemplate(transactions);
    }

    /**
     * 喚醒間隔取重算間隔與推進輪詢間隔的較小者：哪個入口該重算由 next_scan_at 決定，放行後的人不必等下一個重算間隔。
     */
    @Override
    public void configureTasks(ScheduledTaskRegistrar registrar) {
        Duration interval = properties.interval();
        Duration poll = engine.pollInterval();
        registrar.addFixedDelayTask(this::tick, poll.compareTo(interval) < 0 ? poll : interval);
    }

    void tick() {
        long deadline = System.nanoTime() + loop.maxDrain().toNanos();
        int n;
        do {
            try {
                n = runOnce();
            } catch (RuntimeException e) {
                log.error("audience entry loop failed error={}", DbErrors.describe(e));
                return;
            }
        } while (n >= engine.batchSize() && System.nanoTime() < deadline);
    }

    /**
     * 重算到期的入口、建立待建立的旅程進度（各最多一批、各以 CDP_LOOP_MAX_DRAIN 為限但至少一筆），回傳成功處理的筆數
     * （測試可直接呼叫）。
     */
    public int runOnce() {
        int done = 0;
        long deadline = System.nanoTime() + loop.maxDrain().toNanos();
        for (AudienceWatchStore.WatchKey key : watches.dueWatches(now(), engine.batchSize())) {
            done += scan(key);
            if (System.nanoTime() >= deadline) {
                break;
            }
        }
        deadline = System.nanoTime() + loop.maxDrain().toNanos();
        for (AudienceWatchStore.MemberKey key : watches.duePending(now(), engine.batchSize())) {
            done += create(key);
            if (System.nanoTime() >= deadline) {
                break;
            }
        }
        tx.executeWithoutResult(status -> watches.cleanup(engine.batchSize()));
        return done;
    }

    // ---------- 重算 ----------

    private int scan(AudienceWatchStore.WatchKey key) {
        Instant now = now();
        try {
            return tx.execute(status -> watches.lockDueWatch(key.journeyId(), key.nodeId(), now)
                    .map(watch -> {
                        apply(watch, now);
                        return 1;
                    })
                    .orElse(0));
        } catch (RuntimeException e) {
            log.error(
                    "audience scan failed journey_id={} node_id={} error={}",
                    key.journeyId(),
                    key.nodeId(),
                    DbErrors.describe(e));
            tx.executeWithoutResult(status -> watches.markScanFailed(
                    key.journeyId(), key.nodeId(), now.plus(properties.interval()), DbErrors.describe(e)));
            return 0;
        }
    }

    private void apply(AudienceWatchStore.Watch watch, Instant now) {
        String journeyId = watch.journeyId();
        String nodeId = watch.nodeId();
        audiences.limitStatementTime(properties.timeout());
        List<String> left = new ArrayList<>();
        List<String> suppressed = new ArrayList<>();
        List<String> firing = new ArrayList<>();
        for (AudienceWatchStore.Change change : watches.diff(
                journeyId, nodeId, membership.pinnedMembers(watch.segmentId(), watch.audienceVersions(), now), now)) {
            if (!change.entered()) {
                left.add(change.profileId());
            } else if (change.fires()) {
                firing.add(change.profileId());
            } else {
                suppressed.add(change.profileId());
            }
        }
        String holdId = watches.lockOpenHold(journeyId, nodeId).orElse(null);
        watches.leave(journeyId, nodeId, left);
        watches.enterSuppressed(journeyId, nodeId, suppressed);
        int threshold = properties.threshold();
        if (holdId == null && firing.size() <= threshold) {
            watches.enterPending(journeyId, nodeId, firing, now, now.plusSeconds(watch.debounceSeconds()));
        } else {
            watches.enterHeld(journeyId, nodeId, firing);
            if (holdId == null) {
                holdId = openHold(watch, threshold, now);
                log.warn(
                        "entry_hold_opened hold_id={} journey_id={} waiting={}",
                        holdId,
                        journeyId,
                        firing.size());
            }
        }
        if (holdId != null) {
            watches.updateHoldCount(holdId, watches.countHeld(journeyId, nodeId), now);
        }
        watches.markScanned(journeyId, nodeId, now.plus(properties.interval()));
    }

    private String openHold(AudienceWatchStore.Watch watch, int threshold, Instant now) {
        String name = definitions.find(watch.journeyId(), watch.journeyVersion())
                .flatMap(d -> d.node(watch.nodeId()))
                .map(JourneyNodeDefinition::name)
                .orElse(null);
        String holdId = ids.newId();
        watches.insertHold(new AudienceWatchStore.NewHold(
                holdId,
                watch.journeyId(),
                watch.nodeId(),
                name,
                watch.segmentId(),
                watch.audienceVersions().get(watch.segmentId()),
                threshold,
                now));
        return holdId;
    }

    // ---------- 建立旅程進度 ----------

    private int create(AudienceWatchStore.MemberKey key) {
        Instant now = now();
        int[] attempts = {0};
        try {
            return tx.execute(status -> {
                AudienceWatchStore.Pending pending = watches.lockPending(key, now).orElse(null);
                if (pending == null) {
                    return 0;
                }
                attempts[0] = pending.attempts();
                AudienceWatchStore.Watch watch =
                        watches.findWatch(key.journeyId(), key.nodeId()).orElse(null);
                if (watch != null && watch.active() && !journeys.isAborted(key.journeyId())) {
                    start(watch, key, pending);
                }
                watches.clearPending(key);
                return 1;
            });
        } catch (RuntimeException e) {
            log.error(
                    "audience entry failed journey_id={} profile_id={} error={}",
                    key.journeyId(),
                    key.profileId(),
                    DbErrors.describe(e));
            Duration backoff = properties.interval().multipliedBy(1L << Math.min(attempts[0], 10));
            Instant next = now.plus(backoff.compareTo(MAX_BACKOFF) > 0 ? MAX_BACKOFF : backoff);
            tx.executeWithoutResult(status -> watches.postpone(key, next));
            return 0;
        }
    }

    /** 事件 ID 由入口、客戶、第幾次進入推得：重跑撞 uq_enrollment_trigger，不會建兩筆。 */
    private void start(
            AudienceWatchStore.Watch watch, AudienceWatchStore.MemberKey key, AudienceWatchStore.Pending pending) {
        String eventId = EventIdDeriver.derive(
                key.journeyId() + '\u0000' + key.nodeId() + '\u0000' + key.profileId(),
                Integer.toString(pending.entryNo()));
        runtime.start(
                watch.journeyId(),
                watch.journeyVersion(),
                watch.nodeId(),
                key.profileId(),
                new TriggerSnapshot(eventId, "audience_entered", pending.pendingAt(), "AUDIENCE", Map.of(), Map.of()),
                null);
    }

    /** PostgreSQL 只存到微秒。 */
    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
