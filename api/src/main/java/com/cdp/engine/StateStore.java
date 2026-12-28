package com.cdp.engine;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

import com.cdp.engine.model.EnrollmentState;
import com.cdp.engine.model.EnrollmentTrace;
import com.cdp.engine.node.Effect;

/** 狀態儲存（04 §7）。save 為單一交易：狀態 + 軌跡 + outbox + next_wake_at（INIT-01 R1）。 */
public interface StateStore {

    EnrollmentState create(EnrollmentState state) throws DuplicateEnrollmentException;

    Optional<EnrollmentState> findById(String enrollmentId);

    /** 跨租戶取到期 WAITING 列（FOR UPDATE SKIP LOCKED）；now 一律來自注入的 Clock。 */
    List<EnrollmentState> lockDue(Instant now, int limit);

    /** 某一次等待：同一個 Enrollment 換了等待就是另一個 wakeAt。 */
    record WaitKey(String enrollmentId, Instant wakeAt) {}

    /** 同 {@link #lockDue}，但略過仍停在 excluded 那次等待的列。 */
    List<EnrollmentState> lockDueExcluding(Instant now, int limit, Collection<WaitKey> excluded);

    /** 鎖住仍停在這次等待且已到期的列；已離開、或被別人鎖住回傳空。 */
    Optional<EnrollmentState> lockDueWait(WaitKey wait, Instant now);

    /** 是否仍停在這次等待（不鎖列）。 */
    boolean isWaiting(WaitKey wait);

    List<EnrollmentState> findWaitingForEvent(String profileId, String eventName);

    /** 尚未離開的軌跡列；等待節點被喚醒時沿用它的 seq。 */
    Optional<EnrollmentTrace> findOpenTrace(String enrollmentId);

    /** effects 的 idempotencyKey 須已由引擎蓋章；不寫 delivery_history 欄位（由 consumer 追加）。 */
    void save(EnrollmentState state, EnrollmentTrace trace, List<Effect> effects);

    /** 鎖一筆（FOR UPDATE），事件派發在處理前先鎖，避免與計時器喚醒互搶。 */
    Optional<EnrollmentState> lockById(String enrollmentId);

    /** 該客戶尚未結束（非終態）的 Enrollment，依 enrolled_at。 */
    List<EnrollmentState> findOpenByProfile(String profileId);
}
