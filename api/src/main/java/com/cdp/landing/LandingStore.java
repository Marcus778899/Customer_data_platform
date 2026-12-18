package com.cdp.landing;

import java.time.Instant;
import java.util.Optional;

/**
 * 收件區兩張表的存取（實作 {@code JdbcLandingStore}）。{@code lockNext*} 必須在呼叫端的交易內執行
 * （{@code FOR UPDATE SKIP LOCKED}），鎖一直持有到交易結束；多實例同時跑不會取到同一列。
 */
public interface LandingStore {

    /** 客戶列（{@code identifiers}、{@code attributes} 是 jsonb 的文字，由吸收器解析與驗證）。 */
    record ProfileUpsertRow(
            long seq,
            String batchId,
            String sourceId,
            Instant submittedAt,
            String identifiers,
            String attributes,
            int attempts) {}

    /** 事件列。 */
    record EventImportRow(
            long seq,
            String batchId,
            String sourceId,
            Instant submittedAt,
            String externalKey,
            String name,
            Instant occurredAt,
            String identifiers,
            String properties,
            boolean backfill,
            int attempts) {}

    /** 依 seq 取下一個到期的 PENDING 客戶列（{@code next_attempt_at} 為空或已到）。 */
    Optional<ProfileUpsertRow> lockNextProfileRow(Instant now);

    /** 依「非回填優先、seq」取下一個到期的 PENDING 事件列。 */
    Optional<EventImportRow> lockNextEventRow(Instant now);

    /** 寫回終態（status、reason、errors、profile_id、processed_at）；不改 attempts。 */
    void completeProfile(long seq, LandingOutcome outcome, Instant now);

    /** 同上，另寫 event_id。 */
    void completeEvent(long seq, LandingOutcome outcome, Instant now);

    /** 事件列繼續等客戶：attempts + 1、failures 歸零（連續失敗重新計），{@code next} 之前不再取。 */
    void deferEvent(long seq, Instant next);

    /** 客戶列處理發生非預期錯誤：attempts + 1、{@code next} 之前不再取，回傳新的 attempts（客戶列沒有等待）。 */
    int recordProfileFailure(long seq, Instant next);

    /** 事件列處理發生非預期錯誤：attempts + 1、failures + 1、{@code next} 之前不再取，回傳新的 failures。 */
    int recordEventFailure(long seq, Instant next);

    /**
     * 刪除過期的終態列：APPLIED、DUPLICATE 的 processed_at 早於 {@code doneBefore}，REJECTED、CONFLICT 早於
     * {@code failedBefore}；PENDING 不刪。兩張表各最多刪 {@code limit} 列，回傳刪除總數。
     */
    int deleteExpired(Instant doneBefore, Instant failedBefore, int limit);
}
