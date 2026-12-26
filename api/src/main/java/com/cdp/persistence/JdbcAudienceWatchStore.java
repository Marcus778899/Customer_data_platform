package com.cdp.persistence;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import com.cdp.audience.AudienceWatchStore;
import com.cdp.audience.EntryHold;
import com.cdp.audience.EntryHoldStatus;
import com.cdp.audience.SqlFragment;
import com.cdp.journey.UserRef;
import com.cdp.query.PageCursor;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/** 「進入受眾就觸發」的進出與暫停紀錄（V19）。自己的具名參數一律 w_ 開頭，不與受眾條件的參數相撞。 */
@Repository
public class JdbcAudienceWatchStore implements AudienceWatchStore {

    private static final TypeReference<Map<String, Integer>> VERSIONS = new TypeReference<>() {};
    private static final String WATCH =
            "select journey_id, node_id, journey_version, segment_id, audience_versions::text as pins,"
                    + " debounce_seconds, active from audience_watch";
    private static final String ENTRY = " where journey_id = :w_journey and node_id = :w_node";
    private static final String MEMBER = ENTRY + " and profile_id = :w_profile";
    private static final String IDS = "jsonb_array_elements_text(cast(:w_ids as jsonb)) as t(id)";
    private static final String UPSERT =
            " on conflict (journey_id, node_id, profile_id) do update set is_member = true";

    /** 名稱取目前最新版本；節點已移除才用暫停當時的。 */
    private static final String HOLD =
            "select h.*, d.name as journey_name,"
                    + " case when n.node is null then h.node_name else n.node ->> 'name' end as current_node_name,"
                    + " a.name as segment_name, u.display_name as resolved_by_name from audience_entry_hold h"
                    + " join journey j on j.journey_id = h.journey_id and j.deleted_at is null"
                    + " join journey_definition d on d.journey_id = j.journey_id and d.version = j.latest_version"
                    + " left join lateral (select x as node from jsonb_array_elements(d.nodes) x"
                    + " where x ->> 'id' = h.node_id and x ->> 'type' = 'AudienceSourceNode' limit 1) n on true"
                    + " join audience a on a.segment_id = h.segment_id"
                    + " left join app_user u on u.user_id = h.resolved_by";

    private final JdbcClient jdbc;
    private final JsonMapper json;

