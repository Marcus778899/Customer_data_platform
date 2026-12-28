package com.cdp.export;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import com.cdp.audience.SqlFragment;
import com.cdp.journey.UserRef;
import com.cdp.profile.IdentifierType;
import com.cdp.query.PageCursor;

/** 匯出的儲存（實作在 com.cdp.persistence.JdbcExportStore）。 */
public interface ExportStore {

    /** 一列 audience_export；status 是存的值（沒有 EXPIRED）。 */
    record Record(
            String exportId,
            String segmentId,
            String segmentName,
            int segmentVersion,
            Map<String, Integer> audienceVersions,
            List<ExportColumn> columns,
            ExportStatus status,
            ExportFailure failure,
            int attempts,
            ExportViews.Counts counts,
            UserRef createdBy,
            Instant createdAt,
            Instant snapshotAt,
            Instant csvExpiresAt,
            Instant expiresAt,
            Instant purgedAt) {}

    record NewExport(
            String exportId,
            String segmentId,
            String segmentName,
            int segmentVersion,
            Map<String, Integer> audienceVersions,
            List<ExportColumn> columns,
            String createdBy,
            Instant createdAt) {}

    record Candidate(String exportId, Instant createdAt) {}

    record Expired(String exportId, Instant expiresAt) {}

    /** 快照的一列；cells 依 columns 順序，沒有值為 null；json 表示那一格是陣列或物件。 */
    record SnapshotRow(int rowNo, boolean suppressed, List<String> cells, List<Boolean> json) {}

    /** 同一人對同一受眾已有一份在製作時丟 {@link org.springframework.dao.DuplicateKeyException}。 */
    void insert(NewExport export);

    Optional<Record> find(String exportId);

    /** 依 created_at、export_id 新到舊；statuses 空 = 全部，READY／EXPIRED 以 now 區分。 */
    List<Record> list(String segmentId, Set<ExportStatus> statuses, Instant now, PageCursor after, int limit);

    // ---------- 計算 ----------

    /** 不寫入的計數。 */
    ExportViews.Counts count(SqlFragment members, List<IdentifierType> identifiers);

    /** 一句 SQL 算名單並寫快照；最多寫 rowLimit 列（counts.exported 等於實際寫入數）。 */
    ExportViews.Counts snapshot(
            String exportId,
            SqlFragment members,
            List<IdentifierType> identifiers,
            List<String> attributeKeys,
            int rowLimit);

    // ---------- 製作（要在交易內） ----------

    List<Candidate> preparing(int limit);

    /** 交易級；拿不到 = 別的執行個體正在做。 */
    boolean tryLockProduction(String exportId);

    /** 目前交易不受全域的閒置與交易逾時限制。 */
    void disableTransactionTimeouts();

    void limitStatementTime(Duration timeout);

    /** FOR UPDATE SKIP LOCKED；只回 PREPARING 的。 */
    Optional<Record> lockPreparing(String exportId);

    void addAttempt(String exportId);

    void markReady(
            String exportId,
            ExportViews.Counts counts,
            Instant snapshotAt,
            Instant csvExpiresAt,
            Instant expiresAt);

    /** 只改還在 PREPARING 且 attempts >= minAttempts 的。 */
    void markFailed(String exportId, ExportFailure failure, int minAttempts);

    // ---------- 下載 ----------

    List<SnapshotRow> page(String exportId, List<ExportColumn> columns, int afterRowNo, int limit);

    int countSuppressed(String exportId);

    void insertDownload(String eventId, String exportId, String actorId, Instant at);

    /** 依 at、寫入順序新到舊；游標的 id 是寫入序號。 */
    List<EventRow> events(String exportId, PageCursor after, int limit);

    record EventRow(long seq, ExportViews.Event event) {}

    // ---------- 清理 ----------

    /** 到期且還沒寫 purged_at 的。 */
    List<Expired> expired(Instant now);

    /** 刪最多 limit 列（SKIP LOCKED），回傳刪掉的列數。 */
    int deleteMembers(String exportId, int limit);

    /** 一列都不剩才寫 purged_at；回傳有沒有寫。 */
    boolean markPurged(String exportId, Instant at);
}
