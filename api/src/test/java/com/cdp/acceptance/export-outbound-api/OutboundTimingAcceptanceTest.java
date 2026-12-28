package com.cdp.acceptance.exportoutboundapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** export.md §6：到期、收回、撤銷、新封鎖對之後開始的查詢生效；交易層級；已開的 cursor 是唯一例外。 */
class OutboundTimingAcceptanceTest extends OutboundBase {

    private static final List<String> VIEWS = List.of("outbound.list", "outbound.list_member");

    /** 一份三人名單放給一個新帳號。 */
    private record Shared(String id, String reader, String u) {}

    private Shared shared() throws Exception {
        String u = uniq();
        String id = listOf("x" + u, "y" + u, "z" + u);
        String reader = createReader();
        share(id, reader);
        return new Shared(id, reader, u);
    }

    private String profileOf(String member) {
        return jdbc.queryForObject(
                "select profile_id from profile_identifier where id_type = 'MEMBER_ID' and id_value = ?",
                String.class, member);
    }

    private static void assertNothingReadable(Connection c) throws SQLException {
        for (String view : VIEWS) {
            assertThat(rows(c, "select * from " + view)).as(view).isEmpty();
        }
    }

    // ---------- 下一個查詢就生效 ----------

    @Test
    void insideAReadCommittedTransaction_suppressionAndUnshare_applyToTheNextQuery() throws Exception {
        Shared s = shared();
        try (Connection c = connect(s.reader())) {
            c.setAutoCommit(false);
            assertThat(members(c, s.id())).hasSize(3);
            suppressProfile(profileOf("x" + s.u()));
            assertThat(members(c, s.id())).containsExactlyInAnyOrder("y" + s.u(), "z" + s.u());
            unshare(s.id(), s.reader());
            assertNothingReadable(c);
            share(s.id(), s.reader());
            assertThat(members(c, s.id())).hasSize(2);
            c.commit();
        }
    }

    @Test
    void revokedAccount_thatIsStillConnected_readsNothing() throws Exception {
        Shared s = shared();
        try (Connection c = connect(s.reader())) {
            c.setAutoCommit(false);
            assertThat(lists(c)).containsExactly(s.id());
            jdbc.execute("alter role " + s.reader() + " nologin");
            assertNothingReadable(c);
            c.commit();
        }
    }

    @Test
    void expiry_appliesToATransactionOpenedBeforeIt() throws Exception {
        Shared s = shared();
        try (Connection c = connect(s.reader())) {
            c.setAutoCommit(false);
            assertThat(members(c, s.id())).hasSize(3);
            // 到期時間晚於交易開始、早於下一個查詢：用 now() 判斷會漏
            expireInDatabase(s.id(), "0 seconds");
            assertNothingReadable(c);
            c.commit();
        }
    }

    @Test
    void expiry_isCheckedWhenTheQueryStarts_notWhenTheMessageArrives() throws Exception {
        Shared s = shared();
        // simple protocol：整串是一則訊息，statement_timestamp() 停在送達時間
        try (Connection c = connect(s.reader(), "?preferQueryMode=simple");
                Statement st = c.createStatement()) {
            assertThat(lists(c)).containsExactly(s.id());
            expireInDatabase(s.id(), "3 seconds");
            st.execute("select extract(epoch from statement_timestamp()) as at; select pg_sleep(4);"
                    + " select list_id from outbound.list; select list_id from outbound.list_member");
            double arrived;
            try (ResultSet rs = st.getResultSet()) {
                assertThat(rs.next()).isTrue();
                arrived = rs.getDouble(1);
            }
            assertThat(arrived).as("訊息要在到期前送達，情境才成立").isLessThan(jdbc.queryForObject(
                    "select extract(epoch from expires_at) from audience_export where export_id = ?",
                    Double.class, s.id()));
            assertThat(st.getMoreResults()).isTrue();
            for (String view : VIEWS) {
                assertThat(st.getMoreResults()).isTrue();
                try (ResultSet rs = st.getResultSet()) {
                    assertThat(rs.next()).as(view).isFalse();
                }
            }
        }
    }

    @Test
    void expiry_appliesInsideADoBlock() throws Exception {
        Shared s = shared();
        try (Connection c = connect(s.reader())) {
            assertThat(lists(c)).containsExactly(s.id());
            expireInDatabase(s.id(), "3 seconds");
            execute(c, "do $$ begin"
                    + " if statement_timestamp() >= (select expires_at from outbound.list limit 1)"
                    + " or not exists (select 1 from outbound.list) then raise exception 'scenario not built'; end if;"
                    + " perform pg_sleep(4);"
                    + " if exists (select 1 from outbound.list) then raise exception 'list still readable'; end if;"
                    + " if exists (select 1 from outbound.list_member) then raise exception 'members still readable';"
                    + " end if; end $$");
        }
    }

    // ---------- 交易層級 ----------

