package com.cdp.persistence;

import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import com.cdp.audience.SqlFragment;
import com.cdp.export.ExportColumn;
import com.cdp.export.ExportFailure;
import com.cdp.export.ExportStatus;
import com.cdp.export.ExportStore;
import com.cdp.export.ExportViews;
import com.cdp.journey.UserRef;
import com.cdp.profile.IdentifierType;
import com.cdp.query.PageCursor;
import com.cdp.suppression.SuppressionSql;

import tools.jackson.databind.json.JsonMapper;

/** 匯出紀錄、名單快照與操作紀錄（V21）。 */
@Repository
public class JdbcExportStore implements ExportStore {

    private static final String SELECT =
            "select e.export_id, e.segment_id, e.segment_name, e.segment_version,"
                    + " e.audience_versions::text as audience_versions, e.columns::text as columns, e.status,"
                    + " e.failure, e.attempts, e.members, e.suppressed, e.no_identifier, e.exported,"
                    + " e.consent_unknown, e.identifier_counts::text as identifier_counts, e.created_by,"
                    + " u.display_name as created_by_name, e.created_at, e.snapshot_at, e.csv_expires_at,"
                    + " e.expires_at, e.purged_at from audience_export e"
                    + " left join app_user u on u.user_id = e.created_by";

    /** 製作名單：每人每種聯絡方式挑最新的一個值，n 是他這一種有幾個。 */
    private static final String PICK_IDENTIFIERS =
            "select distinct on (i.profile_id, i.id_type) i.profile_id, i.id_type, i.id_value,"
                    + " count(*) over (partition by i.profile_id, i.id_type) as n"
                    + " from a join profile_identifier i on i.profile_id = a.profile_id"
                    + " order by i.profile_id, i.id_type, i.created_at desc, i.id_value collate \"C\"";

    /** 預覽：只數每人每種有幾個（欄名跟 {@link #PICK_IDENTIFIERS} 一樣，少了值）。 */
    private static final String COUNT_IDENTIFIERS =
            "select i.profile_id, i.id_type, count(*) as n"
                    + " from a join profile_identifier i on i.profile_id = a.profile_id"
                    + " group by i.profile_id, i.id_type";

    private final JdbcClient jdbc;
    private final JsonMapper json;

