package com.cdp.acceptance.landinghardeningapi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.Map;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * spec 07 §12「V15」：含既有資料（含超大列、控制字元 batch_id、既有送件帳號）的 V14 資料庫可升級到 V15。
 * 獨立容器、直接用 Flyway；目標固定 15。
 */
class UpgradeToV15AcceptanceTest {

    private static final int KB = 1024;

    private PostgreSQLContainer pg;
    private JdbcTemplate jdbc;

    @BeforeEach
    void start() {
        pg = new PostgreSQLContainer("postgres:18-alpine");
        pg.start();
        jdbc = new JdbcTemplate(new DriverManagerDataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword()));
        migrate("14");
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
        migrate("15");
        assertThat(jdbc.queryForObject(
                        "select count(*) from flyway_schema_history where version = '15' and success", Integer.class))
                .isEqualTo(1);
    }

    private static String bigObject(int bytes) {
        return "{\"k\": \"" + "x".repeat(bytes) + "\"}";
    }

    private static String bigArray(int bytes) {
        return "[\"" + "x".repeat(bytes) + "\"]";
    }

    private static final String IDS = "[{\"type\": \"EMAIL\", \"value\": \"a@example.com\"}]";

    private void profile(String batch, String identifiers, String attributes, String payload) {
        jdbc.update(
                "insert into landing.profile_upsert (batch_id, source_id, identifiers, attributes, source_payload)"
                        + " values (?, 'etl_old', ?::jsonb, ?::jsonb, ?::jsonb)",
                batch, identifiers, attributes, payload);
    }

    private void event(String batch, String key, String name, String identifiers, String properties, String payload) {
        jdbc.update(
                "insert into landing.event_import (batch_id, source_id, external_key, name, occurred_at, identifiers,"
                        + " properties, source_payload) values (?, 'etl_old', ?, ?, now(), ?::jsonb, ?::jsonb, ?::jsonb)",
                batch, key, name, identifiers, properties, payload);
    }

    private Map<String, Object> row(String table, String batch) {
        String extra = "event_import".equals(table)
                ? "external_key, name, properties::text as content,"
                : "attributes::text as content,";
        return jdbc.queryForMap(
                "select status, reason, errors::text as errors, processed_at, " + extra
                        + " identifiers::text as identifiers, source_payload::text as source_payload"
                        + " from landing." + table + " where batch_id = ?",
                batch);
    }

    private void assertRejected(Map<String, Object> r, String field) {
        assertThat(r.get("status")).as(field).isEqualTo("REJECTED");
        assertThat(r.get("reason")).isEqualTo("VALIDATION_FAILED");
        assertThat((String) r.get("errors")).contains("\"field\"").contains("\"message\"").contains(field);
        assertThat(r.get("processed_at")).isNotNull();
    }

    @Test
    void oversizedPendingRows_areRejected_andContentIsCleared_othersUntouched() {
        profile("p-ids", bigArray(40 * KB), null, null);
        profile("p-attr", IDS, bigObject(70 * KB), null);
        profile("p-payload", IDS, null, bigObject(300 * KB));
        profile("p-ok", IDS, "{\"tier\": \"gold\"}", "{\"raw\": 1}");
        // 剛好在上限內的列不受影響
        profile("p-limit", IDS, "{\"k\": \"" + "x".repeat(64 * KB - 9) + "\"}", null);
        event("e-ids", "k1", "n", bigArray(40 * KB), null, null);
        event("e-props", "k2", "n", IDS, bigObject(70 * KB), null);
        event("e-payload", "k3", "n", IDS, null, bigObject(300 * KB));
        String longKey = "K".repeat(5000);
        String longName = "名".repeat(1000);
        event("e-key", longKey, "n", IDS, null, null);
        event("e-name", "k4", longName, IDS, null, null);
        event("e-ok", "k5", "n", IDS, "{\"amount\": 1}", null);

        upgrade();

        assertRejected(row("profile_upsert", "p-ids"), "identifiers");
        assertThat(row("profile_upsert", "p-ids").get("identifiers")).isEqualTo("[]");
        assertRejected(row("profile_upsert", "p-attr"), "attributes");
        assertThat(row("profile_upsert", "p-attr").get("content")).isNull();
        assertRejected(row("profile_upsert", "p-payload"), "source_payload");
        assertThat(row("profile_upsert", "p-payload").get("source_payload")).isNull();

        assertRejected(row("event_import", "e-ids"), "identifiers");
        assertThat(row("event_import", "e-ids").get("identifiers")).isEqualTo("[]");
        assertRejected(row("event_import", "e-props"), "properties");
        assertThat(row("event_import", "e-props").get("content")).isNull();
        assertRejected(row("event_import", "e-payload"), "source_payload");
        assertThat(row("event_import", "e-payload").get("source_payload")).isNull();
        assertRejected(row("event_import", "e-key"), "external_key");
        assertTruncated((String) row("event_import", "e-key").get("external_key"), longKey);
        assertRejected(row("event_import", "e-name"), "name");
        assertTruncated((String) row("event_import", "e-name").get("name"), longName);

        for (String[] t : new String[][] {{"profile_upsert", "p-ok"}, {"profile_upsert", "p-limit"}, {"event_import", "e-ok"}}) {
            Map<String, Object> r = row(t[0], t[1]);
            assertThat(r.get("status")).as(t[1]).isEqualTo("PENDING");
            assertThat(r.get("errors")).isNull();
            assertThat((String) r.get("identifiers")).contains("a@example.com");
            assertThat(r.get("content")).isNotNull();
        }
        assertThat(row("profile_upsert", "p-ok").get("source_payload")).isEqualTo("{\"raw\": 1}");

        // 之後更新任何既有列都不會被新的 CHECK 擋
        jdbc.update("update landing.profile_upsert set attempts = attempts");
        jdbc.update("update landing.event_import set attempts = attempts");
    }

    private static void assertTruncated(String after, String before) {
        assertThat(after).isNotEmpty();
        assertThat(after.getBytes(java.nio.charset.StandardCharsets.UTF_8).length).isLessThanOrEqualTo(KB);
        assertThat(before).startsWith(after);
    }

    @Test
    void oversizedFinishedRows_keepTheirResult_andContentIsCleared() {
        jdbc.update(
                "insert into landing.profile_upsert (batch_id, source_id, identifiers, source_payload, status,"
                        + " profile_id, processed_at) values ('p-done', 'etl_old', ?::jsonb, ?::jsonb, 'APPLIED',"
                        + " 'p1', now() - interval '1 day')",
                IDS, bigObject(300 * KB));
        jdbc.update(
                "insert into landing.event_import (batch_id, source_id, external_key, name, occurred_at, identifiers,"
                        + " properties, status, event_id, processed_at) values ('e-done', 'etl_old', 'k', 'n', now(),"
                        + " ?::jsonb, ?::jsonb, 'DUPLICATE', 'ev1', now() - interval '1 day')",
                IDS, bigObject(70 * KB));
        Object profileAt = row("profile_upsert", "p-done").get("processed_at");
        Object eventAt = row("event_import", "e-done").get("processed_at");

        upgrade();

        Map<String, Object> p = row("profile_upsert", "p-done");
        assertThat(p.get("status")).isEqualTo("APPLIED");
        assertThat(p.get("processed_at")).isEqualTo(profileAt);
        assertThat(p.get("source_payload")).isNull();
        Map<String, Object> e = row("event_import", "e-done");
        assertThat(e.get("status")).isEqualTo("DUPLICATE");
        assertThat(e.get("processed_at")).isEqualTo(eventAt);
        assertThat(e.get("content")).isNull();
    }

    @Test
    void controlCharactersInExistingBatchIds_becomeQuestionMarks() {
        profile("p\r\nFAKE", IDS, null, null);
        event("e\tx\ny", "k", "n", IDS, null, null);
        profile("big\n1", bigArray(40 * KB), null, null);

        upgrade();

        assertThat(row("profile_upsert", "p??FAKE").get("status")).isEqualTo("PENDING");
        assertThat(row("event_import", "e?x?y").get("status")).isEqualTo("PENDING");
        assertRejected(row("profile_upsert", "big?1"), "identifiers");
    }

    @Test
    void existingSender_losesTemporaryTables_butCanStillSubmit() throws SQLException {
        jdbc.execute("CREATE ROLE etl_existing LOGIN PASSWORD 'pw-existing' IN ROLE cdp_landing_sender");
        try (Connection c = DriverManager.getConnection(pg.getJdbcUrl(), "etl_existing", "pw-existing");
                Statement st = c.createStatement()) {
            st.execute("create temp table before_upgrade (a int)");
        }

        upgrade();

        try (Connection c = DriverManager.getConnection(pg.getJdbcUrl(), "etl_existing", "pw-existing");
                Statement st = c.createStatement()) {
            assertThatThrownBy(() -> st.execute("create temp table after_upgrade (a int)"))
                    .isInstanceOf(SQLException.class)
                    .hasMessageContaining("permission denied");
            st.execute("insert into landing.profile_upsert (batch_id, identifiers) values ('b', '[]')");
        }
        // 資料庫擁有者不受影響
        jdbc.execute("create temp table owner_tmp (a int)");
    }
}