    private static void assertWrongIsolation(Connection c, String level, String sql) throws SQLException {
        try (Statement st = c.createStatement()) {
            st.execute(sql);
            throw new AssertionError("expected 0A000 at " + level + ": " + sql);
        } catch (SQLException e) {
            assertThat(e.getSQLState()).as("%s -> %s", sql, e.getMessage()).isEqualTo("0A000");
            assertThat(e.getMessage()).containsIgnoringCase(level).contains("Hint:");
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"repeatable read", "serializable"})
    void snapshotIsolation_isAnError_withOrWithoutLists(String level) throws Exception {
        Shared s = shared();
        String empty = createReader();
        List<String> queries = new ArrayList<>(List.of(
                "select count(*) from outbound.list",
                "select count(*) from outbound.list_member",
                "select * from outbound.list limit 1",
                "select * from outbound.list_member limit 1",
                "select * from outbound.list l join outbound.list_member m using (list_id)",
                "declare q cursor for select * from outbound.list_member; fetch 1 from q"));
        for (String reader : List.of(s.reader(), empty)) {
            try (Connection c = connect(reader)) {
                execute(c, "prepare pl as select * from outbound.list");
                execute(c, "prepare pm as select * from outbound.list_member");
                c.setAutoCommit(false);
                execute(c, "execute pl");
                execute(c, "execute pm");
                c.commit();
                List<String> all = new ArrayList<>(queries);
                all.add("execute pl");
                all.add("execute pm");
                for (String sql : all) {
                    execute(c, "set transaction isolation level " + level);
                    assertWrongIsolation(c, level, sql);
                    c.rollback();
                }
            }
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"repeatable read", "serializable"})
    void accountsOwnDefaultIsolation_isAnError_too(String level) throws Exception {
        Shared s = shared();
        try (Connection c = connect(s.reader())) {
            execute(c, "alter role " + s.reader() + " set default_transaction_isolation = '" + level + "'");
        }
        try (Connection c = connect(s.reader())) {
            assertThat(rows(c, "select current_setting('transaction_isolation') as i").get(0).get("i"))
                    .isEqualTo(level);
            for (String view : VIEWS) {
                assertWrongIsolation(c, level, "select * from " + view);
            }
        }
    }

    @Test
    void readCommittedAndReadUncommitted_work() throws Exception {
        Shared s = shared();
        try (Connection c = connect(s.reader())) {
            c.setAutoCommit(false);
            for (String level : List.of("read committed", "read uncommitted")) {
                execute(c, "set transaction isolation level " + level);
                assertThat(lists(c)).as(level).containsExactly(s.id());
                assertThat(members(c, s.id())).as(level).hasSize(3);
                c.rollback();
            }
        }
    }

    // ---------- 已開的 cursor（§6 的例外；每個 cursor 只讀一次 view） ----------

    private static final String CURSOR = "select row_no from outbound.list_member order by row_no";

    private static int fetch(Connection c, String howMany, String cursor) throws SQLException {
        return rows(c, "fetch " + howMany + " from " + cursor).size();
    }

    @Test
    void openCursors_finishReading_afterUnshareSuppressionAndRevocation() throws Exception {
        Shared s = shared();
        try (Connection c = connect(s.reader())) {
            c.setAutoCommit(false);
            execute(c, "declare untouched cursor for " + CURSOR);
            execute(c, "declare started cursor for " + CURSOR);
            execute(c, "declare held cursor with hold for " + CURSOR);
            assertThat(fetch(c, "1", "started")).isEqualTo(1);
            suppressProfile(profileOf("y" + s.u()));
            unshare(s.id(), s.reader());
            jdbc.execute("alter role " + s.reader() + " nologin");

            assertThat(fetch(c, "all", "started")).isEqualTo(2);
            assertThat(fetch(c, "all", "untouched")).isEqualTo(3);
            c.commit();
            assertThat(fetch(c, "all", "held")).isEqualTo(3);
            // 之後開始的查詢什麼都沒有
            assertNothingReadable(c);
            c.commit();
        }
    }

    private boolean expiredInDatabase(String exportId) {
        return jdbc.queryForObject(
                "select clock_timestamp() > expires_at from audience_export where export_id = ?",
                Boolean.class, exportId);
    }

    @Test
    void openCursors_afterExpiry_onlyTheNeverFetchedPlainOneIsEmpty() throws Exception {
        Shared s = shared();
        try (Connection c = connect(s.reader())) {
            c.setAutoCommit(false);
            // 到期時間要在宣告 cursor 之前定好：已開的 cursor 看不到之後的更新，只有時鐘會走
            expireInDatabase(s.id(), "10 seconds");
            execute(c, "declare untouched cursor for " + CURSOR);
            execute(c, "declare started cursor for " + CURSOR);
            assertThat(fetch(c, "1", "started")).isEqualTo(1);
            assertThat(expiredInDatabase(s.id())).as("第一次取要在到期前，情境才成立").isFalse();
            await("database clock passes expires_at", () -> expiredInDatabase(s.id()));

            assertThat(fetch(c, "all", "started")).isEqualTo(2);
            assertThat(fetch(c, "all", "untouched")).isZero();
            c.commit();
        }
    }
}
