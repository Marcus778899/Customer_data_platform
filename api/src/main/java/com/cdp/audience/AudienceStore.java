package com.cdp.audience;

import java.time.Duration;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.cdp.journey.UserRef;
import com.cdp.query.PageCursor;

/** 受眾的儲存與查詢（實作在 com.cdp.persistence.JdbcAudienceStore）。 */
public interface AudienceStore {

    /** 一個受眾的最新版本。 */
    record Record(
            String segmentId,
            String name,
            String description,
            int version,
            UserRef createdBy,
            Instant createdAt,
            UserRef updatedBy,
            Instant updatedAt,
            String definition) {}

    record VersionRecord(
            String segmentId, String name, int version, String definition, UserRef createdBy, Instant createdAt) {}

    record NewVersion(
            String segmentId,
            int version,
            String definition,
            List<String> dependsOnSegments,
            List<String> dependsOnFields,
            String createdBy,
            Instant createdAt) {}

    record Counts(long total, long matched, long excluded) {}

    /** 受眾寫入的全域鎖（到交易結束）；欄位改型別也取同一把。 */
    void lockWrites();

    /** 未刪除的。 */
    Optional<Record> find(String segmentId);

    /** 全部未刪除的。 */
    List<Record> all();

    /** 依 updated_at、segment_id 由新到舊。 */
    List<Record> list(String q, PageCursor after, int limit);

    /** 未刪除受眾的某一版。 */
    Optional<VersionRecord> findVersion(String segmentId, int version);

    /** 某一版直接用到的 field_id。 */
    List<String> dependsOnFields(String segmentId, int version);

    /** 條件 JSON；version 為 null = 最新。已刪除的也回（固定版本仍要能算）。 */
    Optional<String> definition(String segmentId, Integer version);

    void insert(Record audience, String createdBy);

    /** 改名稱、說明、最新版本與 updated_by／updated_at。 */
    void update(Record audience, String updatedBy);

    void insertVersion(NewVersion version);

    void delete(String segmentId, String deletedBy, Instant at);

    /** 名稱（含已刪除的）。 */
    Map<String, String> names(Collection<String> segmentIds);

    /**
     * 可能用到受眾的旅程：上線中的最新版本（version 與固定版本 pins 有值、draft 為 null），以及未停止旅程的草稿（version 為
     * null；送審中 pins 為審核固定的版本，否則 null 且帶 draft）。已刪除的旅程不列。
     */
    List<JourneyUsage> journeyUsage();

    record JourneyUsage(String journeyId, String name, Integer version, String pins, String draft) {}

    /** 目前交易內的查詢逾時（SET LOCAL statement_timeout）。 */
    void limitStatementTime(Duration timeout);

    /** 目前的 statement_timeout 設定值，給 {@link #restoreStatementTimeout} 還原用。 */
    String statementTimeout();

    void restoreStatementTimeout(String value);

    /**
     * tree、excluded 是以 {@code profile p} 為外層的述詞。excluded 只用得到 {@code p.profile_id}、{@code p.attributes}：以後
     * 條件要讀客戶的其他欄位，實作的內層子查詢要一起帶出，否則有排除的受眾會報錯。
     */
    Counts count(String tree, String excluded, Map<String, Object> params);

    /** 條件片段（profile 別名 p）：在這個旅程入口已觸發或已放行、還沒建立旅程進度。參數名 w_ 開頭。 */
    SqlFragment pendingEntry(String journeyId, String nodeId);

    /**
     * 隨機挑最多 limit 位符合 member 的客戶。每列含 profile_id、attributes（JSON 字串）、id_type、id_value，
     * 以及 columns 指定的式子（鍵同 columns；時間回 Instant）。
     */
    List<Map<String, Object>> sample(
            String member, Map<String, String> columns, Map<String, Object> params, int limit);

    /** memberSql 加上單一客戶條件。 */
    boolean matches(SqlFragment members, String profileId);
}
