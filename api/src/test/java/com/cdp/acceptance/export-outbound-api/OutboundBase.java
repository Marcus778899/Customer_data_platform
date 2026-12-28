package com.cdp.acceptance.exportoutboundapi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;

import com.cdp.acceptance.exportcoreapi.ExportBase;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/**
 * export-outbound-api 驗收共用：API 放名單（export.md §3），再用真的連線以出件區帳號登入讀 view（§6）。
 *
 * <p>view 看資料庫的真實時間，所以做名單前把測試時鐘設成現在（ExportBase 預設固定在過去，名單一做好就到期）。
 */
abstract class OutboundBase extends ExportBase {

    protected static final String PASSWORD = "reader-pw-" + UUID.randomUUID();

    @BeforeEach
    void realTime() {
        clock.set(Instant.now().truncatedTo(ChronoUnit.SECONDS));
    }

    @BeforeEach
    @AfterEach
    void dropReaderTriggers() {
        if (jdbc.queryForObject("select to_regclass('audience_export_reader') is not null", Boolean.class)) {
            jdbc.execute("drop trigger if exists qa_fault on audience_export_reader");
        }
    }

    // ---------- 帳號與連線 ----------

    /** 以超級使用者建一個出件區帳號（群組的直接成員）；維運腳本另在 OutboundScriptsAcceptanceTest 驗。 */
    protected String createReader() {
        String name = "rd_" + uniq();
        createRole(name);
        return name;
    }

    protected void createRole(String name) {
        jdbc.execute("create role " + name + " login password '" + PASSWORD + "' in role cdp_outbound_reader");
    }

    protected Connection connect(String role) throws SQLException {
        return connect(role, "");
    }

    protected Connection connect(String role, String urlParameters) throws SQLException {
        String url = env.getProperty("spring.datasource.url") + urlParameters;
        Connection c = DriverManager.getConnection(url, role, PASSWORD);
        execute(c, "set statement_timeout = '30s'");
        return c;
    }

    protected static void execute(Connection c, String sql) throws SQLException {
        try (Statement st = c.createStatement()) {
            st.execute(sql);
        }
    }

    protected static List<Map<String, String>> rows(Connection c, String sql) throws SQLException {
        try (Statement st = c.createStatement();
                ResultSet rs = st.executeQuery(sql)) {
            return read(rs);
        }
    }

    protected static List<Map<String, String>> read(ResultSet rs) throws SQLException {
        List<Map<String, String>> out = new ArrayList<>();
        var meta = rs.getMetaData();
        while (rs.next()) {
            Map<String, String> row = new LinkedHashMap<>();
            for (int i = 1; i <= meta.getColumnCount(); i++) row.put(meta.getColumnLabel(i), rs.getString(i));
            out.add(row);
        }
        return out;
    }

    /** 帳號在某份名單裡讀到的會員編號。 */
    protected static List<String> members(Connection c, String exportId) throws SQLException {
        return rows(c, "select identifiers ->> 'MEMBER_ID' as m from outbound.list_member where list_id = '"
                        + exportId + "' order by row_no")
                .stream()
                .map(r -> r.get("m"))
                .toList();
    }

    protected static List<String> lists(Connection c) throws SQLException {
        return rows(c, "select list_id from outbound.list").stream().map(r -> r.get("list_id")).toList();
    }

    protected static void assertSqlFails(Connection c, String sql) {
        assertThatThrownBy(() -> execute(c, sql)).as(sql).isInstanceOf(SQLException.class);
    }

    // ---------- 名單 ----------

    /** 做一份只含 MEMBER_ID 的名單。 */
    protected String listOf(String... memberIds) throws Exception {
        String group = "g" + uniq();
        for (String m : memberIds) person(group, obj(), ident("MEMBER_ID", m));
        String id = create(audienceOf(group), List.of("MEMBER_ID"), List.of());
        ready(id);
        return id;
    }

    protected Resp putReader(String exportId, String reader) throws Exception {
        return as(admin(), "PUT", "/api/v1/exports/" + exportId + "/readers/" + reader, null);
    }

    protected Resp deleteReader(String exportId, String reader) throws Exception {
        return as(admin(), "DELETE", "/api/v1/exports/" + exportId + "/readers/" + reader, null);
    }

    protected JsonNode share(String exportId, String reader) throws Exception {
        return ok(putReader(exportId, reader), 200);
    }

    protected JsonNode unshare(String exportId, String reader) throws Exception {
        return ok(deleteReader(exportId, reader), 200);
    }

    protected String suppressProfile(String profileId) throws Exception {
        return ok(key("POST", "/api/v1/suppressions", obj("profile_id", profileId, "note", null)), 201)
                .toString();
    }

    protected void suppressValues(String type, String... values) throws Exception {
        ok(key("POST", "/api/v1/suppression-imports", obj("type", type, "values", List.of(values))), 201);
    }

    protected void lift(String profileId) throws Exception {
        JsonNode seen = ok(key("GET", "/api/v1/profiles/" + profileId + "/suppression", null), 200);
        assertThat(seen.path("active").size()).isEqualTo(1);
        ok(key("POST", "/api/v1/suppressions/" + seen.path("active").get(0).path("suppression_id").asString()
                + "/lift", obj("active_count", seen.path("active_count").asInt(),
                "as_of", seen.path("as_of").asString(), "reason", "客戶要求恢復")), 200);
    }

    /**
     * 讓名單在「現在」到期（view 看資料庫時鐘）：三欄一起往前移、維持先後。
     * {@code fromNow} 是 PostgreSQL interval，例 {@code 3 seconds}。
     */
    protected void expireInDatabase(String exportId, String fromNow) {
        assertThat(jdbc.update(
                        "update audience_export set snapshot_at = clock_timestamp() - interval '10 days',"
                                + " csv_expires_at = clock_timestamp() - interval '9 days',"
                                + " expires_at = clock_timestamp() + cast(? as interval) where export_id = ?",
                        fromNow, exportId))
                .isEqualTo(1);
    }

    protected int readerRows(String exportId) {
        return count("select count(*) from audience_export_reader where export_id = ?", exportId);
    }
}
