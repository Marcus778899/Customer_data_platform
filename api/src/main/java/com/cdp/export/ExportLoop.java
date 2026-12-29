package com.cdp.export;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.SchedulingConfigurer;
import org.springframework.scheduling.config.ScheduledTaskRegistrar;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.audience.AudienceQueries;
import com.cdp.audience.DbErrors;
import com.cdp.audience.SqlFragment;
import com.cdp.engine.runtime.EngineProperties;
import com.cdp.profile.IdentifierType;

/**
 * 名單的背景迴圈（spec 07「V21」製作、清理）：先刪到期的快照，再製作 PREPARING 的名單，一次一份。
 */
@Component
public class ExportLoop implements SchedulingConfigurer {

    static final int MAX_ROWS = 1_000_000;
    static final int MAX_ATTEMPTS = 3;
    static final int DELETE_BATCH = 5_000;
    /** 更新統計只抽樣、通常不到一秒；時間多半花在等別人放開表鎖。 */
    static final Duration STATISTICS_TIMEOUT = Duration.ofSeconds(10);
    private static final int CANDIDATES = 100;
    private static final Duration OVERDUE = Duration.ofDays(1);

    private static final Logger log = LoggerFactory.getLogger(ExportLoop.class);

    private final ExportStore store;
    private final AudienceQueries queries;
    private final ExportProperties properties;
    private final EngineProperties engine;
    private final Clock clock;
    private final TransactionTemplate lockTx;
    private final TransactionTemplate tx;
    /** 同一件事每個程序只記一次。 */
    private final Set<String> overdue = ConcurrentHashMap.newKeySet();
    private final Set<String> stuck = ConcurrentHashMap.newKeySet();
    private final Set<String> cleanupFailed = ConcurrentHashMap.newKeySet();

