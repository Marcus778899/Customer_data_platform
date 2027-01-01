package com.cdp.persistence;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Duration;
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

import com.cdp.audience.AudienceStore;
import com.cdp.audience.SqlFragment;
import com.cdp.journey.UserRef;
import com.cdp.query.PageCursor;

import tools.jackson.databind.json.JsonMapper;

/** 受眾（V17）。版本列只新增；軟刪除的受眾不出現在任何清單。 */
@Repository
public class JdbcAudienceStore implements AudienceStore {

    /** 受眾寫入的 advisory lock 鍵；JdbcFieldStore 改欄位型別時取同一把。 */
    static final String WRITE_LOCK = "select pg_advisory_xact_lock(hashtext('cdp.audience.write'))";

    private static final String SELECT =
            "select a.segment_id, a.name, a.description, a.latest_version, a.created_by, a.created_at, a.updated_by,"
                    + " a.updated_at, v.definition::text as definition, c.display_name as created_by_name,"
                    + " u.display_name as updated_by_name from audience a"
                    + " join audience_version v on v.segment_id = a.segment_id and v.version = a.latest_version"
                    + " left join app_user c on c.user_id = a.created_by"
                    + " left join app_user u on u.user_id = a.updated_by"
                    + " where a.deleted_at is null";

    private final JdbcClient jdbc;
    private final JsonMapper json;

