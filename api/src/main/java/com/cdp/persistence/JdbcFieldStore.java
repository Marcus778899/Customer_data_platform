package com.cdp.persistence;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import com.cdp.engine.model.EnrollmentStatus;
import com.cdp.field.DataType;
import com.cdp.field.DefinitionStatus;
import com.cdp.field.EventDefinition;
import com.cdp.field.FieldDefinition;
import com.cdp.field.FieldScope;
import com.cdp.field.FieldStore;
import com.cdp.field.Sensitivity;
import com.cdp.journey.UserRef;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/** 資料字典（V16）。PROFILE 欄位的 event_name 在資料庫是空字串，對外是 null。 */
@Repository
public class JdbcFieldStore implements FieldStore {

    private static final TypeReference<List<String>> STRINGS = new TypeReference<>() {};
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {};
    private static final TypeReference<List<Map<String, Object>>> MAPS = new TypeReference<>() {};

    private static final String FIELD_SELECT =
            "select f.*, u.display_name as updated_by_name from field_definition f"
                    + " left join app_user u on u.user_id = f.updated_by";
    private static final String EVENT_SELECT =
            "select e.*, u.display_name as updated_by_name from event_definition e"
                    + " left join app_user u on u.user_id = e.updated_by";

    private static final String PENDING_COUNT =
            "select (select count(*) from field_definition where status = 'PENDING')"
                    + " + (select count(*) from event_definition where status = 'PENDING')";

    /** 參數順序 = {@link FieldStore.PinKind}；rank 是它的 ordinal。 */
    private static final String JOURNEY_PINS_USING_FIELD =
            """
            with pinned as (
                select j.journey_id, d.name, 0 as rank, d.audience_versions as pins
                  from journey j
                  join journey_definition d on d.journey_id = j.journey_id and d.version = j.latest_version
                 where j.status = 'ACTIVE' and j.deleted_at is null
                union all
                select j.journey_id, j.draft ->> 'name', 1, r.audience_versions
                  from journey j
                  join journey_review r on r.journey_id = j.journey_id and r.status = 'PENDING'
                 where j.status <> 'ABORTED' and j.deleted_at is null
                union all
                select j.journey_id, latest.name, 2, d.audience_versions
                  from journey j
                  join journey_definition latest
                    on latest.journey_id = j.journey_id and latest.version = j.latest_version
                  join journey_definition d on d.journey_id = j.journey_id and d.version <> j.latest_version
                 where j.status = 'ACTIVE' and j.deleted_at is null and d.audience_versions <> '{}'::jsonb
                   and exists (select 1 from enrollment_record e
                                where e.journey_id = d.journey_id and e.journey_version = d.version
                                  and e.status in (:running))
            ), first_per_journey as (
                select distinct on (p.journey_id)
                       p.journey_id, p.name as journey_name, p.rank, a.name as audience_name, v.version
                  from pinned p
                 cross join lateral jsonb_each_text(p.pins) as pin(segment_id, version)
                  join audience_version v
                    on v.segment_id = pin.segment_id and v.version = cast(pin.version as int)
                  join audience a on a.segment_id = v.segment_id
                 where cast(:fieldId as text) = any(v.depends_on_fields)
                 order by p.journey_id, p.rank, a.name, a.segment_id, v.version
            )
            select journey_name, rank, audience_name, version from first_per_journey
             order by journey_name, journey_id limit :limit
            """;

    private final JdbcClient jdbc;
    private final JsonMapper json;

