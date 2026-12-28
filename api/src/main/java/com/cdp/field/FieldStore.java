package com.cdp.field;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/** 資料字典的儲存（實作在 com.cdp.persistence.JdbcFieldStore）。 */
public interface FieldStore {

    /** scope、eventName 為 null = 不篩；依 coalesce(display_name, key)、key 排序。 */
    List<FieldDefinition> fields(FieldScope scope, String eventName, Set<DefinitionStatus> statuses);

    Optional<FieldDefinition> findById(String fieldId);

    /** 同 {@link #findById} 但鎖住該列到交易結束。 */
    Optional<FieldDefinition> lockById(String fieldId);

    Optional<FieldDefinition> findByKey(FieldScope scope, String eventName, String key);

    void insert(FieldDefinition field, Instant createdAt);

    /** 只改管理員可改的欄位與 updated_by／updated_at、needs_review。 */
    void update(FieldDefinition field, String updatedBy);

    List<EventDefinition> events(Set<DefinitionStatus> statuses);

    Optional<EventDefinition> findEvent(String eventName);

    Optional<EventDefinition> lockEvent(String eventName);

    void insert(EventDefinition event, Instant createdAt);

    void update(EventDefinition event, String updatedBy);

    /** 事件名 → ACTIVE 屬性數（沒有的不在 map 內）。 */
    Map<String, Integer> activePropertyCounts();

    /** 事件名 → since 之後（依 occurred_at）的筆數。 */
    Map<String, Integer> eventCounts(Collection<String> eventNames, Instant since);

    /** ACTIVE、未刪除旅程最新版本的設定與節點。 */
    List<JourneyDoc> activeJourneys();

    /** 引用此欄位的受眾（最新版本）名稱。 */
    List<String> audienceNamesUsingField(String fieldId);

    /** 引用此事件的受眾（最新版本）名稱。 */
    List<String> audienceNamesUsingEvent(String eventName);

    /** field_id → 引用它的受眾名稱；列表用，一次查完。 */
    Map<String, List<String>> audienceNamesByField();

    /** event_name → 引用它的受眾名稱。 */
    Map<String, List<String>> audienceNamesByEvent();

    /**
     * 旅程固定的受眾版本（含間接引用）裡直接用到此欄位的（fields.md §4）：上線旅程的最新版本、送審中的草稿、
     * 還有進度沒結束的舊版本。每個旅程一筆（依 {@link PinKind} 的順序、再依受眾名稱取第一個），依旅程名稱排序。
     * 必須一次查完：核准把固定版本從審核紀錄搬到旅程版本時，分開查會兩邊都漏。
     */
    List<JourneyPin> journeyPinsUsingField(String fieldId, int limit);

    /** 有 ACTIVE 的退訂規則指向此欄位（suppression.md §5）。呼叫端須已鎖住欄位列。 */
    boolean hasActiveOptOutRule(String fieldId);

    /** 受眾寫入的全域鎖（到交易結束）：改欄位型別與受眾存檔不能同時通過。 */
    void lockAudienceWrites();

    /** 最近 sample 筆資料裡該鍵的原始 JSON 值；eventName 為 null = 客戶屬性。 */
    List<String> recentValues(String eventName, String key, int sample);

    /**
     * 自動登記（fields.md §2）：已有的更新 last_seen_at（PENDING 型別衝突改 STRING），沒有的新增為 PENDING，PENDING
     * 合計不超過 pendingCap。多實例以 advisory lock 序列化。
     *
     * @return 因上限沒登記的筆數
     */
    int register(List<NewObservation> observations, Instant now, int pendingCap);

    /** 待登記的鍵；fieldId 只在需要新增欄位時使用（事件本身為 null）。 */
    record NewObservation(Observation observation, String fieldId) {}

    record JourneyDoc(Map<String, Object> settings, List<Map<String, Object>> nodes) {}

    record JourneyPin(String journeyName, PinKind kind, String audienceName, int version) {}

    /** 固定版本的來源；宣告順序即同一旅程取用的優先順序。 */
    enum PinKind {
        LATEST,
        IN_REVIEW,
        OLD_VERSION
    }
}
