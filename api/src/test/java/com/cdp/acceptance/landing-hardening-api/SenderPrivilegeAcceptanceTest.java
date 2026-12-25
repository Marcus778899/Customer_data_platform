package com.cdp.acceptance.landinghardeningapi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** 契約 landing.md §5（#365）：送件帳號不能建暫存表；原有的送件與查結果功能不變。 */
class SenderPrivilegeAcceptanceTest extends HardeningBase {

    @Test
    void sender_cannotCreateTemporaryTables() throws Exception {
        String sender = createSender();
        try (Connection c = connect(sender);
                Statement st = c.createStatement()) {
            for (String sql : List.of(
                    "create temp table t_a (a int)",
                    "create temporary table t_b (a int)",
                    "select 1 as a into temp t_c",
                    "create temp table t_d as select 1 as a")) {
                assertThatThrownBy(() -> st.execute(sql))
                        .as(sql)
                        .isInstanceOf(SQLException.class)
                        .hasMessageContaining("permission denied");
            }
            // 切成群組角色也一樣
            st.execute("set role cdp_landing_sender");
            assertThatThrownBy(() -> st.execute("create temp table t_e (a int)"))
                    .isInstanceOf(SQLException.class)
                    .hasMessageContaining("permission denied");
        }
    }

    @Test
    void sender_stillSubmitsAndReadsResults() throws Exception {
        String sender = createSender();
        Map<String, Object> row = profileColumns();
        insert(sender, "profile_upsert", row);
        try (Connection c = connect(sender);
                Statement st = c.createStatement()) {
            String status = await("profile row applied", () -> {
                try (ResultSet rs = st.executeQuery("select status from landing.profile_upsert_result")) {
                    rs.next();
                    String s = rs.getString(1);
                    return "PENDING".equals(s) ? null : s;
                } catch (SQLException e) {
                    throw new IllegalStateException(e);
                }
            });
            assertThat(status).isEqualTo("APPLIED");
            try (ResultSet rs = st.executeQuery("select kind, applied, complete from landing.batch_summary")) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getLong("applied")).isEqualTo(1);
                assertThat(rs.getBoolean("complete")).isTrue();
            }
        }
    }
}
