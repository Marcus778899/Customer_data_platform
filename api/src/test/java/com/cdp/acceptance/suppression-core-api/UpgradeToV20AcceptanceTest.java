package com.cdp.acceptance.suppressioncoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.postgresql.PostgreSQLContainer;

/** spec 07 §12「V20」：既有發送節點的 message_type 鍵移除，其他內容不動。獨立容器、直接用 Flyway。 */
class UpgradeToV20AcceptanceTest {

    private PostgreSQLContainer pg;
    private JdbcTemplate jdbc;

    @BeforeEach
    void start() {
        pg = new PostgreSQLContainer("postgres:18-alpine");
        pg.start();
        jdbc = new JdbcTemplate(new DriverManagerDataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword()));
        migrate("19");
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

    private static String nodes(String sendConfig) {
        return "[{\"id\":\"start\",\"type\":\"StartNode\",\"config\":{},\"outputs\":{\"next\":\"send\"}},"
                + "{\"id\":\"send\",\"type\":\"SendMessageNode\",\"config\":{" + sendConfig
                + "},\"outputs\":{\"sent\":\"end\"}},"
                + "{\"id\":\"end\",\"type\":\"EndNode\",\"config\":{},\"outputs\":{}}]";
    }

    @Test
    void messageTypeKeyIsRemovedFromVersionsAndDrafts() {
        String with = "\"template_id\":\"t1\",\"message_type\":\"TRANSACTIONAL\",\"channel_id\":\"c1\"";
        String without = "\"template_id\":\"t1\",\"channel_id\":\"c1\"";
        jdbc.update(
                "insert into journey_definition (journey_id, version, name, status, settings, entry_node, nodes,"
                        + " created_at, published_at) values ('j1', 1, 'j', 'ACTIVE', '{}'::jsonb, 'start',"
                        + " ?::jsonb, now(), now())",
                nodes(with));
        jdbc.update(
                "insert into journey (journey_id, status, latest_version, draft, draft_revision, created_at,"
                        + " updated_at) values ('j1', 'ACTIVE', 1, ?::jsonb, 1, now(), now())",
                "{\"name\":\"j\",\"settings\":{},\"entry_node\":\"start\",\"nodes\":" + nodes(with) + "}");
        jdbc.update(
                "insert into journey (journey_id, status, draft, draft_revision, created_at, updated_at)"
                        + " values ('j2', 'DRAFT', null, 0, now(), now())");
        jdbc.update("insert into journey_review (review_id, journey_id, action, status, submitted_at)"
                + " values ('r1', 'j1', 'PUBLISH', 'APPROVED', now())");

        migrate("20");

        assertThat(jdbc.queryForObject(
                        "select nodes = ?::jsonb from journey_definition where journey_id = 'j1'",
                        Boolean.class,
                        nodes(without)))
                .isTrue();
        assertThat(jdbc.queryForObject(
                        "select draft = ?::jsonb from journey where journey_id = 'j1'",
                        Boolean.class,
                        "{\"name\":\"j\",\"settings\":{},\"entry_node\":\"start\",\"nodes\":" + nodes(without) + "}"))
                .isTrue();
        assertThat(jdbc.queryForObject("select draft is null from journey where journey_id = 'j2'", Boolean.class))
                .isTrue();
        assertThat(jdbc.queryForObject(
                        "select transactional_nodes::text from journey_review where review_id = 'r1'",
                        String.class))
                .isEqualTo("[]");
    }
}
