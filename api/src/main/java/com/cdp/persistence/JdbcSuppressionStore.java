package com.cdp.persistence;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import com.cdp.journey.UserRef;
import com.cdp.profile.IdentifierType;
import com.cdp.profile.ProfileWriter;
import com.cdp.query.PageCursor;
import com.cdp.suppression.RuleStatus;
import com.cdp.suppression.SuppressionSource;
import com.cdp.suppression.SuppressionSql;
import com.cdp.suppression.SuppressionStatus;
import com.cdp.suppression.SuppressionStore;
import com.cdp.suppression.SuppressionViews;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/** 封鎖名單（V20）。整批寫入以 jsonb 參數一次完成；只讀客戶表，不寫。 */
@Repository
public class JdbcSuppressionStore implements SuppressionStore {

    private static final TypeReference<List<String>> STRINGS = new TypeReference<>() {};

    private static final String COLUMNS =
            "select s.suppression_id, s.target_type, s.target_value, s.source, s.import_id, s.rule_id, s.note,"
                    + " s.created_by, cu.display_name as created_by_name, s.created_at, s.lifted_by,"
                    + " lu.display_name as lifted_by_name, s.lifted_at, s.lift_reason, m.profile_id,"
                    + " case when jsonb_typeof(p.attributes -> 'name') = 'string' then p.attributes ->> 'name' end"
                    + " as profile_name, pid.id_type as ident_type, pid.id_value as ident_value,"
                    + " case s.source when 'IMPORT' then imp.file_name"
                    + " when 'FIELD' then coalesce(f.display_name, r.field_key) end as source_name";

    /** 接在 {@code from <來源> s} 之後。 */
    private static final String JOINS =
            " left join profile_identifier ti on ti.id_type = s.target_type and ti.id_value = s.target_value"
                    + " cross join lateral (select case when s.target_type = 'PROFILE' then s.target_value"
                    + " else ti.profile_id end as profile_id) m"
                    + " left join profile p on p.profile_id = m.profile_id"
                    + " left join lateral (select i.id_type, i.id_value from profile_identifier i"
                    + " where i.profile_id = m.profile_id"
                    + " order by i.id_type collate \"C\", i.id_value collate \"C\" limit 1) pid on true"
                    + " left join app_user cu on cu.user_id = s.created_by"
                    + " left join app_user lu on lu.user_id = s.lifted_by"
                    + " left join suppression_import imp on imp.import_id = s.import_id"
                    + " left join suppression_rule r on r.rule_id = s.rule_id"
                    + " left join field_definition f on f.field_id = r.field_id";

    /** {@link SuppressionStore.Targets} 展開成 (target_type, target_value)；參數 people、keys。 */
    private static final String IN_TARGETS =
            "(s.target_type, s.target_value) in ("
                    + "select k.type, k.value from jsonb_to_recordset(cast(:keys as jsonb)) as k(type text, value text)"
                    + " union all select 'PROFILE', x.id from jsonb_array_elements_text(cast(:people as jsonb))"
                    + " as x(id)"
                    + " union all select i.id_type, i.id_value from profile_identifier i where i.profile_id in"
                    + " (select y.id from jsonb_array_elements_text(cast(:people as jsonb)) as y(id)))";

    private static final String SELECT = COLUMNS + " from suppression s" + JOINS;

    /**
     * 先挑出封鎖列再接其他表。JOINS 超過 PostgreSQL 的 join_collapse_limit，直接寫在 where 的範圍條件會等全部接完才篩，
     * 變成整張名單計算。
     */
    private static final String FROM_HIT = " from hit s" + JOINS;

    private static final String ENROLLMENT_SUPPRESSED =
            "select exists(select 1 from (" + SuppressionSql.suppressedProfileIds() + ") x where x.profile_id ="
                    + " (select e.profile_id from enrollment_record e where e.enrollment_id = :id))";

    private static final String LIFT =
            "update suppression set lifted_by = :by, lifted_at = :at, lift_reason = :reason where lifted_at is null";

