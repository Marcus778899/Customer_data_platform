package com.cdp.acceptance.landingprofileimport;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;

/** 契約 §1、§2、§5：送件帳號對核心表、底表、他人結果逐項 permission denied；結果 view 只看得到自己的列。 */
class SenderPermissionAcceptanceTest extends LandingBase {

    @Test
    void sender_isDeniedEverythingOutsideItsInterface() throws Exception {
        String sender = createSender();
        try (Connection c = connect(sender)) {
            // 核心表
            assertSqlDenied(c, "select 1 from public.profile");
            assertSqlDenied(c, "select 1 from public.event");
            assertSqlDenied(c, "select 1 from public.journey");
            assertSqlDenied(c, "insert into public.profile (profile_id) values ('X')");
            assertSqlDenied(c, "update public.profile set profile_id = profile_id");
            assertSqlDenied(c, "delete from public.event");
            assertSqlDenied(c, "create table public.t_" + uniq() + " (a int)");
            assertSqlDenied(c, "create table landing.t_" + uniq() + " (a int)");
            // 收件區底表：沒有 SELECT／UPDATE／DELETE
            assertSqlDenied(c, "select 1 from landing.profile_upsert");
            assertSqlDenied(c, "select 1 from landing.event_import");
            assertSqlDenied(c, "update landing.profile_upsert set status = 'APPLIED'");
            assertSqlDenied(c, "delete from landing.profile_upsert");
            assertSqlDenied(c, "update landing.event_import set status = 'APPLIED'");
            assertSqlDenied(c, "delete from landing.event_import");
            // 控制欄位與狀態欄位不可指定
            assertSqlDenied(c, "insert into landing.profile_upsert (batch_id, identifiers, source_id) values ('b', '[]', 'someone')");
            assertSqlDenied(c, "insert into landing.profile_upsert (batch_id, identifiers, seq) overriding system value values ('b', '[]', 1)");
            assertSqlDenied(c, "insert into landing.profile_upsert (batch_id, identifiers, status) values ('b', '[]', 'APPLIED')");
            assertSqlDenied(c, "insert into landing.profile_upsert (batch_id, identifiers, submitted_at) values ('b', '[]', now())");
            assertSqlDenied(c, "insert into landing.event_import (batch_id, external_key, name, occurred_at, identifiers, source_id)"
                    + " values ('b', 'k', 'n', now(), '[]', 'someone')");
            assertSqlDenied(c, "insert into landing.event_import (batch_id, external_key, name, occurred_at, identifiers, status)"
                    + " values ('b', 'k', 'n', now(), '[]', 'APPLIED')");
        }
    }

    @Test
    void sender_cannotEscalateWithSetRole() throws Exception {
        String sender = createSender();
        try (Connection c = connect(sender)) {
            assertSqlDenied(c, "set role " + jdbc.queryForObject("select current_user", String.class));
            try (Statement st = c.createStatement()) {
                st.execute("set role cdp_landing_sender");
                st.execute("insert into landing.profile_upsert (batch_id, identifiers) values ('sr', '[]')");
            }
        }
        // source_id 仍是登入帳號
        assertThat(jdbc.queryForObject("select source_id from landing.profile_upsert where batch_id = 'sr' and source_id = ?",
                        String.class, sender))
                .isEqualTo(sender);
    }

    @Test
    void sourceId_isFilledFromSessionUser() throws Exception {
        String sender = createSender();
        long seq = sendProfile(sender, "b1", List.of(ident("EMAIL", "sid-" + uniq() + "@example.com")), null);
        assertThat(jdbc.queryForObject("select source_id from landing.profile_upsert where seq = ?", String.class, seq))
                .isEqualTo(sender);
    }

    @Test
    void resultViews_showOnlyOwnRows() throws Exception {
        String a = createSender();
        String b = createSender();
        long sa = sendProfile(a, "shared-batch", List.of(ident("EMAIL", "va-" + uniq() + "@example.com")), null);
        long sb = sendProfile(b, "shared-batch", List.of(ident("EMAIL", "vb-" + uniq() + "@example.com")), null);
        awaitResult(a, sa);
        awaitResult(b, sb);

        for (String[] t : new String[][] {{a, String.valueOf(sa), String.valueOf(sb)}, {b, String.valueOf(sb), String.valueOf(sa)}}) {
            try (Connection c = connect(t[0]);
                    Statement st = c.createStatement()) {
                List<Long> seqs = new ArrayList<>();
                try (ResultSet rs = st.executeQuery("select seq from landing.profile_upsert_result")) {
                    while (rs.next()) seqs.add(rs.getLong(1));
                }
                assertThat(seqs).containsExactly(Long.valueOf(t[1]));
                assertThat(seqs).doesNotContain(Long.valueOf(t[2]));
                try (ResultSet rs = st.executeQuery("select count(*) from landing.event_import_result")) {
                    rs.next();
                    assertThat(rs.getLong(1)).isZero();
                }
                try (ResultSet rs = st.executeQuery("select kind, batch_id, total from landing.batch_summary")) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getString("kind")).isEqualTo("PROFILE");
                    assertThat(rs.getLong("total")).isEqualTo(1);
                    assertThat(rs.next()).isFalse();
                }
            }
        }
    }

    @Test
    void resultView_doesNotExposeContentColumns() throws Exception {
        String sender = createSender();
        try (Connection c = connect(sender)) {
            for (String col : new String[] {"identifiers", "attributes", "source_payload", "source_id"}) {
                try (Statement st = c.createStatement()) {
                    st.executeQuery("select " + col + " from landing.profile_upsert_result");
                    throw new AssertionError(col + " should not be exposed");
                } catch (SQLException e) {
                    assertThat(e.getMessage()).containsIgnoringCase("does not exist");
                }
            }
        }
    }
}
