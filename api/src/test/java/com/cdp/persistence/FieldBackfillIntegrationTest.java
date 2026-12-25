package com.cdp.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.postgresql.PostgreSQLContainer;

/** V16 回填（fields.md §5）：需要先停在 V15 放資料，所以不用 {@link PgTestDb}。 */
class FieldBackfillIntegrationTest {

    @Test
    void draftWithBlankEventName_doesNotCreateProfileFields() {
        try (PostgreSQLContainer pg = new PostgreSQLContainer("postgres:18-alpine")) {
            pg.start();
            JdbcClient jdbc = JdbcClient.create(
                    new DriverManagerDataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword()));
            migrate(pg, "15");
            // 畫布新增事件節點時 event_name 預設是空字串
            String draft = """
                    {"name":"d","settings":{},"entry_node":"src","nodes":[
                     {"id":"src","type":"EventSourceNode","config":{"event_name":"",
                       "event_filter":{"type":"attribute","field":"properties.amount","operator":"IS_NOT_NULL"}},
                      "outputs":{"next":"if"}},
                     {"id":"if","type":"ConditionNode","config":{"condition":{"op":"AND","children":[
                       {"type":"attribute","field":"trigger.properties.cart_id","operator":"IS_NOT_NULL"},
                       {"type":"attribute","field":"vip_level","operator":"IS_NOT_NULL"}]}},
                      "outputs":{}}]}
                    """;
            jdbc.sql("insert into journey (journey_id, status, latest_version, draft, draft_revision, created_at,"
                            + " updated_at) values ('j1', 'DRAFT', null, ?::jsonb, 1, now(), now())")
                    .param(draft)
                    .update();

            migrate(pg, "16");

            // vip_level 是真正的客戶屬性，證明回填有跑到這份草稿
            assertThat(jdbc.sql("select key from field_definition where scope = 'PROFILE' order by key")
                            .query(String.class)
                            .list())
                    .containsExactly("name", "vip_level");
        }
    }

    private static void migrate(PostgreSQLContainer pg, String target) {
        Flyway.configure()
                .dataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword())
                .target(target)
                .load()
                .migrate();
    }
}