    public JdbcAudienceWatchStore(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    // ---------- 入口 ----------

    @Override
    public List<Watch> lockWatches(String journeyId) {
        return jdbc.sql(WATCH + " where journey_id = :w_journey order by node_id for update")
                .param("w_journey", journeyId)
                .query((rs, n) -> watch(rs))
                .list();
    }

    @Override
    public Optional<Watch> findWatch(String journeyId, String nodeId) {
        return entry(WATCH + ENTRY, journeyId, nodeId).query((rs, n) -> watch(rs)).optional();
    }

    @Override
    public Optional<Watch> lockWatch(String journeyId, String nodeId) {
        return entry(WATCH + ENTRY + " for update", journeyId, nodeId)
                .query((rs, n) -> watch(rs))
                .optional();
    }

    @Override
    public Optional<Watch> lockDueWatch(String journeyId, String nodeId, Instant now) {
        return entry(WATCH + ENTRY + " and active and next_scan_at <= :w_now for update skip locked", journeyId, nodeId)
                .param("w_now", ts(now))
                .query((rs, n) -> watch(rs))
                .optional();
    }

    @Override
    public List<WatchKey> dueWatches(Instant now, int limit) {
        return jdbc.sql(
                        "select journey_id, node_id from audience_watch where active and next_scan_at <= :w_now"
                                + " order by next_scan_at, journey_id, node_id limit :w_limit")
                .param("w_now", ts(now))
                .param("w_limit", limit)
                .query((rs, n) -> new WatchKey(rs.getString("journey_id"), rs.getString("node_id")))
                .list();
    }

    @Override
    public void restartWatch(Watch w, Instant nextScanAt) {
        entry(
                        "insert into audience_watch (journey_id, node_id, journey_version, segment_id,"
                                + " audience_versions, debounce_seconds, active, next_scan_at) values (:w_journey,"
                                + " :w_node, :w_version, :w_segment, cast(:w_pins as jsonb), :w_debounce, true,"
                                + " :w_next) on conflict (journey_id, node_id) do update set"
                                + " journey_version = excluded.journey_version, segment_id = excluded.segment_id,"
                                + " audience_versions = excluded.audience_versions,"
                                + " debounce_seconds = excluded.debounce_seconds, active = true,"
                                + " next_scan_at = excluded.next_scan_at, scan_failures = 0, last_scan_error = null",
                        w.journeyId(),
                        w.nodeId())
                .param("w_version", w.journeyVersion())
                .param("w_segment", w.segmentId())
                .param("w_pins", json.writeValueAsString(w.audienceVersions()))
                .param("w_debounce", w.debounceSeconds())
                .param("w_next", ts(nextScanAt))
                .update();
        entry(
                        "update audience_watch_member set is_member = false, held = false, suppress_until = null,"
                                + " attempts = 0, next_attempt_at = null" + ENTRY,
                        w.journeyId(),
                        w.nodeId())
                .update();
    }

    @Override
    public void continueWatch(String journeyId, String nodeId, int journeyVersion, long debounceSeconds) {
        entry(
                        "update audience_watch set journey_version = :w_version, debounce_seconds = :w_debounce" + ENTRY,
                        journeyId,
                        nodeId)
                .param("w_version", journeyVersion)
                .param("w_debounce", debounceSeconds)
                .update();
    }

    @Override
    public void deactivate(String journeyId, String nodeId) {
        entry("update audience_watch set active = false" + ENTRY, journeyId, nodeId).update();
        entry(
                        "update audience_watch_member set held = false, pending_at = null, next_attempt_at = null"
                                + ENTRY + " and (held or pending_at is not null)",
                        journeyId,
                        nodeId)
                .update();
    }

    @Override
    public void markScanned(String journeyId, String nodeId, Instant nextScanAt) {
        entry(
                        "update audience_watch set next_scan_at = :w_next, scan_failures = 0, last_scan_error = null"
                                + ENTRY,
                        journeyId,
                        nodeId)
                .param("w_next", ts(nextScanAt))
                .update();
    }

    @Override
    public void markScanFailed(String journeyId, String nodeId, Instant nextScanAt, String error) {
        entry(
                        "update audience_watch set next_scan_at = :w_next, scan_failures = scan_failures + 1,"
                                + " last_scan_error = :w_error" + ENTRY,
                        journeyId,
                        nodeId)
                .param("w_next", ts(nextScanAt))
                .param("w_error", error)
                .update();
    }

    // ---------- 成員 ----------

    @Override
    public void recordBaseline(String journeyId, String nodeId, SqlFragment members, Instant suppressUntil) {
        entry(
                        "insert into audience_watch_member (journey_id, node_id, profile_id, is_member,"
                                + " suppress_until) select :w_journey, :w_node, c.profile_id, true, :w_until from ("
                                + members.sql() + ") c" + UPSERT
                                + ", suppress_until = excluded.suppress_until, pending_at = null",
                        journeyId,
                        nodeId)
                .params(members.params())
                .param("w_until", ts(suppressUntil))
                .update();
    }

    @Override
    public List<Change> diff(String journeyId, String nodeId, SqlFragment members, Instant now) {
        return entry(
                        "with cur as materialized (" + members.sql() + ")"
                                + " select c.profile_id, true as entered,"
                                + " (m.suppress_until is null or m.suppress_until <= :w_now) as fires from cur c"
                                + " left join audience_watch_member m on m.journey_id = :w_journey"
                                + " and m.node_id = :w_node and m.profile_id = c.profile_id"
                                + " where m.profile_id is null or not m.is_member"
                                + " union all select m.profile_id, false, false from audience_watch_member m"
                                + " where m.journey_id = :w_journey and m.node_id = :w_node and m.is_member"
                                + " and not exists (select 1 from cur c where c.profile_id = m.profile_id)",
                        journeyId,
                        nodeId)
                .params(members.params())
                .param("w_now", ts(now))
                .query((rs, n) -> new Change(
                        rs.getString("profile_id"), rs.getBoolean("entered"), rs.getBoolean("fires")))
                .list();
    }

    @Override
    public void leave(String journeyId, String nodeId, Collection<String> profileIds) {
        if (profileIds.isEmpty()) {
            return;
        }
        batch(
                        "update audience_watch_member set is_member = false, held = false" + ENTRY
                                + " and profile_id in (select t.id from " + IDS + ")",
                        journeyId,
                        nodeId,
                        profileIds)
                .update();
    }

    @Override
    public void enterSuppressed(String journeyId, String nodeId, Collection<String> profileIds) {
        if (profileIds.isEmpty()) {
            return;
        }
        batch(
                        "insert into audience_watch_member (journey_id, node_id, profile_id, is_member)"
                                + " select :w_journey, :w_node, t.id, true from " + IDS + UPSERT,
                        journeyId,
                        nodeId,
                        profileIds)
                .update();
    }

    @Override
    public void enterPending(
            String journeyId, String nodeId, Collection<String> profileIds, Instant now, Instant suppressUntil) {
        if (profileIds.isEmpty()) {
            return;
        }
        batch(
                        "insert into audience_watch_member as m (journey_id, node_id, profile_id, is_member,"
                                + " suppress_until, entry_no, pending_at) select :w_journey, :w_node, t.id, true,"
                                + " :w_until, 1, :w_now from " + IDS + UPSERT
                                + ", suppress_until = excluded.suppress_until, entry_no = m.entry_no + 1,"
                                + " pending_at = excluded.pending_at, attempts = 0, next_attempt_at = null",
                        journeyId,
                        nodeId,
                        profileIds)
                .param("w_now", ts(now))
                .param("w_until", ts(suppressUntil))
                .update();
    }

    @Override
    public void enterHeld(String journeyId, String nodeId, Collection<String> profileIds) {
        if (profileIds.isEmpty()) {
            return;
        }
        // 還有一筆沒建立的就不併入等待名單：那次已經觸發過
        batch(
                        "insert into audience_watch_member as m (journey_id, node_id, profile_id, is_member, held)"
                                + " select :w_journey, :w_node, t.id, true, true from " + IDS + UPSERT
                                + ", held = m.pending_at is null",
                        journeyId,
                        nodeId,
                        profileIds)
                .update();
    }

    @Override
    public int countHeld(String journeyId, String nodeId) {
        return entry("select count(*) from audience_watch_member" + ENTRY + " and held", journeyId, nodeId)
                .query(Integer.class)
                .single();
    }

    @Override
    public void releaseHeld(String journeyId, String nodeId, Instant now, Instant suppressUntil) {
        entry(
                        "update audience_watch_member set held = false, pending_at = :w_now, suppress_until = :w_until,"
                                + " entry_no = entry_no + 1, attempts = 0, next_attempt_at = null" + ENTRY
                                + " and held",
                        journeyId,
                        nodeId)
                .param("w_now", ts(now))
                .param("w_until", ts(suppressUntil))
                .update();
    }

    @Override
    public void skipHeld(String journeyId, String nodeId, Instant suppressUntil) {
        entry(
                        "update audience_watch_member set held = false, suppress_until = :w_until" + ENTRY
                                + " and held",
                        journeyId,
                        nodeId)
                .param("w_until", ts(suppressUntil))
                .update();
    }

    @Override
    public List<MemberKey> duePending(Instant now, int limit) {
        return jdbc.sql(
                        "select journey_id, node_id, profile_id from audience_watch_member where pending_at is not null"
                                + " and (next_attempt_at is null or next_attempt_at <= :w_now)"
                                + " order by coalesce(next_attempt_at, pending_at), pending_at limit :w_limit")
                .param("w_now", ts(now))
                .param("w_limit", limit)
                .query((rs, n) -> new MemberKey(
                        rs.getString("journey_id"), rs.getString("node_id"), rs.getString("profile_id")))
                .list();
    }

    @Override
    public Optional<Pending> lockPending(MemberKey key, Instant now) {
        return member(
                        "select entry_no, pending_at, attempts from audience_watch_member" + MEMBER
                                + " and pending_at is not null"
                                + " and (next_attempt_at is null or next_attempt_at <= :w_now) for update skip locked",
                        key)
                .param("w_now", ts(now))
                .query((rs, n) ->
                        new Pending(rs.getInt("entry_no"), instant(rs, "pending_at"), rs.getInt("attempts")))
                .optional();
    }

    @Override
    public void clearPending(MemberKey key) {
        member(
                        "update audience_watch_member set pending_at = null, attempts = 0, next_attempt_at = null"
                                + MEMBER,
                        key)
                .update();
    }

    @Override
    public void postpone(MemberKey key, Instant nextAttemptAt) {
        member(
                        "update audience_watch_member set attempts = attempts + 1, next_attempt_at = :w_next" + MEMBER
                                + " and pending_at is not null",
                        key)
                .param("w_next", ts(nextAttemptAt))
                .update();
    }

    @Override
    public int cleanup(int limit) {
        // 旅程還可能把同 id 的入口加回來：觸發過的列要留著 entry_no，不然推得的事件 ID 會跟舊的旅程進度相撞
        return jdbc.sql(
                        "delete from audience_watch_member where ctid in (select m.ctid from audience_watch w"
                                + " join audience_watch_member m on m.journey_id = w.journey_id"
                                + " and m.node_id = w.node_id where not w.active and (m.entry_no = 0 or exists"
                                + " (select 1 from journey j where j.journey_id = w.journey_id"
                                + " and j.status = 'ABORTED')) limit :w_limit for update of m skip locked)")
                .param("w_limit", limit)
                .update();
    }

    // ---------- 暫停 ----------

    @Override
    public void insertHold(NewHold h) {
        entry(
                        "insert into audience_entry_hold (hold_id, journey_id, node_id, node_name, segment_id,"
                                + " segment_version, status, threshold, waiting_count, held_at, updated_at) values"
                                + " (:w_hold, :w_journey, :w_node, :w_name, :w_segment, :w_version, 'OPEN',"
                                + " :w_threshold, 0, :w_at, :w_at)",
                        h.journeyId(),
                        h.nodeId())
                .param("w_hold", h.holdId())
                .param("w_name", h.nodeName())
                .param("w_segment", h.segmentId())
                .param("w_version", h.segmentVersion())
                .param("w_threshold", h.threshold())
                .param("w_at", ts(h.heldAt()))
                .update();
    }

    @Override
    public Optional<String> lockOpenHold(String journeyId, String nodeId) {
        return entry(
                        "select hold_id from audience_entry_hold" + ENTRY + " and status = 'OPEN' for update",
                        journeyId,
                        nodeId)
                .query(String.class)
                .optional();
    }

    @Override
    public void updateHoldCount(String holdId, int waitingCount, Instant now) {
        jdbc.sql(
                        "update audience_entry_hold set waiting_count = :w_count, updated_at = :w_now"
                                + " where hold_id = :w_hold and status = 'OPEN'")
                .param("w_hold", holdId)
                .param("w_count", waitingCount)
                .param("w_now", ts(now))
                .update();
    }

    @Override
    public void closeHold(
            String holdId, EntryHoldStatus status, int waitingCount, String userId, Instant now, String note) {
        jdbc.sql(
                        "update audience_entry_hold set status = :w_status, waiting_count = :w_count,"
                                + " resolved_by = :w_user, resolved_at = :w_now, updated_at = :w_now, note = :w_note"
                                + " where hold_id = :w_hold and status = 'OPEN'")
                .param("w_hold", holdId)
                .param("w_status", status.name())
                .param("w_count", waitingCount)
                .param("w_user", userId)
                .param("w_now", ts(now))
                .param("w_note", note)
                .update();
    }

    @Override
    public Map<String, Integer> openHoldCounts(String journeyId) {
        Map<String, Integer> out = new LinkedHashMap<>();
        jdbc.sql(
                        "select node_id, waiting_count from audience_entry_hold where journey_id = :w_journey"
                                + " and status = 'OPEN' order by node_id")
                .param("w_journey", journeyId)
                .query((rs, n) -> out.put(rs.getString("node_id"), rs.getInt("waiting_count")))
                .list();
        return out;
    }

    @Override
    public Optional<EntryHold> findHold(String holdId) {
        return jdbc.sql(HOLD + " where h.hold_id = :w_hold")
                .param("w_hold", holdId)
                .query((rs, n) -> hold(rs))
                .optional();
    }

    @Override
    public List<EntryHold> listHolds(
            Collection<EntryHoldStatus> statuses, String journeyId, PageCursor after, int limit) {
        StringBuilder sql = new StringBuilder(HOLD).append(" where h.status in (:w_statuses)");
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("w_statuses", statuses.stream().map(Enum::name).toList());
        if (journeyId != null) {
            sql.append(" and h.journey_id = :w_journey");
            params.put("w_journey", journeyId);
        }
        if (after != null) {
            sql.append(" and (h.held_at, h.hold_id) < (:w_at, :w_id)");
            params.put("w_at", ts(after.at()));
            params.put("w_id", after.id());
        }
        sql.append(" order by h.held_at desc, h.hold_id desc limit :w_limit");
        params.put("w_limit", limit);
        return jdbc.sql(sql.toString()).params(params).query((rs, n) -> hold(rs)).list();
    }

    @Override
    public long countOpenHolds() {
        return jdbc.sql(
                        "select count(*) from audience_entry_hold h join journey j on j.journey_id = h.journey_id"
                                + " and j.deleted_at is null where h.status = 'OPEN'")
                .query(Long.class)
                .single();
    }

    // ---------- 內部 ----------

    private JdbcClient.StatementSpec entry(String sql, String journeyId, String nodeId) {
        return jdbc.sql(sql).param("w_journey", journeyId).param("w_node", nodeId);
    }

    private JdbcClient.StatementSpec member(String sql, MemberKey key) {
        return entry(sql, key.journeyId(), key.nodeId()).param("w_profile", key.profileId());
    }

    /** 客戶 ID 合成一個 JSON 參數，不受佔位符上限限制。 */
    private JdbcClient.StatementSpec batch(
            String sql, String journeyId, String nodeId, Collection<String> profileIds) {
        return entry(sql, journeyId, nodeId).param("w_ids", json.writeValueAsString(profileIds));
    }

    private Watch watch(ResultSet rs) throws SQLException {
        return new Watch(
                rs.getString("journey_id"),
                rs.getString("node_id"),
                rs.getInt("journey_version"),
                rs.getString("segment_id"),
                json.readValue(rs.getString("pins"), VERSIONS),
                rs.getLong("debounce_seconds"),
                rs.getBoolean("active"));
    }

    private static EntryHold hold(ResultSet rs) throws SQLException {
        String resolvedBy = rs.getString("resolved_by");
        String resolvedName = rs.getString("resolved_by_name");
        return new EntryHold(
                rs.getString("hold_id"),
                rs.getString("journey_id"),
                rs.getString("journey_name"),
                rs.getString("node_id"),
                rs.getString("current_node_name"),
                rs.getString("segment_id"),
                rs.getString("segment_name"),
                rs.getInt("segment_version"),
                EntryHoldStatus.valueOf(rs.getString("status")),
                rs.getInt("waiting_count"),
                rs.getInt("threshold"),
                instant(rs, "held_at"),
                instant(rs, "updated_at"),
                resolvedBy == null ? null : new UserRef(resolvedBy, resolvedName == null ? resolvedBy : resolvedName),
                instant(rs, "resolved_at"),
                rs.getString("note"));
    }

    private static OffsetDateTime ts(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }
}
