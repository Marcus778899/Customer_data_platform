package com.cdp.acceptance.audiencecoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import org.junit.jupiter.api.Test;

/** spec 07 §12「V17」：表、欄位、索引、軟刪除、版本只新增。 */
class V17SchemaAcceptanceTest extends AudienceBase {

    /** 欄位名 → udt_name（PostgreSQL information_schema.columns）。 */
    private Map<String, String> columns(String table) {
        return jdbc.queryForList(
                        "select column_name, udt_name from information_schema.columns"
                                + " where table_schema = 'public' and table_name = ?", table)
                .stream()
                .collect(Collectors.toMap(r -> (String) r.get("column_name"), r -> (String) r.get("udt_name")));
    }

    private String index(String name) {
        List<String> found = jdbc.queryForList(
                "select indexdef from pg_indexes where schemaname = 'public' and indexname = ?", String.class, name);
        assertThat(found).as("index %s", name).hasSize(1);
        return found.get(0);
    }

    @Test
    void tablesAndIndexes() {
        assertThat(count("select count(*) from flyway_schema_history where version = '17' and success")).isEqualTo(1);
        assertThat(columns("audience")).containsAllEntriesOf(Map.of(
                "segment_id", "text", "name", "text", "description", "text", "latest_version", "int4",
                "created_by", "text", "created_at", "timestamptz", "updated_by", "text",
                "updated_at", "timestamptz", "deleted_at", "timestamptz", "deleted_by", "text"));
        assertThat(columns("audience_version")).containsAllEntriesOf(Map.of(
                "segment_id", "text", "version", "int4", "definition", "jsonb", "depends_on_segments", "_text",
                "depends_on_fields", "_text", "created_by", "text", "created_at", "timestamptz"));

        assertThat(jdbc.queryForList(
                "select indexdef from pg_indexes where tablename = 'audience'", String.class))
                .anyMatch(d -> d.startsWith("CREATE UNIQUE INDEX") && d.endsWith("(segment_id)"));
        assertThat(jdbc.queryForList(
                "select indexdef from pg_indexes where tablename = 'audience_version'", String.class))
                .anyMatch(d -> d.startsWith("CREATE UNIQUE INDEX") && d.endsWith("(segment_id, version)"));
        assertThat(index("uq_audience_name"))
                .startsWith("CREATE UNIQUE INDEX").contains("btrim(name)").contains("WHERE (deleted_at IS NULL)");
        assertThat(index("ix_audience_list")).contains("(updated_at DESC, segment_id DESC)");
        assertThat(index("ix_event_profile_name_time"))
                .contains("ON public.event ")
                .contains("identity ->> 'profile_id'::text")
                .contains("name, occurred_at DESC");
    }

    @Test
    void versionsAreAppendOnly_deleteIsSoft() throws Exception {
        String base = createId(def(attr("city", "IS_NOT_NULL")));
        String id = createId(def(and(attr("city", "EQ", "a"), segment(base, true))));
        String cityFieldId = jdbc.queryForObject(
                "select field_id from field_definition where scope = 'PROFILE' and key = 'city'", String.class);
        String sql = "select definition::text || depends_on_segments::text || depends_on_fields::text"
                + " from audience_version where segment_id = ? and version = 1";
        String v1 = jdbc.queryForObject(sql, String.class, id);
        assertThat(count("select count(*) from audience_version where segment_id = ? and ? = any(depends_on_segments)"
                + " and ? = any(depends_on_fields)", id, base, cityFieldId)).isEqualTo(1);

        redefine(id, def(attr("age", "GT", 1)));
        assertThat(count("select count(*) from audience_version where segment_id = ?", id)).isEqualTo(2);
        assertThat(jdbc.queryForObject(sql, String.class, id)).isEqualTo(v1);
        assertThat(count("select latest_version from audience where segment_id = ?", id)).isEqualTo(2);

        assertThat(key("DELETE", "/api/v1/audiences/" + id, null).status()).isEqualTo(204);
        assertThat(count("select count(*) from audience where segment_id = ? and deleted_at is not null"
                + " and deleted_by is null", id)).isEqualTo(1);
        assertThat(count("select count(*) from audience_version where segment_id = ?", id)).isEqualTo(2);
    }
}