    private static final String IMPORT_SELECT =
            "select b.*, u.display_name as created_by_name, (select count(*) from suppression s"
                    + " where s.import_id = b.import_id and s.source = 'IMPORT' and s.lifted_at is null) as active_count"
                    + " from suppression_import b left join app_user u on u.user_id = b.created_by";

    private static final String RULE_SELECT =
            "select r.rule_id, r.field_id, r.field_key, coalesce(f.display_name, r.field_key) as display_name,"
                    + " r.match_values::text as match_values, r.status, r.created_by,"
                    + " cu.display_name as created_by_name, r.created_at, r.removed_by,"
                    + " ru.display_name as removed_by_name, r.removed_at, (select count(*) from suppression s"
                    + " where s.rule_id = r.rule_id and s.source = 'FIELD' and s.lifted_at is null) as active_count"
                    + " from suppression_rule r left join field_definition f on f.field_id = r.field_id"
                    + " left join app_user cu on cu.user_id = r.created_by"
                    + " left join app_user ru on ru.user_id = r.removed_by";

    private final JdbcClient jdbc;
    private final JsonMapper json;

    public JdbcSuppressionStore(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    // ---------- 封鎖 ----------

    /** 一句查詢與它的具名參數；整合測試拿同一份看查詢計畫。 */
    record Query(String sql, Map<String, Object> params) {}

    @Override
    public List<Row> list(Filter filter, PageCursor after, int limit) {
        return rows(listQuery(filter, after, limit));
    }

    Query listQuery(Filter filter, PageCursor after, int limit) {
        List<String> where = new ArrayList<>();
        Map<String, Object> params = new LinkedHashMap<>();
        if (filter.status() != null) {
            where.add(filter.status() == SuppressionStatus.ACTIVE ? "s.lifted_at is null" : "s.lifted_at is not null");
        }
        if (filter.source() != null) {
            where.add("s.source = :source");
            params.put("source", filter.source().name());
        }
        if (filter.importId() != null) {
            where.add("s.import_id = :importId and s.source = 'IMPORT'");
            params.put("importId", filter.importId());
        }
        if (filter.ruleId() != null) {
            where.add("s.rule_id = :ruleId and s.source = 'FIELD'");
            params.put("ruleId", filter.ruleId());
        }
        if (filter.targets() != null) {
            where.add(IN_TARGETS);
            params.putAll(targets(filter.targets()));
        }
        if (after != null) {
            where.add("(s.created_at, s.suppression_id) < (:at, :id)");
            params.put("at", ts(after.at()));
            params.put("id", after.id());
        }
        // matched 要看接上客戶後的結果，不能放進先挑列的那一層
        String matched = filter.matched() == null
                ? null
                : filter.matched() ? "m.profile_id is not null" : "m.profile_id is null";
        String sql;
        if (filter.targets() != null) {
            sql = hit(String.join(" and ", where)) + COLUMNS + FROM_HIT + (matched == null ? "" : " where " + matched);
        } else {
            if (matched != null) {
                where.add(matched);
            }
            sql = SELECT + (where.isEmpty() ? "" : " where " + String.join(" and ", where));
        }
        params.put("limit", limit);
        return new Query(sql + " order by s.created_at desc, s.suppression_id desc limit :limit", params);
    }

    @Override
    public Optional<Row> find(String suppressionId) {
        return jdbc.sql(SELECT + " where s.suppression_id = :id")
                .param("id", suppressionId)
                .query(this::row)
                .optional();
    }

    @Override
    public List<Row> active(Targets targets, int limit) {
        return rows(activeQuery(targets, limit));
    }

    Query activeQuery(Targets targets, int limit) {
        return personQuery("s.lifted_at is null", "s.created_at", targets, limit);
    }

    @Override
    public List<Row> lifted(Targets targets, int limit) {
        return rows(personQuery("s.lifted_at is not null", "s.lifted_at", targets, limit));
    }

    private Query personQuery(String state, String orderBy, Targets targets, int limit) {
        Map<String, Object> params = new LinkedHashMap<>(targets(targets));
        params.put("limit", limit);
        return new Query(
                hit(state + " and " + IN_TARGETS) + COLUMNS + FROM_HIT
                        + " order by " + orderBy + " desc, s.suppression_id desc limit :limit",
                params);
    }

    private static String hit(String condition) {
        return "with hit as materialized (select s.* from suppression s where " + condition + ") ";
    }

    private List<Row> rows(Query query) {
        return jdbc.sql(query.sql()).params(query.params()).query(this::row).list();
    }

    @Override
    public int countActive(Targets targets) {
        return jdbc.sql("select count(*) from suppression s where s.lifted_at is null and " + IN_TARGETS)
                .params(targets(targets))
                .query(Integer.class)
                .single();
    }

    @Override
    public List<Active> lockActive(Targets targets) {
        return jdbc.sql("select s.suppression_id, s.created_at from suppression s where s.lifted_at is null and "
                        + IN_TARGETS + " order by s.suppression_id for update")
                .params(targets(targets))
                .query((rs, n) -> new Active(rs.getString("suppression_id"), instant(rs, "created_at")))
                .list();
    }

    @Override
    public int lift(List<String> suppressionIds, String liftedBy, Instant at, String reason) {
        return lift(
                " and suppression_id in (select x.id from jsonb_array_elements_text(cast(:target as jsonb)) as x(id))",
                json.writeValueAsString(suppressionIds), liftedBy, at, reason);
    }

    @Override
    public boolean insertManual(
            String suppressionId, String profileId, String note, String createdBy, Instant at) {
        return jdbc.sql("insert into suppression (suppression_id, target_type, target_value, source, note,"
                                + " created_by, created_at) values (:id, 'PROFILE', :profile, 'MANUAL', :note, :by,"
                                + " :at) on conflict (target_value) where source = 'MANUAL' and lifted_at is null"
                                + " do nothing")
                        .param("id", suppressionId)
                        .param("profile", profileId)
                        .param("note", note)
                        .param("by", createdBy)
                        .param("at", ts(at))
                        .update()
                > 0;
    }

    @Override
    public Optional<Row> findActiveManual(String profileId) {
        return jdbc.sql(SELECT + " where s.target_type = 'PROFILE' and s.target_value = :profile"
                        + " and s.source = 'MANUAL' and s.lifted_at is null")
                .param("profile", profileId)
                .query(this::row)
                .optional();
    }

    @Override
    public int countSuppressedCustomers() {
        return jdbc.sql("select count(*) from (" + SuppressionSql.suppressedProfileIds() + ") x")
                .query(Integer.class)
                .single();
    }

    @Override
    public int countUnmatchedIdentifiers() {
        return jdbc.sql("select count(*) from (select distinct s.target_type, s.target_value from suppression s"
                        + " where s.lifted_at is null and s.target_type <> 'PROFILE' and not exists"
                        + " (select 1 from profile_identifier i where i.id_type = s.target_type"
                        + " and i.id_value = s.target_value)) x")
                .query(Integer.class)
                .single();
    }

    @Override
    public boolean isSuppressed(String profileId) {
        return jdbc.sql("select exists(select 1 from (" + SuppressionSql.suppressedProfileIds()
                        + ") x where x.profile_id = :id)")
                .param("id", profileId)
                .query(Boolean.class)
                .single();
    }

    @Override
    public boolean isEnrollmentSuppressed(String enrollmentId) {
        return jdbc.sql(enrollmentSuppressedQuery(enrollmentId).sql())
                .param("id", enrollmentId)
                .query(Boolean.class)
                .single();
    }

    Query enrollmentSuppressedQuery(String enrollmentId) {
        return new Query(ENROLLMENT_SUPPRESSED, Map.of("id", enrollmentId));
    }

    // ---------- 上傳名單 ----------

    @Override
    public int countMatched(IdentifierType type, List<String> values) {
        return jdbc.sql("select count(*) from jsonb_array_elements_text(cast(:values as jsonb)) as v(value)"
                        + " join profile_identifier i on i.id_type = :type and i.id_value = v.value")
                .param("values", json.writeValueAsString(values))
                .param("type", type.name())
                .query(Integer.class)
                .single();
    }

    @Override
    public int countAlreadySuppressed(IdentifierType type, List<String> values) {
        // 認得的看那位客戶有沒有被封鎖；還不認得的看同一識別碼
        return jdbc.sql("with blocked as (" + SuppressionSql.suppressedProfileIds() + ")"
                        + " select count(*) from jsonb_array_elements_text(cast(:values as jsonb)) as v(value)"
                        + " left join profile_identifier i on i.id_type = :type and i.id_value = v.value"
                        + " where i.profile_id in (select profile_id from blocked)"
                        + " or (i.profile_id is null and exists (select 1 from suppression s"
                        + " where s.target_type = :type and s.target_value = v.value and s.lifted_at is null))")
                .param("values", json.writeValueAsString(values))
                .param("type", type.name())
                .query(Integer.class)
                .single();
    }

    @Override
    public void insertImport(SuppressionViews.Import batch) {
        jdbc.sql("insert into suppression_import (import_id, id_type, file_name, note, total, added, duplicated,"
                        + " invalid, created_by, created_at) values (:id, :type, :fileName, :note, :total, :added,"
                        + " :duplicated, :invalid, :by, :at)")
                .param("id", batch.importId())
                .param("type", batch.type().name())
                .param("fileName", batch.fileName())
                .param("note", batch.note())
                .param("total", batch.total())
                .param("added", batch.added())
                .param("duplicated", batch.duplicated())
                .param("invalid", batch.invalid())
                .param("by", userId(batch.createdBy()))
                .param("at", ts(batch.createdAt()))
                .update();
    }

    @Override
    public void insertImported(SuppressionViews.Import batch, List<ImportRow> rows) {
        List<Map<String, String>> items = rows.stream()
                .map(r -> Map.of("id", r.suppressionId(), "value", r.value()))
                .toList();
        jdbc.sql("insert into suppression (suppression_id, target_type, target_value, source, import_id, note,"
                        + " created_by, created_at) select r.id, :type, r.value, 'IMPORT', :import, :note, :by, :at"
                        + " from jsonb_to_recordset(cast(:rows as jsonb)) as r(id text, value text)")
                .param("rows", json.writeValueAsString(items))
                .param("type", batch.type().name())
                .param("import", batch.importId())
                .param("note", batch.note())
                .param("by", userId(batch.createdBy()))
                .param("at", ts(batch.createdAt()))
                .update();
    }

    @Override
    public Optional<SuppressionViews.Import> findImport(String importId) {
        return jdbc.sql(IMPORT_SELECT + " where b.import_id = :id")
                .param("id", importId)
                .query(this::batch)
                .optional();
    }

    @Override
    public List<SuppressionViews.Import> imports(PageCursor after, int limit) {
        var spec = jdbc.sql(IMPORT_SELECT
                        + (after == null ? "" : " where (b.created_at, b.import_id) < (:at, :id)")
                        + " order by b.created_at desc, b.import_id desc limit :limit")
                .param("limit", limit);
        if (after != null) {
            spec = spec.param("at", ts(after.at())).param("id", after.id());
        }
        return spec.query(this::batch).list();
    }

    @Override
    public int liftImport(String importId, String liftedBy, Instant at, String reason) {
        return lift(" and import_id = :target and source = 'IMPORT'", importId, liftedBy, at, reason);
    }

    // ---------- 退訂欄位 ----------

    @Override
    public void limitStatementTime(Duration timeout) {
        jdbc.sql("select set_config('statement_timeout', :ms, true)")
                .param("ms", Long.toString(timeout.toMillis()))
                .query(String.class)
                .single();
    }

    @Override
    public void lockCustomerWrites() {
        jdbc.sql("select pg_advisory_xact_lock(hashtext(:key))")
                .param("key", ProfileWriter.OPT_OUT_LOCK_KEY)
                .query((rs, n) -> n)
                .list();
    }

    @Override
    public List<SuppressionViews.Rule> rules(RuleStatus status) {
        return jdbc.sql(RULE_SELECT + " where r.status = :status order by r.created_at desc, r.rule_id desc")
                .param("status", status.name())
                .query(this::rule)
                .list();
    }

    @Override
    public Optional<SuppressionViews.Rule> findRule(String ruleId) {
        return jdbc.sql(RULE_SELECT + " where r.rule_id = :id")
                .param("id", ruleId)
                .query(this::rule)
                .optional();
    }

    @Override
    public boolean hasActiveRule(String fieldId) {
        return jdbc.sql("select exists(select 1 from suppression_rule where field_id = :id and status = 'ACTIVE')")
                .param("id", fieldId)
                .query(Boolean.class)
                .single();
    }

    @Override
    public int countActiveRules() {
        return jdbc.sql("select count(*) from suppression_rule where status = 'ACTIVE'")
                .query(Integer.class)
                .single();
    }

    @Override
    public void insertRule(
            String ruleId, String fieldId, String key, List<String> values, String createdBy, Instant at) {
        jdbc.sql("insert into suppression_rule (rule_id, field_id, field_key, match_values, status, created_by,"
                        + " created_at) values (:id, :field, :key, cast(:values as jsonb), 'ACTIVE', :by, :at)")
                .param("id", ruleId)
                .param("field", fieldId)
                .param("key", key)
                .param("values", matchValues(values))
                .param("by", createdBy)
                .param("at", ts(at))
                .update();
    }

    @Override
    public boolean removeRule(String ruleId, String removedBy, Instant at) {
        return jdbc.sql("update suppression_rule set status = 'REMOVED', removed_by = :by, removed_at = :at"
                                + " where rule_id = :id and status = 'ACTIVE'")
                        .param("id", ruleId)
                        .param("by", removedBy)
                        .param("at", ts(at))
                        .update()
                > 0;
    }

    @Override
    public int liftRule(String ruleId, String liftedBy, Instant at, String reason) {
        return lift(" and rule_id = :target and source = 'FIELD'", ruleId, liftedBy, at, reason);
    }

    @Override
    public PreviewCounts preview(String key, List<String> values) {
        String value = "(p.attributes -> cast(:key as text))";
        String matches = SuppressionSql.optedOut(value, "cast(:values as jsonb)");
        return jdbc.sql("with blocked as (" + SuppressionSql.suppressedProfileIds() + ")"
                        + " select count(*) filter (where " + matches + ") as matched,"
                        + " count(*) filter (where " + matches
                        + " and p.profile_id in (select profile_id from blocked)) as already,"
                        + " count(*) filter (where " + SuppressionSql.optedOut(value, "cast(null as jsonb)")
                        + ") as with_value from profile p")
                .param("key", key)
                .param("values", matchValues(values))
                .query((rs, n) -> new PreviewCounts(
                        rs.getInt("matched"), rs.getInt("already"), rs.getInt("with_value")))
                .single();
    }

    @Override
    public List<String> matchingProfiles(String key, List<String> values) {
        return jdbc.sql("select p.profile_id from profile p where "
                        + SuppressionSql.optedOut("(p.attributes -> cast(:key as text))", "cast(:values as jsonb)"))
                .param("key", key)
                .param("values", matchValues(values))
                .query(String.class)
                .list();
    }

    @Override
    public List<String> triggeredRules(String profileId, String before, String after) {
        return jdbc.sql("select r.rule_id from suppression_rule r where r.status = 'ACTIVE' and "
                        + SuppressionSql.optedOut("(cast(:after as jsonb) -> r.field_key)", "r.match_values")
                        + " and not "
                        + SuppressionSql.optedOut("(cast(:before as jsonb) -> r.field_key)", "r.match_values")
                        + " and not exists (select 1 from suppression s where s.rule_id = r.rule_id"
                        + " and s.target_value = :profile and s.source = 'FIELD' and s.lifted_at is null)")
                .param("after", after)
                .param("before", before)
                .param("profile", profileId)
                .query(String.class)
                .list();
    }

    @Override
    public void insertFieldSuppressions(String ruleId, List<FieldRow> rows, String createdBy, Instant at) {
        List<Map<String, String>> items = rows.stream()
                .map(r -> Map.of("id", r.suppressionId(), "profile", r.profileId()))
                .toList();
        jdbc.sql("insert into suppression (suppression_id, target_type, target_value, source, rule_id, created_by,"
                        + " created_at) select r.id, 'PROFILE', r.profile, 'FIELD', :rule, :by, :at"
                        + " from jsonb_to_recordset(cast(:rows as jsonb)) as r(id text, profile text)")
                .param("rows", json.writeValueAsString(items))
                .param("rule", ruleId)
                .param("by", createdBy)
                .param("at", ts(at))
                .update();
    }

    // ---------- 共用 ----------

    private int lift(String condition, String target, String liftedBy, Instant at, String reason) {
        return jdbc.sql(LIFT + condition)
                .param("target", target)
                .param("by", liftedBy)
                .param("at", ts(at))
                .param("reason", reason)
                .update();
    }

    private Map<String, Object> targets(Targets targets) {
        return Map.of(
                "people", json.writeValueAsString(targets.profileIds()),
                "keys", json.writeValueAsString(targets.identifiers().stream()
                        .map(k -> Map.of("type", k.type(), "value", k.value()))
                        .toList()));
    }

    /** null 要存成 SQL NULL，不是 jsonb 的 null。 */
    private String matchValues(List<String> values) {
        return values == null ? null : json.writeValueAsString(values);
    }

    private Row row(ResultSet rs, int n) throws SQLException {
        String identType = rs.getString("ident_type");
        return new Row(
                rs.getString("suppression_id"),
                rs.getString("target_type"),
                rs.getString("target_value"),
                rs.getString("profile_id"),
                rs.getString("profile_name"),
                identType == null ? null : IdentifierType.valueOf(identType),
                rs.getString("ident_value"),
                SuppressionSource.valueOf(rs.getString("source")),
                rs.getString("import_id"),
                rs.getString("rule_id"),
                rs.getString("source_name"),
                rs.getString("note"),
                user(rs, "created_by"),
                instant(rs, "created_at"),
                user(rs, "lifted_by"),
                instant(rs, "lifted_at"),
                rs.getString("lift_reason"));
    }

    private SuppressionViews.Import batch(ResultSet rs, int n) throws SQLException {
        return new SuppressionViews.Import(
                rs.getString("import_id"),
                IdentifierType.valueOf(rs.getString("id_type")),
                rs.getString("file_name"),
                rs.getString("note"),
                rs.getInt("total"),
                rs.getInt("added"),
                rs.getInt("duplicated"),
                rs.getInt("invalid"),
                rs.getInt("active_count"),
                user(rs, "created_by"),
                instant(rs, "created_at"));
    }

    private SuppressionViews.Rule rule(ResultSet rs, int n) throws SQLException {
        String values = rs.getString("match_values");
        return new SuppressionViews.Rule(
                rs.getString("rule_id"),
                rs.getString("field_id"),
                rs.getString("field_key"),
                rs.getString("display_name"),
                values == null ? null : json.readValue(values, STRINGS),
                RuleStatus.valueOf(rs.getString("status")),
                rs.getInt("active_count"),
                user(rs, "created_by"),
                instant(rs, "created_at"),
                user(rs, "removed_by"),
                instant(rs, "removed_at"));
    }

    private static UserRef user(ResultSet rs, String column) throws SQLException {
        String id = rs.getString(column);
        return id == null ? null : new UserRef(id, rs.getString(column + "_name"));
    }

    private static String userId(UserRef user) {
        return user == null ? null : user.userId();
    }

    private static OffsetDateTime ts(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }
}