    public JdbcExportStore(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    @Override
    public void insert(NewExport e) {
        jdbc.sql(
                        "insert into audience_export (export_id, segment_id, segment_version, segment_name,"
                                + " audience_versions, columns, status, created_by, created_at) values (:id,"
                                + " :segment, :version, :name, cast(:pins as jsonb), cast(:columns as jsonb),"
                                + " 'PREPARING', :by, :at)")
                .param("id", e.exportId())
                .param("segment", e.segmentId())
                .param("version", e.segmentVersion())
                .param("name", e.segmentName())
                .param("pins", json.writeValueAsString(e.audienceVersions()))
                .param("columns", json.writeValueAsString(e.columns()))
                .param("by", e.createdBy())
                .param("at", ts(e.createdAt()))
                .update();
    }

    @Override
    public Optional<Record> find(String exportId) {
        return jdbc.sql(SELECT + " where e.export_id = :id")
                .param("id", exportId)
                .query(this::record)
                .optional();
    }

    @Override
    public List<Record> list(
            String segmentId, Set<ExportStatus> statuses, Instant now, PageCursor after, int limit) {
        List<String> where = new ArrayList<>();
        Map<String, Object> params = new LinkedHashMap<>();
        if (segmentId != null) {
            where.add("e.segment_id = :segment");
            params.put("segment", segmentId);
        }
        if (!statuses.isEmpty()) {
            List<String> any = new ArrayList<>();
            for (ExportStatus status : statuses) {
                any.add(switch (status) {
                    case PREPARING -> "e.status = 'PREPARING'";
                    case FAILED -> "e.status = 'FAILED'";
                    case READY -> "(e.status = 'READY' and e.expires_at > :now)";
                    case EXPIRED -> "(e.status = 'READY' and e.expires_at <= :now)";
                });
            }
            where.add("(" + String.join(" or ", any) + ")");
            params.put("now", ts(now));
        }
        if (after != null) {
            where.add("(e.created_at, e.export_id) < (:after_at, :after_id)");
            params.put("after_at", ts(after.at()));
            params.put("after_id", after.id());
        }
        params.put("limit", limit);
        return jdbc.sql(SELECT
                        + (where.isEmpty() ? "" : " where " + String.join(" and ", where))
                        + " order by e.created_at desc, e.export_id desc limit :limit")
                .params(params)
                .query(this::record)
                .list();
    }

    // ---------- 計算 ----------

    @Override
    public ExportViews.Counts count(SqlFragment members, List<IdentifierType> identifiers) {
        return compute(members, identifiers, List.of(), null, 0);
    }

    @Override
    public ExportViews.Counts snapshot(
            String exportId,
            SqlFragment members,
            List<IdentifierType> identifiers,
            List<String> attributeKeys,
            int rowLimit) {
        return compute(members, identifiers, attributeKeys, exportId, rowLimit);
    }

    /**
     * 成員、封鎖、識別碼挑選、狀態未知在同一句裡算（同一時間點）。扣封鎖用 {@code except}：剛大量寫入、統計還沒更新時
     * 也不會被排成巢狀迴圈。exportId 非 null 時同時寫快照；null（預覽）只要人數，不挑聯絡方式的值、不組屬性，其餘
     * 跟製作是同一份程式。
     */
    private ExportViews.Counts compute(
            SqlFragment members,
            List<IdentifierType> identifiers,
            List<String> attributeKeys,
            String exportId,
            int rowLimit) {
        boolean write = exportId != null;
        Map<String, Object> params = new LinkedHashMap<>(members.params());
        params.put("x_types", json.writeValueAsString(identifiers));
        StringBuilder sql = new StringBuilder("with m as materialized (")
                .append(members.sql())
                .append("), a as materialized (select profile_id from m except select s.profile_id from (")
                .append(SuppressionSql.suppressedProfileIds())
                .append(") s), ids as materialized (")
                .append(write ? PICK_IDENTIFIERS : COUNT_IDENTIFIERS)
                .append("), picked as (select profile_id")
                .append(write ? ", jsonb_object_agg(id_type, id_value) as identifiers" : "")
                .append(" from ids where id_type in (select jsonb_array_elements_text(cast(:x_types as jsonb)))")
                .append(" group by profile_id), people as materialized (select k.profile_id,");
        if (write) {
            params.put("x_keys", json.writeValueAsString(attributeKeys));
            sql.append(" k.identifiers, coalesce((select jsonb_object_agg(c.key, p.attributes -> c.key)")
                    .append(" from jsonb_array_elements_text(cast(:x_keys as jsonb)) as c(key)")
                    .append(" where jsonb_typeof(p.attributes -> c.key) <> 'null'), '{}'::jsonb) as attributes,");
        }
        sql.append(" not exists (select 1 from suppression_rule r where r.status = 'ACTIVE' and ")
                .append(SuppressionSql.hasValue("(p.attributes -> r.field_key)"))
                .append(") as unknown from picked k join profile p on p.profile_id = k.profile_id");
        if (write) {
            sql.append(" limit :x_limit), written as (insert into audience_export_member")
                    .append(" (export_id, row_no, profile_id, identifiers, attributes)")
                    .append(" select :x_export, row_number() over (), profile_id, identifiers, attributes")
                    .append(" from people returning 1)");
            params.put("x_limit", rowLimit);
            params.put("x_export", exportId);
        } else {
            sql.append(")");
        }
        sql.append(" select (select count(*) from m) as members, (select count(*) from a) as alive,")
                .append(" (select count(*) from ").append(write ? "written" : "people").append(") as exported,")
                .append(" (select count(*) from people where unknown) as consent_unknown,")
                .append(" (select coalesce(jsonb_agg(jsonb_build_object('type', t.id_type, 'people', t.people,")
                .append(" 'multiple', t.multiple)), '[]'::jsonb)::text from (select id_type, count(*) as people,")
                .append(" count(*) filter (where n > 1) as multiple from ids group by id_type) t) as identifiers");
        return jdbc.sql(sql.toString())
                .params(params)
                .query((rs, n) -> {
                    int total = rs.getInt("members");
                    int alive = rs.getInt("alive");
                    int exported = rs.getInt("exported");
                    return new ExportViews.Counts(
                            total,
                            total - alive,
                            alive - exported,
                            exported,
                            rs.getInt("consent_unknown"),
                            allTypes(identifierCounts(rs.getString("identifiers"))));
                })
                .single();
    }

    /** 五種各一筆、固定順序。 */
    private static List<ExportViews.IdentifierCount> allTypes(List<ExportViews.IdentifierCount> found) {
        return Arrays.stream(IdentifierType.values())
                .map(type -> found.stream()
                        .filter(c -> c.type() == type)
                        .findFirst()
                        .orElse(new ExportViews.IdentifierCount(type, 0, 0)))
                .toList();
    }

    private List<ExportViews.IdentifierCount> identifierCounts(String stored) {
        return List.of(json.readValue(stored, ExportViews.IdentifierCount[].class));
    }

    // ---------- 製作 ----------

    @Override
    public List<Candidate> preparing(int limit) {
        return jdbc.sql(
                        "select export_id, created_at from audience_export where status = 'PREPARING'"
                                + " order by created_at, export_id limit :limit")
                .param("limit", limit)
                .query((rs, n) -> new Candidate(rs.getString("export_id"), instant(rs, "created_at")))
                .list();
    }

    @Override
    public boolean tryLockProduction(String exportId) {
        return jdbc.sql("select pg_try_advisory_xact_lock(hashtextextended('cdp.export:' || :id, 0))")
                .param("id", exportId)
                .query(Boolean.class)
                .single();
    }

    @Override
    public void disableTransactionTimeouts() {
        // 查 pg_settings：transaction_timeout 是 PostgreSQL 17 起才有
        jdbc.sql(
                        "select set_config(name, '0', true) from pg_settings"
                                + " where name in ('idle_in_transaction_session_timeout', 'transaction_timeout')")
                .query(String.class)
                .list();
    }

    @Override
    public void limitStatementTime(Duration timeout) {
        jdbc.sql("select set_config('statement_timeout', :ms, true)")
                .param("ms", Long.toString(timeout.toMillis()))
                .query(String.class)
                .single();
    }

    @Override
    public void analyzeMembers() {
        // 不加 SKIP_LOCKED：遇到鎖會靜靜略過，不會留下警告
        jdbc.sql("analyze audience_export_member").update();
    }

    @Override
    public Optional<Record> lockPreparing(String exportId) {
        return jdbc.sql(SELECT + " where e.export_id = :id and e.status = 'PREPARING' for update of e skip locked")
                .param("id", exportId)
                .query(this::record)
                .optional();
    }

    @Override
    public void addAttempt(String exportId) {
        jdbc.sql("update audience_export set attempts = attempts + 1 where export_id = :id")
                .param("id", exportId)
                .update();
    }

    @Override
    public void markReady(
            String exportId,
            ExportViews.Counts counts,
            Instant snapshotAt,
            Instant csvExpiresAt,
            Instant expiresAt) {
        jdbc.sql(
                        "update audience_export set status = 'READY', members = :members, suppressed = :suppressed,"
                                + " no_identifier = :no_identifier, exported = :exported,"
                                + " consent_unknown = :consent_unknown,"
                                + " identifier_counts = cast(:identifiers as jsonb), snapshot_at = :snapshot,"
                                + " csv_expires_at = :csv, expires_at = :expires"
                                + " where export_id = :id and status = 'PREPARING'")
                .param("id", exportId)
                .param("members", counts.members())
                .param("suppressed", counts.suppressed())
                .param("no_identifier", counts.noIdentifier())
                .param("exported", counts.exported())
                .param("consent_unknown", counts.consentUnknown())
                .param("identifiers", json.writeValueAsString(counts.identifiers()))
                .param("snapshot", ts(snapshotAt))
                .param("csv", ts(csvExpiresAt))
                .param("expires", ts(expiresAt))
                .update();
    }

    @Override
    public void markFailed(String exportId, ExportFailure failure, int minAttempts) {
        jdbc.sql(
                        "update audience_export set status = 'FAILED', failure = :failure"
                                + " where export_id = :id and status = 'PREPARING' and attempts >= :min")
                .param("id", exportId)
                .param("failure", failure.name())
                .param("min", minAttempts)
                .update();
    }

    // ---------- 下載 ----------

    @Override
    public List<SnapshotRow> page(String exportId, List<ExportColumn> columns, int afterRowNo, int limit) {
        // 字串直接取原文；數字、布林取 jsonb 的文字（numeric 不經過 double）
        String cell = "case c.v ->> 'kind' when 'IDENTIFIER' then m.identifiers else m.attributes end";
        return jdbc.sql(
                        // 這一頁的被封鎖者用集合運算一次算完；逐列 exists 在名單大到無法雜湊時會每列重算整份
                        "with m as materialized (select * from audience_export_member"
                                + " where export_id = :id and row_no > :after order by row_no limit :limit),"
                                + " hit as materialized (" + SuppressionSql.suppressedAmong("m") + ")"
                                + " select m.row_no, hit.profile_id is not null as suppressed,"
                                + " array(select (" + cell + ") ->> (c.v ->> 'key')"
                                + " from jsonb_array_elements(cast(:columns as jsonb)) with ordinality c(v, n)"
                                + " order by c.n) as cells,"
                                + " array(select coalesce(jsonb_typeof((" + cell + ") -> (c.v ->> 'key'))"
                                + " in ('array', 'object'), false)"
                                + " from jsonb_array_elements(cast(:columns as jsonb)) with ordinality c(v, n)"
                                + " order by c.n) as nested"
                                + " from m left join hit on hit.profile_id = m.profile_id order by m.row_no")
                .param("id", exportId)
                .param("columns", json.writeValueAsString(columns))
                .param("after", afterRowNo)
                .param("limit", limit)
                .query((rs, n) -> new SnapshotRow(
                        rs.getInt("row_no"),
                        rs.getBoolean("suppressed"),
                        array(rs, "cells", String.class),
                        array(rs, "nested", Boolean.class)))
                .list();
    }

    @Override
    public int countSuppressed(String exportId) {
        return jdbc.sql(
                        "select count(*) from (select profile_id from audience_export_member where export_id = :id"
                                + " intersect select s.profile_id from ("
                                + SuppressionSql.suppressedProfileIds()
                                + ") s) t")
                .param("id", exportId)
                .query(Integer.class)
                .single();
    }

    @Override
    public void insertDownload(String eventId, String exportId, String actorId, Instant at) {
        jdbc.sql(
                        "insert into audience_export_event (event_id, export_id, at, actor_id, action)"
                                + " values (:event, :id, :at, :actor, 'DOWNLOADED')")
                .param("event", eventId)
                .param("id", exportId)
                .param("at", ts(at))
                .param("actor", actorId)
                .update();
    }

    @Override
    public List<EventRow> events(String exportId, PageCursor after, int limit) {
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("id", exportId);
        params.put("limit", limit);
        String older = "";
        if (after != null) {
            older = " and (v.at, v.seq) < (:after_at, :after_seq)";
            params.put("after_at", ts(after.at()));
            params.put("after_seq", Long.parseLong(after.id()));
        }
        return jdbc.sql(
                        "select v.seq, v.event_id, v.at, v.actor_id, u.display_name as actor_id_name, v.action,"
                                + " v.reader from audience_export_event v"
                                + " left join app_user u on u.user_id = v.actor_id where v.export_id = :id"
                                + older
                                + " order by v.at desc, v.seq desc limit :limit")
                .params(params)
                .query((rs, n) -> new EventRow(
                        rs.getLong("seq"),
                        new ExportViews.Event(
                                rs.getString("event_id"),
                                instant(rs, "at"),
                                userRef(rs, "actor_id"),
                                rs.getString("action"),
                                rs.getString("reader"))))
                .list();
    }

    // ---------- 清理 ----------

    @Override
    public List<Expired> expired(Instant now) {
        return jdbc.sql(
                        "select export_id, expires_at from audience_export where status = 'READY'"
                                + " and purged_at is null and expires_at <= :now order by expires_at, export_id")
                .param("now", ts(now))
                .query((rs, n) -> new Expired(rs.getString("export_id"), instant(rs, "expires_at")))
                .list();
    }

    @Override
    public int deleteMembers(String exportId, int limit) {
        // 先物化這一批：子查詢帶 limit 與鎖定，被重複執行時會刪超過 limit
        return jdbc.sql(
                        "with batch as materialized (select row_no from audience_export_member"
                                + " where export_id = :id order by row_no limit :limit for update skip locked)"
                                + " delete from audience_export_member m using batch"
                                + " where m.export_id = :id and m.row_no = batch.row_no")
                .param("id", exportId)
                .param("limit", limit)
                .update();
    }

    @Override
    public boolean markPurged(String exportId, Instant at) {
        boolean purged = jdbc.sql(
                        "update audience_export set purged_at = :at where export_id = :id and purged_at is null"
                                + " and not exists (select 1 from audience_export_member m where m.export_id = :id)")
                .param("id", exportId)
                .param("at", ts(at))
                .update()
                == 1;
        if (purged) {
            jdbc.sql("delete from audience_export_reader where export_id = :id")
                    .param("id", exportId)
                    .update();
        }
        return purged;
    }

    // ---------- 出件區 ----------

    /** spec 07「V22」讀取帳號清單：只認直接成員且不帶 ADMIN（建立群組的帳號帶 ADMIN）。 */
    private static final String ACCOUNTS =
            "select r.oid, r.rolname as name, r.rolcanlogin from pg_catalog.pg_roles r"
                    + " join pg_catalog.pg_auth_members a on a.member = r.oid"
                    + " join pg_catalog.pg_roles g on g.oid = a.roleid and g.rolname = 'cdp_outbound_reader'"
                    + " where not r.rolsuper group by r.oid, r.rolname, r.rolcanlogin"
                    + " having not bool_or(a.admin_option)";

    @Override
    public List<Account> accounts() {
        return jdbc.sql(ACCOUNTS + " order by r.rolname").query(JdbcExportStore::account).list();
    }

    @Override
    public Optional<Account> account(String name) {
        return jdbc.sql("select * from (" + ACCOUNTS + ") o where o.name = :name")
                .param("name", name)
                .query(JdbcExportStore::account)
                .optional();
    }

    private static Account account(ResultSet rs, int n) throws SQLException {
        return new Account(rs.getString("name"), rs.getLong("oid"), rs.getBoolean("rolcanlogin"));
    }

    @Override
    public Map<String, List<ExportViews.Reader>> readers(List<String> exportIds) {
        Map<String, List<ExportViews.Reader>> out = new LinkedHashMap<>();
        if (exportIds.isEmpty()) {
            return out;
        }
        jdbc.sql("with o as (" + ACCOUNTS + ") select x.export_id, x.reader,"
                        + " case when o.oid is null then 'MISSING' when o.rolcanlogin then 'ACTIVE'"
                        + " else 'REVOKED' end as status, x.shared_by, u.display_name as shared_by_name,"
                        + " x.shared_at from audience_export_reader x"
                        + " left join o on o.name = x.reader and o.oid = x.reader_oid"
                        + " left join app_user u on u.user_id = x.shared_by"
                        + " where x.export_id in (:ids) order by x.reader collate \"C\"")
                .param("ids", exportIds)
                .query(rs -> {
                    out.computeIfAbsent(rs.getString("export_id"), id -> new ArrayList<>())
                            .add(new ExportViews.Reader(
                                    rs.getString("reader"),
                                    rs.getString("status"),
                                    userRef(rs, "shared_by"),
                                    instant(rs, "shared_at")));
                });
        return out;
    }

    @Override
    public Optional<Record> lockExport(String exportId) {
        return jdbc.sql(SELECT + " where e.export_id = :id for update of e")
                .param("id", exportId)
                .query(this::record)
                .optional();
    }

    @Override
    public boolean share(String exportId, Account account, String actorId, Instant at) {
        return jdbc.sql(
                        "insert into audience_export_reader as x (export_id, reader, reader_oid, shared_by,"
                                + " shared_at) values (:id, :reader, cast(:oid as oid), :by, :at)"
                                + " on conflict (export_id, reader) do update set reader_oid = excluded.reader_oid,"
                                + " shared_by = excluded.shared_by, shared_at = excluded.shared_at"
                                + " where x.reader_oid <> excluded.reader_oid")
                .param("id", exportId)
                .param("reader", account.name())
                .param("oid", account.oid())
                .param("by", actorId)
                .param("at", ts(at))
                .update()
                == 1;
    }

    @Override
    public boolean unshare(String exportId, String reader) {
        return jdbc.sql("delete from audience_export_reader where export_id = :id and reader = :reader")
                .param("id", exportId)
                .param("reader", reader)
                .update()
                == 1;
    }

    @Override
    public void insertReaderEvent(
            String eventId, String exportId, String actorId, Instant at, String action, String reader) {
        jdbc.sql(
                        "insert into audience_export_event (event_id, export_id, at, actor_id, action, reader)"
                                + " values (:event, :id, :at, :actor, :action, :reader)")
                .param("event", eventId)
                .param("id", exportId)
                .param("at", ts(at))
                .param("actor", actorId)
                .param("action", action)
                .param("reader", reader)
                .update();
    }

    // ---------- 對應 ----------

    @SuppressWarnings("unchecked")
    private Record record(ResultSet rs, int n) throws SQLException {
        String failure = rs.getString("failure");
        String identifiers = rs.getString("identifier_counts");
        ExportViews.Counts counts = identifiers == null
                ? null
                : new ExportViews.Counts(
                        rs.getInt("members"),
                        rs.getInt("suppressed"),
                        rs.getInt("no_identifier"),
                        rs.getInt("exported"),
                        rs.getInt("consent_unknown"),
                        identifierCounts(identifiers));
        return new Record(
                rs.getString("export_id"),
                rs.getString("segment_id"),
                rs.getString("segment_name"),
                rs.getInt("segment_version"),
                json.readValue(rs.getString("audience_versions"), Map.class),
                List.of(json.readValue(rs.getString("columns"), ExportColumn[].class)),
                ExportStatus.valueOf(rs.getString("status")),
                failure == null ? null : ExportFailure.valueOf(failure),
                rs.getInt("attempts"),
                counts,
                userRef(rs, "created_by"),
                instant(rs, "created_at"),
                instant(rs, "snapshot_at"),
                instant(rs, "csv_expires_at"),
                instant(rs, "expires_at"),
                instant(rs, "purged_at"));
    }

    private static <T> List<T> array(ResultSet rs, String column, Class<T> type) throws SQLException {
        Array array = rs.getArray(column);
        List<T> out = new ArrayList<>();
        for (Object value : (Object[]) array.getArray()) {
            out.add(type.cast(value));
        }
        return out;
    }

    private static UserRef userRef(ResultSet rs, String column) throws SQLException {
        String id = rs.getString(column);
        String name = rs.getString(column + "_name");
        return new UserRef(id, name == null ? id : name);
    }

    private static OffsetDateTime ts(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }
}
