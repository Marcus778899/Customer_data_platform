package com.cdp.acceptance.membercheckjitfix;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.sql.*;
import java.time.Instant;
import java.util.*;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import com.cdp.acceptance.engine.EngineTestSupport;
import com.cdp.audience.AudienceSqlCompiler;
import com.cdp.audience.Definition;
import com.cdp.persistence.JdbcAudienceStore;
import com.zaxxer.hikari.HikariDataSource;

import tools.jackson.databind.json.JsonMapper;

@SpringBootTest
@ActiveProfiles("test")
@Import(EngineTestSupport.class)
class MemberCheckJitAcceptanceTest {

    @Autowired HikariDataSource pool;
    @Autowired JdbcClient jdbc;
    @Autowired AudienceSqlCompiler compiler;
    @Autowired JsonMapper json;

    @Test
    void pooledConnections_keepJitOff_afterCommitRollbackAndTimeout() throws SQLException {
        var pids = new HashSet<String>();
        for (int round = 0; round < 2; round++) {
            List<Connection> held = new ArrayList<>();
            for (int i = 0; i < 5; i++) held.add(pool.getConnection());
            for (Connection c : held) {
                try (c; Statement st = c.createStatement()) {
                    assertThat(pids.add(query(c, "select pg_backend_pid()"))).isTrue(); // 第二輪要全是重建的連線
                    assertThat(query(c, "show jit")).isEqualTo("off");
                    c.setAutoCommit(false);
                    st.execute("select 1");
                    c.commit();
                    st.execute("set local statement_timeout = 1");
                    assertThatThrownBy(() -> st.execute("select count(*) from generate_series(1, 100000000)"))
                            .hasMessageContaining("statement timeout");
                    c.rollback();
                    assertThat(query(c, "show jit")).isEqualTo("off");
                }
            }
            pool.getHikariPoolMXBean().softEvictConnections();
        }
    }

    @Test
    void connectionOutsidePool_keepsDatabaseDefault() throws SQLException {
        try (var c = DriverManager.getConnection(pool.getJdbcUrl(), pool.getUsername(), pool.getPassword())) {
            assertThat(query(c, "show jit")).isEqualTo("on");
        }
    }

    @Test
    @Transactional
    void memberStatement_with50Leaves_isPlannedWithoutJit() {
        var leaf = new Definition.Behavior("order", "COUNT", "GTE", json.readTree("1"), null, null, null);
        var tree = new Definition.Group("AND", Collections.nCopies(50, leaf));
        var members = compiler.memberSql(new Definition(tree, List.of()), Map.of(), Instant.now());
        // 攔下 JdbcAudienceStore 實際組出的單人判斷語句，不在測試裡另抄一份
        JdbcClient recorder = mock(JdbcClient.class, RETURNS_DEEP_STUBS);
        catchThrowable(() -> new JdbcAudienceStore(recorder, json).matches(members, "nobody")); // 假的回傳值不重要
        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        verify(recorder).sql(sql.capture());

        // 空資料庫估價太低、本來就不會 JIT；門檻降到 0，只剩 jit 設定能擋，拿掉設定這個測試才會失敗
        jdbc.sql("set local jit_above_cost = 0").update();
        var explain = jdbc.sql("explain (format json) " + sql.getValue())
                .params(members.params())
                .param("member_id", "nobody");
        assertThat(explain.query(String.class).single()).doesNotContain("\"JIT\"");
        jdbc.sql("set local jit = on").update(); // 對照：開著就會編譯，上一行不是空過
        assertThat(jdbc.sql("select pg_jit_available()").query(Boolean.class).single()).isTrue();
        assertThat(explain.query(String.class).single()).contains("\"JIT\"");
    }

    private static String query(Connection c, String sql) throws SQLException {
        try (Statement st = c.createStatement(); ResultSet rs = st.executeQuery(sql)) {
            rs.next();
            return rs.getString(1);
        }
    }
}