    public JdbcFieldStore(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    @Override
    public List<FieldDefinition> fields(FieldScope scope, String eventName, Set<DefinitionStatus> statuses) {
        StringBuilder sql = new StringBuilder(FIELD_SELECT).append(" where f.status in (:statuses)");
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("statuses", statuses.stream().map(Enum::name).toList());
        if (scope != null) {
            sql.append(" and f.scope = :scope");
            params.put("scope", scope.name());
        }
        if (eventName != null) {
            sql.append(" and f.event_name = :eventName");
            params.put("eventName", eventName);
        }
        sql.append(" order by coalesce(f.display_name, f.key), f.key, f.event_name");
        return jdbc.sql(sql.toString()).params(params).query(this::field).list();
    }

    @Override
    public Optional<FieldDefinition> findById(String fieldId) {
        return jdbc.sql(FIELD_SELECT + " where f.field_id = :id")
                .param("id", fieldId)
                .query(this::field)
                .optional();
    }

    @Override
    public Optional<FieldDefinition> lockById(String fieldId) {
        return jdbc.sql(FIELD_SELECT + " where f.field_id = :id for update of f")
                .param("id", fieldId)
                .query(this::field)
                .optional();
    }

    @Override
    public Optional<FieldDefinition> findByKey(FieldScope scope, String eventName, String key) {
        return jdbc.sql(FIELD_SELECT + " where f.scope = :scope and f.event_name = :eventName and f.key = :key")
                .param("scope", scope.name())
                .param("eventName", eventName == null ? "" : eventName)
                .param("key", key)
                .query(this::field)
                .optional();
    }

    @Override
    public void insert(FieldDefinition f, Instant createdAt) {
        jdbc.sql(
                        "insert into field_definition (field_id, scope, event_name, key, display_name, description,"
                                + " data_type, sensitivity, allowed_values, status, needs_review, created_at,"
                                + " updated_at) values (:id, :scope, :eventName, :key, :displayName, :description,"
                                + " :dataType, :sensitivity, cast(:allowed as jsonb), :status, :needsReview,"
                                + " :createdAt, :createdAt)")
                .param("id", f.fieldId())
                .param("scope", f.scope().name())
                .param("eventName", f.eventName() == null ? "" : f.eventName())
                .param("key", f.key())
                .param("displayName", f.displayName())
                .param("description", f.description())
                .param("dataType", f.dataType().name())
                .param("sensitivity", f.sensitivity().name())
                .param("allowed", json.writeValueAsString(f.allowedValues()))
                .param("status", f.status().name())
                .param("needsReview", f.needsReview())
                .param("createdAt", ts(createdAt))
                .update();
    }

    @Override
    public void update(FieldDefinition f, String updatedBy) {
        jdbc.sql(
                        "update field_definition set display_name = :displayName, description = :description,"
                                + " data_type = :dataType, sensitivity = :sensitivity,"
                                + " allowed_values = cast(:allowed as jsonb), status = :status,"
                                + " needs_review = :needsReview, updated_by = :updatedBy, updated_at = :updatedAt"
                                + " where field_id = :id")
                .param("displayName", f.displayName())
                .param("description", f.description())
                .param("dataType", f.dataType().name())
                .param("sensitivity", f.sensitivity().name())
                .param("allowed", json.writeValueAsString(f.allowedValues()))
                .param("status", f.status().name())
                .param("needsReview", f.needsReview())
                .param("updatedBy", updatedBy)
                .param("updatedAt", ts(f.updatedAt()))
                .param("id", f.fieldId())
                .update();
    }

    @Override
    public List<EventDefinition> events(Set<DefinitionStatus> statuses) {
        return jdbc.sql(
                        EVENT_SELECT
                                + " where e.status in (:statuses)"
                                + " order by coalesce(e.display_name, e.event_name), e.event_name")
                .param("statuses", statuses.stream().map(Enum::name).toList())
                .query(this::event)
                .list();
    }

    @Override
    public Optional<EventDefinition> findEvent(String eventName) {
        return jdbc.sql(EVENT_SELECT + " where e.event_name = :name")
                .param("name", eventName)
                .query(this::event)
                .optional();
    }

    @Override
    public Optional<EventDefinition> lockEvent(String eventName) {
        return jdbc.sql(EVENT_SELECT + " where e.event_name = :name for update of e")
                .param("name", eventName)
                .query(this::event)
                .optional();
    }

    @Override
    public void insert(EventDefinition e, Instant createdAt) {
        jdbc.sql(
                        "insert into event_definition (event_name, display_name, description, status, needs_review,"
                                + " created_at, updated_at) values (:name, :displayName, :description, :status,"
                                + " :needsReview, :createdAt, :createdAt)")
                .param("name", e.eventName())
                .param("displayName", e.displayName())
                .param("description", e.description())
                .param("status", e.status().name())
                .param("needsReview", e.needsReview())
                .param("createdAt", ts(createdAt))
                .update();
    }

    @Override
    public void update(EventDefinition e, String updatedBy) {
        jdbc.sql(
                        "update event_definition set display_name = :displayName, description = :description,"
                                + " status = :status, needs_review = :needsReview, updated_by = :updatedBy,"
                                + " updated_at = :updatedAt where event_name = :name")
                .param("displayName", e.displayName())
                .param("description", e.description())
                .param("status", e.status().name())
                .param("needsReview", e.needsReview())
                .param("updatedBy", updatedBy)
                .param("updatedAt", ts(e.updatedAt()))
                .param("name", e.eventName())
                .update();
    }

    @Override
    public Map<String, Integer> activePropertyCounts() {
        Map<String, Integer> out = new LinkedHashMap<>();
        jdbc.sql(
                        "select event_name, count(*) as n from field_definition"
                                + " where scope = 'EVENT' and status = 'ACTIVE' group by event_name")
                .query(rs -> {
                    out.put(rs.getString("event_name"), rs.getInt("n"));
                });
        return out;
    }

    @Override
    public Map<String, Integer> eventCounts(Collection<String> eventNames, Instant since) {
        Map<String, Integer> out = new LinkedHashMap<>();
        if (eventNames.isEmpty()) {
            return out;
        }
        jdbc.sql(
                        "select name, count(*) as n from event"
                                + " where name in (:names) and occurred_at >= :since group by name")
                .param("names", List.copyOf(eventNames))
                .param("since", ts(since))
                .query(rs -> {
                    out.put(rs.getString("name"), rs.getInt("n"));
                });
        return out;
    }

    @Override
    public List<JourneyDoc> activeJourneys() {
        return jdbc.sql(
                        "select d.settings::text as settings, d.nodes::text as nodes from journey j"
                                + " join journey_definition d"
                                + " on d.journey_id = j.journey_id and d.version = j.latest_version"
                                + " where j.status = 'ACTIVE' and j.deleted_at is null")
                .query((rs, n) -> new JourneyDoc(
                        json.readValue(rs.getString("settings"), MAP),
                        json.readValue(rs.getString("nodes"), MAPS)))
                .list();
    }

    @Override
    public List<String> audienceNamesUsingField(String fieldId) {
        return audienceNamesByField().getOrDefault(fieldId, List.of());
    }

    @Override
    public List<String> audienceNamesUsingEvent(String eventName) {
        return audienceNamesByEvent().getOrDefault(eventName, List.of());
    }

    @Override
    public Map<String, List<String>> audienceNamesByField() {
        return namesByKey("cross join lateral unnest(v.depends_on_fields) as r(key)", "r.key");
    }

    @Override
    public Map<String, List<String>> audienceNamesByEvent() {
        // 只有行為條件有 event 鍵
        return namesByKey(
                "cross join lateral jsonb_path_query(v.definition, 'strict $.**.event') as r(key)", "r.key #>> '{}'");
    }

    @Override
    public List<JourneyPin> journeyPinsUsingField(String fieldId, int limit) {
        return jdbc.sql(JOURNEY_PINS_USING_FIELD)
                .param("fieldId", fieldId)
                .param("running", Arrays.stream(EnrollmentStatus.values())
                        .filter(s -> !s.isTerminal())
                        .map(Enum::name)
                        .toList())
                .param("limit", limit)
                .query((rs, n) -> new JourneyPin(
                        rs.getString("journey_name"),
                        PinKind.values()[rs.getInt("rank")],
                        rs.getString("audience_name"),
                        rs.getInt("version")))
                .list();
    }

    @Override
    public boolean hasActiveOptOutRule(String fieldId) {
        return jdbc.sql("select exists(select 1 from suppression_rule where field_id = :id and status = 'ACTIVE')")
                .param("id", fieldId)
                .query(Boolean.class)
                .single();
    }

    @Override
    public void lockAudienceWrites() {
        jdbc.sql(JdbcAudienceStore.WRITE_LOCK).query((rs, n) -> n).list();
    }

    /** 未刪除受眾的最新版本：鍵 → 受眾名稱（每個受眾一次）。 */
    private Map<String, List<String>> namesByKey(String join, String key) {
        Map<String, List<String>> out = new LinkedHashMap<>();
        jdbc.sql(
                        "select distinct " + key + " as ref, a.name, a.segment_id from audience a"
                                + " join audience_version v on v.segment_id = a.segment_id"
                                + " and v.version = a.latest_version " + join
                                + " where a.deleted_at is null order by a.name, a.segment_id")
                .query(rs -> {
                    out.computeIfAbsent(rs.getString("ref"), k -> new ArrayList<>()).add(rs.getString("name"));
                });
        return out;
    }

    @Override
    public List<String> recentValues(String eventName, String key, int sample) {
        String source = eventName == null
                ? "select attributes as doc from profile order by updated_at desc limit :sample"
                : "select properties as doc from event where name = :eventName"
                        + " order by occurred_at desc limit :sample";
        var spec = jdbc.sql(
                        "select (doc -> cast(:key as text))::text from (" + source + ") recent"
                                + " where doc -> cast(:key as text) is not null")
                .param("key", key)
                .param("sample", sample);
        if (eventName != null) {
            spec = spec.param("eventName", eventName);
        }
        return spec.query(String.class).list();
    }

    @Override
    @Transactional
    public int register(List<NewObservation> observations, Instant now, int pendingCap) {
        // 字典表被鎖住時不讓背景執行緒一直卡著；逾時後下一輪再試
        jdbc.sql("select set_config('lock_timeout', '5s', true)").query(String.class).single();
        jdbc.sql("select pg_advisory_xact_lock(hashtext('cdp.field.register'))").query((rs, n) -> n).list();

        List<Map<String, Object>> events = new ArrayList<>();
        List<Map<String, Object>> fields = new ArrayList<>();
        for (NewObservation o : observations) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("event_name", o.observation().eventName());
            if (o.observation().key().isEmpty()) {
                events.add(row);
            } else {
                row.put("field_id", o.fieldId());
                row.put("scope", o.observation().eventName().isEmpty() ? "PROFILE" : "EVENT");
                row.put("key", o.observation().key());
                row.put("data_type", o.observation().dataType().name());
                fields.add(row);
            }
        }
        int room = Math.max(0, pendingCap - jdbc.sql(PENDING_COUNT).query(Integer.class).single());
        int dropped = 0;
        if (!events.isEmpty()) {
            int inserted = registerEvents(json.writeValueAsString(events), now, room);
            room -= inserted;
            dropped += missing(
                    "select count(*) from jsonb_to_recordset(cast(:rows as jsonb)) as s(event_name text)"
                            + " where not exists (select 1 from event_definition d where d.event_name = s.event_name)",
                    json.writeValueAsString(events));
        }
        if (!fields.isEmpty()) {
            String rows = json.writeValueAsString(fields);
            registerFields(rows, now, room);
            dropped += missing(
                    "select count(*) from jsonb_to_recordset(cast(:rows as jsonb))"
                            + " as s(scope text, event_name text, key text) where not exists (select 1 from"
                            + " field_definition f where f.scope = s.scope and f.event_name = s.event_name"
                            + " and f.key = s.key)",
                    rows);
        }
        return dropped;
    }

