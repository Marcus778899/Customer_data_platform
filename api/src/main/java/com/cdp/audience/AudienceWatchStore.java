package com.cdp.audience;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.cdp.query.PageCursor;

/**
 * V19 三張表（實作在 com.cdp.persistence.JdbcAudienceWatchStore）。寫入與 lock 開頭的方法依賴呼叫端的交易。
 * 鎖的順序固定：watch 列 → 暫停列 → 成員列（重算、放行、略過、停止、核准相同）。
 */
public interface AudienceWatchStore {

    /** 一個受眾入口。audienceVersions 只含這個入口的受眾與它引用的受眾。 */
    record Watch(
            String journeyId,
            String nodeId,
            int journeyVersion,
            String segmentId,
            Map<String, Integer> audienceVersions,
            long debounceSeconds,
            boolean active) {}

    record WatchKey(String journeyId, String nodeId) {}

    record MemberKey(String journeyId, String nodeId, String profileId) {}

    /** 一筆待建立的旅程進度。 */
    record Pending(int entryNo, Instant pendingAt, int attempts) {}

    /** 重算結果與紀錄的差異：entered = 這次進入（否則是離開）；fires = 不在抖動抑制內。 */
    record Change(String profileId, boolean entered, boolean fires) {}

    record NewHold(
            String holdId,
            String journeyId,
            String nodeId,
            String nodeName,
            String segmentId,
            int segmentVersion,
            int threshold,
            Instant heldAt) {}

    // ---------- 入口 ----------

    List<Watch> lockWatches(String journeyId);

    Optional<Watch> findWatch(String journeyId, String nodeId);

    Optional<Watch> lockWatch(String journeyId, String nodeId);

    /** 到期且沒被別人鎖住才回傳。 */
    Optional<Watch> lockDueWatch(String journeyId, String nodeId, Instant now);

    List<WatchKey> dueWatches(Instant now, int limit);

    /** 建立或重新起算：成員紀錄歸零（保留 entry_no 與還沒建立的 pending_at），之後由 recordBaseline 記目前成員。 */
    void restartWatch(Watch watch, Instant nextScanAt);

    void continueWatch(String journeyId, String nodeId, int journeyVersion, long debounceSeconds);

    /** 停止重算：清掉等待名單與還沒建立的。 */
    void deactivate(String journeyId, String nodeId);

    void markScanned(String journeyId, String nodeId, Instant nextScanAt);

    void markScanFailed(String journeyId, String nodeId, Instant nextScanAt, String error);

    // ---------- 成員 ----------

    /** 目前成員記為「已在內」；還沒建立的 pending_at 不動。 */
    void recordBaseline(String journeyId, String nodeId, SqlFragment members, Instant suppressUntil);

    List<Change> diff(String journeyId, String nodeId, SqlFragment members, Instant now);

    void leave(String journeyId, String nodeId, Collection<String> profileIds);

    /** 進入但被抖動抑制：只記在內。 */
    void enterSuppressed(String journeyId, String nodeId, Collection<String> profileIds);

    void enterPending(String journeyId, String nodeId, Collection<String> profileIds, Instant now, Instant suppressUntil);

    void enterHeld(String journeyId, String nodeId, Collection<String> profileIds);

    int countHeld(String journeyId, String nodeId);

    void releaseHeld(String journeyId, String nodeId, Instant now, Instant suppressUntil);

    void skipHeld(String journeyId, String nodeId, Instant suppressUntil);

    List<MemberKey> duePending(Instant now, int limit);

    Optional<Pending> lockPending(MemberKey key, Instant now);

    void clearPending(MemberKey key);

    void postpone(MemberKey key, Instant nextAttemptAt);

    /** 分批刪掉停用入口不再需要的成員列。 */
    int cleanup(int limit);

    // ---------- 暫停 ----------

    void insertHold(NewHold hold);

    Optional<String> lockOpenHold(String journeyId, String nodeId);

    void updateHoldCount(String holdId, int waitingCount, Instant now);

    void closeHold(String holdId, EntryHoldStatus status, int waitingCount, String userId, Instant now, String note);

    /** 狀態為 OPEN 的暫停（journey 的 cancelled_holds 用）：node_id → 等待人數。 */
    Map<String, Integer> openHoldCounts(String journeyId);

    /** 已刪除旅程的不回傳。 */
    Optional<EntryHold> findHold(String holdId);

    List<EntryHold> listHolds(Collection<EntryHoldStatus> statuses, String journeyId, PageCursor after, int limit);

    long countOpenHolds();
}
