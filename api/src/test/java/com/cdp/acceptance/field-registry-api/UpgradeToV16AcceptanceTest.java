package com.cdp.acceptance.fieldregistryapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.postgresql.PostgreSQLContainer;

/** fields.md §5、spec 07 §12「V16」：含既有旅程與客戶資料的 V15 資料庫升級到 V16。獨立容器、直接用 Flyway。 */
class UpgradeToV16AcceptanceTest {

    private PostgreSQLContainer pg;
    private JdbcTemplate jdbc;

    @BeforeEach
    void start() {
        pg = new PostgreSQLContainer("postgres:18-alpine");
        pg.start();
        jdbc = new JdbcTemplate(new DriverManagerDataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword()));
        migrate("15");
    }

    @AfterEach
    void stop() {
        pg.stop();
    }

    private void migrate(String target) {
        Flyway.configure()
                .dataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword())
                .locations("classpath:db/migration")
                .target(target)
                .load()
                .migrate();
    }

    private void upgrade() {
        migrate("16");
        assertThat(jdbc.queryForObject(
                        "select count(*) from flyway_schema_history where version = '16' and success", Integer.class))
                .isEqualTo(1);
    }

    private void version(String journeyId, int version, String settings, String nodes) {
        jdbc.update(
                "insert into journey_definition (journey_id, version, name, status, settings, entry_node, nodes,"
                        + " created_at, published_at) values (?, ?, 'j', 'ACTIVE', ?::jsonb, 'start', ?::jsonb,"
                        + " now(), now())",
                journeyId, version, settings, nodes);
    }

    private void journey(String id, String status, Integer latest, String draft, boolean deleted) {
        jdbc.update(
                "insert into journey (journey_id, status, latest_version, draft, draft_revision, created_at,"
                        + " updated_at, deleted_at, deleted_by) values (?, ?, ?, ?::jsonb, 1, now(), now(),"
                        + (deleted ? " now(), 'u1')" : " null, null)"),
                id, status, latest, draft);
    }

    private static String source(String event, String filter) {
        return "[{\"id\":\"start\",\"type\":\"StartNode\",\"config\":{},\"outputs\":{\"next\":\"src\"}},"
                + "{\"id\":\"src\",\"type\":\"EventSourceNode\",\"config\":{\"event_name\":\"" + event + "\""
                + (filter == null ? "" : ",\"event_filter\":" + filter)
                + "},\"outputs\":{\"next\":\"end\"}},"
                + "{\"id\":\"end\",\"type\":\"EndNode\",\"config\":{},\"outputs\":{}}]";
    }

    private static String leaf(String field) {
        return "{\"type\":\"attribute\",\"field\":\"" + field + "\",\"operator\":\"IS_NOT_NULL\"}";
    }

    private void event(String id, String name, String properties) {
        jdbc.update(
                "insert into event (event_id, source_type, name, occurred_at, received_at, identity, properties)"
                        + " values (?, 'CUSTOMER_BEHAVIOR', ?, now(), now(), '{\"profile_id\":\"p1\"}'::jsonb,"
                        + " ?::jsonb)",
                id, name, properties);
    }

    private Map<String, Object> eventDef(String name) {
        return jdbc.queryForMap(
                "select status, needs_review, display_name from event_definition where event_name = ?", name);
    }

    private Map<String, Object> field(String scope, String eventName, String key) {
        return jdbc.queryForMap(
                "select status, needs_review, display_name, data_type, sensitivity from field_definition"
                        + " where scope = ? and event_name = ? and key = ?",
                scope, eventName, key);
    }

    private void assertInUse(Map<String, Object> f, String display, String type) {
        assertThat(f.get("status")).isEqualTo("ACTIVE");
        assertThat(f.get("needs_review")).isEqualTo(true);
        assertThat(f.get("display_name")).isEqualTo(display);
        assertThat(f.get("data_type")).isEqualTo(type);
        assertThat(f.get("sensitivity")).isEqualTo("PII");
    }

    private void assertEventInUse(String name) {
        Map<String, Object> e = eventDef(name);
        assertThat(e.get("status")).as(name).isEqualTo("ACTIVE");
        assertThat(e.get("needs_review")).as(name).isEqualTo(true);
        assertThat(e.get("display_name")).isEqualTo(name);
    }

    @Test
    void definitionsUsedByJourneys_becomeActive_othersPending() {
        String nodesV2 = "[{\"id\":\"start\",\"type\":\"StartNode\",\"config\":{},\"outputs\":{\"next\":\"src\"}},"
                + "{\"id\":\"src\",\"type\":\"EventSourceNode\",\"config\":{\"event_name\":\"cart_add\","
                + "\"event_filter\":{\"op\":\"AND\",\"children\":[" + leaf("properties.amount") + "]}},"
                + "\"outputs\":{\"next\":\"wait\"}},"
                + "{\"id\":\"wait\",\"type\":\"WaitForEventNode\",\"config\":{\"event_name\":\"paid\","
                + "\"timeout\":\"PT1H\",\"event_filter\":" + leaf("properties.method") + "},"
                + "\"outputs\":{\"occurred\":\"if\",\"timeout\":\"end\"}},"
                + "{\"id\":\"if\",\"type\":\"ConditionNode\",\"config\":{\"condition\":{\"op\":\"OR\",\"children\":["
                + leaf("vip_level") + "," + leaf("trigger.properties.cart_id") + "]}},"
                + "\"outputs\":{\"yes\":\"end\",\"no\":\"end\"}},"
                + "{\"id\":\"end\",\"type\":\"EndNode\",\"config\":{},\"outputs\":{}}]";
        String settings = "{\"goal\":{\"goal_id\":\"g\",\"condition\":{\"type\":\"event\",\"event\":\"goal_evt\"}},"
                + "\"global_exit\":{\"conditions\":[{\"type\":\"event\",\"event\":\"unsubscribed\","
                + "\"since\":\"ENROLLMENT\"}," + leaf("blocked") + "],\"on_match\":\"EXITED\"}}";
        version("j1", 1, "{}", source("old_version_evt", null));
        version("j1", 2, settings, nodesV2);
        journey("j1", "ACTIVE", 2, null, false);
        String draft = "{\"name\":\"d\",\"settings\":{},\"entry_node\":\"start\",\"nodes\":"
                + source("draft_evt", leaf("properties.draft_prop")) + "}";
        journey("j2", "DRAFT", null, draft, false);
        journey("j3", "DRAFT", null, draft.replace("draft_evt", "deleted_evt").replace("draft_prop", "gone"), true);

        jdbc.update("insert into profile (profile_id, attributes, created_at, updated_at) values ('p1',"
                + " '{\"name\":\"王小明\",\"vip_level\":3,\"birthday\":\"1990-01-02\",\"email\":\"a@b.co\"}'::jsonb,"
                + " now(), now())");
        event("e1", "cart_add", "{\"amount\": 100, \"sku\": \"A\"}");
        event("e2", "page_view", "{\"url\": \"/\", \"seen\": true}");
        String nodesBefore = jdbc.queryForObject(
                "select nodes::text from journey_definition where journey_id = 'j1' and version = 2", String.class);
        String attributesBefore =
                jdbc.queryForObject("select attributes::text from profile where profile_id = 'p1'", String.class);

        upgrade();

        for (String name : List.of(
                "old_version_evt", "cart_add", "paid", "goal_evt", "unsubscribed", "draft_evt")) {
            assertEventInUse(name);
        }
        assertThat(eventDef("page_view").get("status")).isEqualTo("PENDING");
        assertThat(jdbc.queryForObject(
                        "select count(*) from event_definition where event_name = 'deleted_evt'", Integer.class))
                .isZero();

        assertInUse(field("EVENT", "cart_add", "amount"), "amount", "NUMBER");
        assertInUse(field("EVENT", "cart_add", "cart_id"), "cart_id", "STRING");
        assertInUse(field("EVENT", "paid", "method"), "method", "STRING");
        assertInUse(field("EVENT", "draft_evt", "draft_prop"), "draft_prop", "STRING");
        assertInUse(field("PROFILE", "", "vip_level"), "vip_level", "NUMBER");
        assertInUse(field("PROFILE", "", "blocked"), "blocked", "STRING");

        Map<String, Object> name = field("PROFILE", "", "name");
        assertThat(name.get("status")).isEqualTo("ACTIVE");
        assertThat(name.get("needs_review")).isEqualTo(true);
        assertThat(name.get("display_name")).isEqualTo("姓名");
        assertThat(name.get("data_type")).isEqualTo("STRING");
        assertThat(name.get("sensitivity")).isEqualTo("PUBLIC");

        String[][] pending = {
            {"PROFILE", "", "birthday", "DATE"}, {"PROFILE", "", "email", "STRING"},
            {"EVENT", "cart_add", "sku", "STRING"}, {"EVENT", "page_view", "url", "STRING"},
            {"EVENT", "page_view", "seen", "BOOLEAN"}
        };
        for (String[] p : pending) {
            Map<String, Object> f = field(p[0], p[1], p[2]);
            assertThat(f.get("status")).as(p[2]).isEqualTo("PENDING");
            assertThat(f.get("data_type")).as(p[2]).isEqualTo(p[3]);
            assertThat(f.get("sensitivity")).as(p[2]).isEqualTo("PII");
        }

        assertThat(jdbc.queryForObject(
                        "select nodes::text from journey_definition where journey_id = 'j1' and version = 2",
                        String.class))
                .isEqualTo(nodesBefore);
        assertThat(jdbc.queryForObject("select attributes::text from profile where profile_id = 'p1'", String.class))
                .isEqualTo(attributesBefore);
    }
}
