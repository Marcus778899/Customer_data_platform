package com.cdp.acceptance.landingretryapi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** landing-retry-api 驗收：V14 欄位、預設、CHECK 在 PostgreSQL 實跑；送件帳號碰不到 failures。 */
class FailuresColumnAcceptanceTest extends RetryBase {

    @Test
    void column_isNotNullIntegerDefaultZero_onEventImportOnly() {
        Map<String, Object> c = jdbc.queryForMap(
                "select data_type, is_nullable, column_default from information_schema.columns"
                        + " where table_schema = 'landing' and table_name = 'event_import' and column_name = 'failures'");
        assertThat(c.get("data_type")).isEqualTo("integer");
        assertThat(c.get("is_nullable")).isEqualTo("NO");
        assertThat(String.valueOf(c.get("column_default"))).isEqualTo("0");

        Integer onProfile = jdbc.queryForObject(
                "select count(*) from information_schema.columns where table_schema = 'landing'"
                        + " and table_name = 'profile_upsert' and column_name = 'failures'", Integer.class);
        assertThat(onProfile).as("客戶列沒有等待，不加欄").isZero();
    }

    @Test
    void newRow_hasFailuresZero_andCheckRejectsNegative() throws Exception {
        String sender = createSender();
        long seq = sendEvent(sender, "b", "C-1", "check-" + uniq() + "@example.com");
        assertThat(failures(seq)).isZero();

        assertThatThrownBy(() -> jdbc.update("update landing.event_import set failures = -1 where seq = ?", seq))
                .hasMessageContaining("ck_event_import_failures");
    }

    @Test
    void sender_cannotInsertFailures_andResultViewHasNoFailuresColumn() throws Exception {
        String sender = createSender();

        try (Connection c = connect(sender);
                PreparedStatement ps = c.prepareStatement(
                        "INSERT INTO landing.event_import"
                                + " (batch_id, external_key, name, occurred_at, identifiers, failures)"
                                + " VALUES ('b', 'P-1', 'x', now(), '[]'::jsonb, 0)")) {
            assertThatThrownBy(ps::executeUpdate)
                    .isInstanceOfSatisfying(SQLException.class,
                            e -> assertThat(e.getSQLState()).as(e.getMessage()).isEqualTo("42501"))
                    .hasMessageContaining("permission denied");
        }

        List<String> cols = jdbc.queryForList(
                "select column_name from information_schema.columns where table_schema = 'landing'"
                        + " and table_name = 'event_import_result'", String.class);
        assertThat(cols).isNotEmpty().contains("attempts").doesNotContain("failures");

        try (Connection c = connect(sender);
                PreparedStatement ps = c.prepareStatement("select failures from landing.event_import_result")) {
            assertThatThrownBy(ps::executeQuery).hasMessageContaining("failures");
        }
    }
}