    public JdbcAudienceStore(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    @Override
    public void lockWrites() {
        jdbc.sql(WRITE_LOCK).query((rs, n) -> n).list();
    }

    @Override
    public Optional<Record> find(String segmentId) {
        return jdbc.sql(SELECT + " and a.segment_id = :id")
                .param("id", segmentId)
                .query(this::record)
                .optional();
    }

    @Override
    public List<Record> all() {
        return jdbc.sql(SELECT + " order by a.name, a.segment_id").query(this::record).list();
    }

    @Override
    public List<Record> list(String q, PageCursor after, int limit) {
        StringBuilder sql = new StringBuilder(SELECT);
        Map<String, Object> params = new LinkedHashMap<>();
        if (q != null && !q.isEmpty()) {
            sql.append(" and strpos(lower(a.name), lower(cast(:q as text))) > 0");
            params.put("q", q);
        }
        if (after != null) {
            sql.append(" and (a.updated_at, a.segment_id) < (:at, :id)");
            params.put("at", ts(after.at()));
            params.put("id", after.id());
        }
        sql.append(" order by a.updated_at desc, a.segment_id desc limit :limit");
        params.put("limit", limit);
        return jdbc.sql(sql.toString()).params(params).query(this::record).list();
    }

    @Override
    public Optional<VersionRecord> findVersion(String segmentId, int version) {
        return jdbc.sql(
                        "select a.segment_id, a.name, v.version, v.definition::text as definition, v.created_by,"
                                + " v.created_at, c.display_name as created_by_name from audience a"
                                + " join audience_version v on v.segment_id = a.segment_id"
                                + " left join app_user c on c.user_id = v.created_by"
                                + " where a.deleted_at is null and a.segment_id = :id and v.version = :version")
                .param("id", segmentId)
                .param("version", version)
                .query((rs, n) -> new VersionRecord(
                        rs.getString("segment_id"),
                        rs.getString("name"),
                        rs.getInt("version"),
                        rs.getString("definition"),
                        userRef(rs, "created_by"),
                        instant(rs, "created_at")))
                .optional();
    }

    @Override
    public List<String> dependsOnFields(String segmentId, int version) {
        return jdbc.sql(
                        "select f.field_id from audience_version v, unnest(v.depends_on_fields) as f(field_id)"
                                + " where v.segment_id = :id and v.version = :version")
                .param("id", segmentId)
                .param("version", version)
                .query(String.class)
                .list();
    }

    @Override
    public Optional<String> definition(String segmentId, Integer version) {
        String sql = version == null
                ? "select v.definition::text from audience a join audience_version v on v.segment_id = a.segment_id"
                        + " and v.version = a.latest_version where a.segment_id = :id"
                : "select definition::text from audience_version where segment_id = :id and version = :version";
        var spec = jdbc.sql(sql).param("id", segmentId);
        if (version != null) {
            spec = spec.param("version", version);
        }
        return spec.query(String.class).optional();
    }

    @Override
    public void insert(Record a, String createdBy) {
        jdbc.sql(
                        "insert into audience (segment_id, name, description, latest_version, created_by, created_at,"
                                + " updated_by, updated_at) values (:id, :name, :description, :version, :by, :at, :by,"
                                + " :at)")
                .param("id", a.segmentId())
                .param("name", a.name())
                .param("description", a.description())
                .param("version", a.version())
                .param("by", createdBy)
                .param("at", ts(a.createdAt()))
                .update();
    }

    @Override
    public void update(Record a, String updatedBy) {
        jdbc.sql(
                        "update audience set name = :name, description = :description, latest_version = :version,"
                                + " updated_by = :by, updated_at = :at where segment_id = :id")
                .param("id", a.segmentId())
                .param("name", a.name())
                .param("description", a.description())
                .param("version", a.version())
                .param("by", updatedBy)
                .param("at", ts(a.updatedAt()))
                .update();
    }

    @Override
    public void insertVersion(NewVersion v) {
        jdbc.sql(
                        "insert into audience_version (segment_id, version, definition, depends_on_segments,"
                                + " depends_on_fields, created_by, created_at) values (:id, :version,"
                                + " cast(:definition as jsonb),"
                                + " array(select jsonb_array_elements_text(cast(:segments as jsonb))),"
                                + " array(select jsonb_array_elements_text(cast(:fields as jsonb))), :by, :at)")
                .param("id", v.segmentId())
                .param("version", v.version())
                .param("definition", v.definition())
                .param("segments", json.writeValueAsString(v.dependsOnSegments()))
                .param("fields", json.writeValueAsString(v.dependsOnFields()))
                .param("by", v.createdBy())
                .param("at", ts(v.createdAt()))
                .update();
    }

    @Override
    public void delete(String segmentId, String deletedBy, Instant at) {
        jdbc.sql("update audience set deleted_at = :at, deleted_by = :by where segment_id = :id")
                .param("id", segmentId)
                .param("by", deletedBy)
                .param("at", ts(at))
                .update();
    }

    @Override
    public Map<String, String> names(Collection<String> segmentIds) {
        Map<String, String> out = new LinkedHashMap<>();
        jdbc.sql("select segment_id, name from audience where segment_id in (:ids)")
                .param("ids", segmentIds)
                .query((rs, n) -> out.put(rs.getString("segment_id"), rs.getString("name")))
                .list();
        return out;
    }

    @Override
    public List<JourneyUsage> journeyUsage() {
        return jdbc.sql(
                        "select j.journey_id, d.name, d.version, d.audience_versions::text as pins,"
                                + " null::text as draft from journey j join journey_definition d"
                                + " on d.journey_id = j.journey_id and d.version = j.latest_version"
                                + " where j.status = 'ACTIVE' and j.deleted_at is null"
                                + " and d.audience_versions <> '{}'::jsonb"
                                + " union all select j.journey_id, j.draft ->> 'name', null::int,"
                                + " r.audience_versions::text, j.draft::text from journey j"
                                + " left join journey_review r on r.journey_id = j.journey_id and r.status = 'PENDING'"
                                + " where j.draft is not null and j.deleted_at is null and j.status <> 'ABORTED'"
                                + " order by 1, 3 nulls last")
                .query((rs, n) -> new JourneyUsage(
                        rs.getString("journey_id"),
                        rs.getString("name"),
                        rs.getObject("version", Integer.class),
                        rs.getString("pins"),
                        rs.getString("draft")))
                .list();
    }

    @Override
    public String statementTimeout() {
        return jdbc.sql("select current_setting('statement_timeout')")
                .query(String.class)
                .single();
    }

    @Override
    public void restoreStatementTimeout(String value) {
        jdbc.sql("select set_config('statement_timeout', :value, true)")
                .param("value", value)
                .query(String.class)
                .single();
    }

    @Override
    public void limitStatementTime(Duration timeout) {
        jdbc.sql("select set_config('statement_timeout', :ms, true)")
                .param("ms", Long.toString(timeout.toMillis()))
                .query(String.class)
                .single();
    }

    @Override
    public SqlFragment pendingEntry(String journeyId, String nodeId) {
        return new SqlFragment(
                "exists (select 1 from audience_watch_member w where w.journey_id = :w_journey"
                        + " and w.node_id = :w_node and w.profile_id = p.profile_id and w.pending_at is not null)",
                Map.of("w_journey", journeyId, "w_node", nodeId));
    }

    @Override
    public Counts count(String tree, String excluded, Map<String, Object> params) {
        // offset 0 不可拿掉：拿掉後 PostgreSQL 會攤開子查詢，每位客戶的條件在兩個計數裡各算一次。
        // 排除條件放在外層：放進內層會替每位客戶都算，不只符合的人。
        return jdbc.sql(
                        "select count(*) as total, count(*) filter (where p.m) as matched,"
                                + " count(*) filter (where p.m and " + excluded + ") as excluded from (select"
                                + " p.profile_id, p.attributes, " + tree + " as m from profile p offset 0) p")
                .params(params)
                .query((rs, n) -> new Counts(rs.getLong("total"), rs.getLong("matched"), rs.getLong("excluded")))
                .single();
    }

    @Override
    public List<Map<String, Object>> sample(
            String member, Map<String, String> columns, Map<String, Object> params, int limit) {
        StringBuilder sql =
                new StringBuilder("select p.profile_id, p.attributes::text as attributes, pid.id_type, pid.id_value");
        // 欄名是程式產生的 c1、c2…
        columns.forEach((key, expression) -> sql.append(", ").append(expression).append(" as ").append(key));
        sql.append(" from (select p.profile_id, p.attributes from profile p where ")
                .append(member)
                .append(" order by random() limit :sample_size) p left join lateral (select i.id_type, i.id_value")
                .append(" from profile_identifier i where i.profile_id = p.profile_id")
                .append(" order by i.id_type collate \"C\", i.id_value collate \"C\" limit 1) pid on true");
        return jdbc.sql(sql.toString())
                .params(params)
                .param("sample_size", limit)
                .query((rs, n) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("profile_id", rs.getString("profile_id"));
                    row.put("attributes", rs.getString("attributes"));
                    row.put("id_type", rs.getString("id_type"));
                    row.put("id_value", rs.getString("id_value"));
                    for (String key : columns.keySet()) {
                        Object value = rs.getObject(key);
                        row.put(key, value instanceof Timestamp t ? t.toInstant() : value);
                    }
                    return row;
                })
                .list();
    }

    @Override
    public boolean matches(SqlFragment members, String profileId) {
        Map<String, Object> params = new LinkedHashMap<>(members.params());
        params.put("member_id", profileId);
        return jdbc.sql("select exists (" + members.sql() + " and p.profile_id = :member_id)")
                .params(params)
                .query(Boolean.class)
                .single();
    }

    private Record record(ResultSet rs, int n) throws SQLException {
        return new Record(
                rs.getString("segment_id"),
                rs.getString("name"),
                rs.getString("description"),
                rs.getInt("latest_version"),
                userRef(rs, "created_by"),
                instant(rs, "created_at"),
                userRef(rs, "updated_by"),
                instant(rs, "updated_at"),
                rs.getString("definition"));
    }

    private static UserRef userRef(ResultSet rs, String column) throws SQLException {
        String id = rs.getString(column);
        return id == null ? null : new UserRef(id, rs.getString(column + "_name"));
    }

    private static OffsetDateTime ts(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        return rs.getObject(column, OffsetDateTime.class).toInstant();
    }
}
