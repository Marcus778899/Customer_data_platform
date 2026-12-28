package com.cdp.suppression;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

import com.cdp.journey.UserRef;
import com.cdp.profile.IdentifierType;
import com.cdp.query.PageCursor;

/** 封鎖名單的儲存（實作在 com.cdp.persistence.JdbcSuppressionStore）。 */
public interface SuppressionStore {

    /** 對象類型＋值；類型是 PROFILE 或 {@link IdentifierType} 的名稱。 */
    record TargetKey(String type, String value) {}

    /**
     * 一個「人」或一次查詢的範圍：profileIds 的客戶本人與其目前擁有的全部識別碼，加上 identifiers 列出的識別碼。
     */
    record Targets(List<String> profileIds, List<TargetKey> identifiers) {}

    /** 一列封鎖（未遮罩，只在後端內部流動）。 */
    record Row(
            String suppressionId,
            String targetType,
            String targetValue,
            String profileId,
            String profileName,
            IdentifierType identifierType,
            String identifierValue,
            SuppressionSource source,
            String importId,
            String ruleId,
            String sourceName,
            String note,
            UserRef createdBy,
            Instant createdAt,
            UserRef liftedBy,
            Instant liftedAt,
            String liftReason) {}

    /** null = 不篩。 */
    record Filter(
            SuppressionStatus status,
            SuppressionSource source,
            Boolean matched,
            String importId,
            String ruleId,
            Targets targets) {}

    record Active(String suppressionId, Instant createdAt) {}

    record ImportRow(String suppressionId, String value) {}

    record FieldRow(String suppressionId, String profileId) {}

    record PreviewCounts(int matched, int alreadySuppressed, int withValue) {}

    // ---------- 封鎖 ----------

    /** 依 created_at 新到舊。 */
    List<Row> list(Filter filter, PageCursor after, int limit);

    Optional<Row> find(String suppressionId);

    List<Row> active(Targets targets, int limit);

    /** 依 lifted_at 新到舊。 */
    List<Row> lifted(Targets targets, int limit);

    int countActive(Targets targets);

    /** 鎖住（FOR UPDATE）範圍內未解除的封鎖到交易結束。 */
    List<Active> lockActive(Targets targets);

    int lift(List<String> suppressionIds, String liftedBy, Instant at, String reason);

    /** 這位客戶已有未解除的 MANUAL 時不寫入、回 false。 */
    boolean insertManual(String suppressionId, String profileId, String note, String createdBy, Instant at);

    Optional<Row> findActiveManual(String profileId);

    int countSuppressedCustomers();

    int countUnmatchedIdentifiers();

    boolean isSuppressed(String profileId);

    boolean isEnrollmentSuppressed(String enrollmentId);

    // ---------- 上傳名單 ----------

    int countMatched(IdentifierType type, List<String> values);

    int countAlreadySuppressed(IdentifierType type, List<String> values);

    void insertImport(SuppressionViews.Import batch);

    void insertImported(SuppressionViews.Import batch, List<ImportRow> rows);

    Optional<SuppressionViews.Import> findImport(String importId);

    List<SuppressionViews.Import> imports(PageCursor after, int limit);

    int liftImport(String importId, String liftedBy, Instant at, String reason);

    // ---------- 退訂欄位 ----------

    /** 本交易內每句 SQL 的上限。 */
    void limitStatementTime(Duration timeout);

    /** 擋住客戶寫入到交易結束（spec 07「V20」）。 */
    void lockCustomerWrites();

    List<SuppressionViews.Rule> rules(RuleStatus status);

    Optional<SuppressionViews.Rule> findRule(String ruleId);

    boolean hasActiveRule(String fieldId);

    int countActiveRules();

    /** values 為 null = 只要有值就算。 */
    void insertRule(
            String ruleId, String fieldId, String key, List<String> values, String createdBy, Instant at);

    /** 規則不是 ACTIVE 時回 false。 */
    boolean removeRule(String ruleId, String removedBy, Instant at);

    int liftRule(String ruleId, String liftedBy, Instant at, String reason);

    PreviewCounts preview(String key, List<String> values);

    List<String> matchingProfiles(String key, List<String> values);

    /** 這次寫入讓屬性從不是退訂值變成退訂值、且對該客戶還沒有未解除封鎖的規則。 */
    List<String> triggeredRules(String profileId, String before, String after);

    void insertFieldSuppressions(String ruleId, List<FieldRow> rows, String createdBy, Instant at);
}