    private int registerEvents(String rows, Instant now, int room) {
        jdbc.sql(
                        "update event_definition d set first_seen_at = coalesce(d.first_seen_at, cast(:now as timestamptz)),"
                                + " last_seen_at = cast(:now as timestamptz) from jsonb_to_recordset(cast(:rows as jsonb))"
                                + " as s(event_name text) where d.event_name = s.event_name")
                .param("rows", rows)
                .param("now", ts(now))
                .update();
        return jdbc.sql(
                        "insert into event_definition (event_name, status, first_seen_at, last_seen_at, created_at,"
                                + " updated_at) select s.event_name, 'PENDING', cast(:now as timestamptz), cast(:now as timestamptz), cast(:now as timestamptz), cast(:now as timestamptz)"
                                + " from jsonb_to_recordset(cast(:rows as jsonb)) as s(event_name text)"
                                + " where not exists (select 1 from event_definition d"
                                + " where d.event_name = s.event_name)"
                                + " order by s.event_name limit :room on conflict do nothing")
                .param("rows", rows)
                .param("now", ts(now))
                .param("room", room)
                .update();
    }

    private void registerFields(String rows, Instant now, int room) {
        String recordset = "jsonb_to_recordset(cast(:rows as jsonb))"
                + " as s(field_id text, scope text, event_name text, key text, data_type text)";
        // 仍是 PENDING 且看到不同型別 → STRING（allowed_values 只有 ENUM 能有值，一併清掉）
        jdbc.sql(
                        "update field_definition f set first_seen_at = coalesce(f.first_seen_at, cast(:now as timestamptz)),"
                                + " last_seen_at = cast(:now as timestamptz),"
                                + " data_type = case when f.status = 'PENDING' and f.data_type <> s.data_type"
                                + " then 'STRING' else f.data_type end,"
                                + " allowed_values = case when f.status = 'PENDING' and f.data_type <> s.data_type"
                                + " then '[]'::jsonb else f.allowed_values end"
                                + " from " + recordset
                                + " where f.scope = s.scope and f.event_name = s.event_name and f.key = s.key")
                .param("rows", rows)
                .param("now", ts(now))
                .update();
        jdbc.sql(
                        "insert into field_definition (field_id, scope, event_name, key, data_type, sensitivity,"
                                + " status, first_seen_at, last_seen_at, created_at, updated_at)"
                                + " select s.field_id, s.scope, s.event_name, s.key, s.data_type, 'PII', 'PENDING',"
                                + " cast(:now as timestamptz), cast(:now as timestamptz), cast(:now as timestamptz), cast(:now as timestamptz) from " + recordset
                                + " where not exists (select 1 from field_definition f where f.scope = s.scope"
                                + " and f.event_name = s.event_name and f.key = s.key)"
                                + " order by s.event_name, s.key limit :room"
                                + " on conflict (scope, event_name, key) do nothing")
                .param("rows", rows)
                .param("now", ts(now))
                .param("room", room)
                .update();
    }