    public ExportLoop(
            ExportStore store,
            AudienceQueries queries,
            ExportProperties properties,
            EngineProperties engine,
            Clock clock,
            PlatformTransactionManager transactions) {
        this.store = store;
        this.queries = queries;
        this.properties = properties;
        this.engine = engine;
        this.clock = clock;
        this.lockTx = new TransactionTemplate(transactions);
        this.tx = new TransactionTemplate(transactions);
        this.tx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    @Override
    public void configureTasks(ScheduledTaskRegistrar registrar) {
        registrar.addFixedDelayTask(this::runOnce, engine.pollInterval());
    }

    /** 一輪：清理，再把每份 PREPARING 最多嘗試一次。失敗只記 log，下一輪再試。 */
    public void runOnce() {
        try {
            purge();
        } catch (RuntimeException e) {
            log.error("export cleanup failed error={}", DbErrors.describe(e));
        }
        try {
            for (ExportStore.Candidate candidate : store.preparing(CANDIDATES)) {
                produce(candidate);
            }
        } catch (RuntimeException e) {
            log.error("export loop failed error={}", DbErrors.describe(e));
        }
    }

    // ---------- 製作 ----------

    private void produce(ExportStore.Candidate candidate) {
        String id = candidate.exportId();
        try {
            // 外層交易只持有 advisory lock：別的執行個體拿不到就跳過，服務停掉鎖自動放開
            lockTx.executeWithoutResult(status -> {
                store.disableTransactionTimeouts();
                if (!store.tryLockProduction(id)) {
                    warnIfStuck(candidate);
                    return;
                }
                if (claim(id)) {
                    build(id);
                }
            });
        } catch (RuntimeException e) {
            log.error("export production failed export_id={} error={}", id, DbErrors.describe(e));
        }
    }

    /** 先把次數記下來再做：做到一半把服務弄垮的那份不會無限重跑。 */
    private boolean claim(String id) {
        return tx.execute(status -> store.lockPreparing(id)
                .map(record -> {
                    if (record.attempts() >= MAX_ATTEMPTS) {
                        store.markFailed(id, ExportFailure.PROCESSING_FAILED, MAX_ATTEMPTS);
                        return false;
                    }
                    store.addAttempt(id);
                    return true;
                })
                .orElse(false));
    }

    private void build(String id) {
        boolean ready;
        try {
            ready = tx.execute(status -> store.lockPreparing(id).map(record -> {
                store.disableTransactionTimeouts();
                store.limitStatementTime(properties.productionTimeout());
                Instant now = now();
                SqlFragment members = queries.pinnedMemberSql(record.segmentId(), record.audienceVersions(), now);
                ExportViews.Counts counts = store.snapshot(
                        id, members, identifiers(record.columns()), attributeKeys(record.columns()), MAX_ROWS + 1);
                if (counts.exported() > MAX_ROWS) {
                    throw new TooManyRows();
                }
                store.markReady(
                        id, counts, now, now.plus(properties.csvKeep()), now.plus(properties.keep()));
                return true;
            }).orElse(false));
        } catch (RuntimeException e) {
            failed(id, e);
            return;
        }
        if (ready) {
            updateStatistics(id);
        }
    }

    /**
     * 出件區的 view 靠快照表的統計挑做法，等自動更新可能一直等不到（spec 07「V21」製作）。
     * 在 READY 提交之後另開交易：失敗只記 log，名單照樣可用。
     */
    private void updateStatistics(String id) {
        try {
            tx.executeWithoutResult(status -> {
                store.limitStatementTime(STATISTICS_TIMEOUT);
                store.analyzeMembers();
            });
        } catch (RuntimeException e) {
            log.warn("export statistics update failed export_id={} error={}", id, DbErrors.describe(e));
        }
    }

    /** export.md §3「製作時發生」；逾時要先判斷，DbErrors 把它算暫時性。 */
    private void failed(String id, RuntimeException e) {
        log.warn("export production failed export_id={} error={}", id, DbErrors.describe(e));
        ExportFailure failure;
        int minAttempts = 0;
        if (AudienceQueries.canceled(e)) {
            failure = ExportFailure.QUERY_TIMEOUT;
        } else if (e instanceof TooManyRows) {
            failure = ExportFailure.TOO_MANY_ROWS;
        } else {
            failure = ExportFailure.PROCESSING_FAILED;
            if (DbErrors.isTransient(e)) {
                minAttempts = MAX_ATTEMPTS;
            }
        }
        int min = minAttempts;
        tx.executeWithoutResult(status -> store.markFailed(id, failure, min));
    }

    private void warnIfStuck(ExportStore.Candidate candidate) {
        Duration limit = properties.productionTimeout().multipliedBy(2).plusMinutes(1);
        if (now().isAfter(candidate.createdAt().plus(limit)) && stuck.add(candidate.exportId())) {
            log.warn("export lock still held elsewhere export_id={}", candidate.exportId());
        }
    }

    private static List<IdentifierType> identifiers(List<ExportColumn> columns) {
        return columns.stream()
                .filter(c -> c.kind().equals(ExportColumn.IDENTIFIER))
                .map(c -> IdentifierType.valueOf(c.key()))
                .toList();
    }

    private static List<String> attributeKeys(List<ExportColumn> columns) {
        return columns.stream()
                .filter(c -> c.kind().equals(ExportColumn.ATTRIBUTE))
                .map(ExportColumn::key)
                .toList();
    }

    private static final class TooManyRows extends RuntimeException {
        private static final long serialVersionUID = 1L;
    }

    // ---------- 清理 ----------

    private void purge() {
        for (ExportStore.Expired expired : store.expired(now())) {
            String id = expired.exportId();
            boolean done = false;
            try {
                int deleted;
                do {
                    deleted = tx.execute(status -> store.deleteMembers(id, DELETE_BATCH));
                } while (deleted > 0);
                // 這次刪到 0 列不代表沒有了：剩下的可能被別的執行個體鎖住
                done = tx.execute(status -> store.markPurged(id, now()));
            } catch (RuntimeException e) {
                // 每輪都會重試：同一份只記一次，一直失敗由下面的 overdue 提醒
                if (cleanupFailed.add(id)) {
                    log.warn("export cleanup failed export_id={} error={}", id, DbErrors.describe(e));
                }
            }
            if (!done && now().isAfter(expired.expiresAt().plus(OVERDUE)) && overdue.add(id)) {
                log.error("export cleanup overdue export_id={}", id);
            }
        }
    }

    /** PostgreSQL 只存到微秒。 */
    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