    private int missing(String sql, String rows) {
        return jdbc.sql(sql).param("rows", rows).query(Integer.class).single();
    }

    private FieldDefinition field(ResultSet rs, int n) throws SQLException {
        String eventName = rs.getString("event_name");
        return new FieldDefinition(
                rs.getString("field_id"),
                FieldScope.valueOf(rs.getString("scope")),
                eventName.isEmpty() ? null : eventName,
                rs.getString("key"),
                rs.getString("display_name"),
                DataType.valueOf(rs.getString("data_type")),
                Sensitivity.valueOf(rs.getString("sensitivity")),
                json.readValue(rs.getString("allowed_values"), STRINGS),
                rs.getString("description"),
                DefinitionStatus.valueOf(rs.getString("status")),
                rs.getBoolean("needs_review"),
                instant(rs, "first_seen_at"),
                instant(rs, "last_seen_at"),
                userRef(rs),
                instant(rs, "updated_at"));
    }

    private EventDefinition event(ResultSet rs, int n) throws SQLException {
        return new EventDefinition(
                rs.getString("event_name"),
                rs.getString("display_name"),
                rs.getString("description"),
                DefinitionStatus.valueOf(rs.getString("status")),
                rs.getBoolean("needs_review"),
                instant(rs, "first_seen_at"),
                instant(rs, "last_seen_at"),
                userRef(rs),
                instant(rs, "updated_at"));
    }

    private static UserRef userRef(ResultSet rs) throws SQLException {
        String id = rs.getString("updated_by");
        return id == null ? null : new UserRef(id, rs.getString("updated_by_name"));
    }

    private static OffsetDateTime ts(Instant instant) {
        return instant == null ? null : OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }
}
