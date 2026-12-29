// 目錄是 export-integration-api，package 沿用 exportoutboundapi：重用 package-private 的 OutboundBase。
package com.cdp.acceptance.exportoutboundapi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;

import com.cdp.acceptance.support.SharedContainers;
import com.cdp.landing.LandingImporter;

import tools.jackson.databind.JsonNode;

/**
 * export-integration-api 共用：走真的入口（API、收件區、背景製作迴圈、CSV、出件區帳號）。
 *
 * <p>名單的製作與清理<b>不呼叫</b> {@code ExportLoop#runOnce()}，由背景迴圈自己做（輪詢沿用
 * {@code cdp.engine.poll-interval}）；收件區輪詢仍是 1 小時，寫入後由測試呼叫 {@code runOnce()}。
 * 出件區帳號一律用 {@code tools/outbound/reader-create.sql} 建、用腳本顯示的密碼登入。
 */
@TestPropertySource(properties = "cdp.engine.poll-interval=PT0.2S")
abstract class ExportFlowBase extends OutboundBase {

    @Autowired protected LandingImporter landing;

    // ---------- 背景迴圈 ----------

    protected JsonNode awaitReady(String exportId) throws Exception {
        await("export READY（背景迴圈）", () -> !"PREPARING".equals(status(exportId)));
        JsonNode e = export(exportId);
        assertThat(e.path("status").asString()).as(e.toString()).isEqualTo("READY");
        return e;
    }

    protected boolean purged(String exportId) {
        return count("select count(*) from audience_export where export_id = ? and purged_at is not null", exportId)
                == 1;
    }

    // ---------- 收件區 ----------

    protected record Sender(String name, String password) {}

    protected Sender createSender() {
        String name = "etl_" + uniq();
        jdbc.execute("create role " + name + " login password 'pw-" + name + "' in role cdp_landing_sender");
        return new Sender(name, "pw-" + name);
    }

    /** 以送件帳號寫客戶列（一列一位），匯入並等整批 APPLIED。 */
    protected void land(Sender sender, List<LandingRow> rows) throws Exception {
        String batch = "b" + uniq();
        try (Connection c = DriverManager.getConnection(
                        env.getProperty("spring.datasource.url"), sender.name(), sender.password());
                PreparedStatement ps = c.prepareStatement(
                        "insert into landing.profile_upsert (batch_id, identifiers, attributes)"
                                + " values (?, ?::jsonb, ?::jsonb)")) {
            for (LandingRow row : rows) {
                ps.setString(1, batch);
                ps.setString(2, JSON.writeValueAsString(row.identifiers()));
                ps.setString(3, JSON.writeValueAsString(row.attributes()));
                ps.executeUpdate();
            }
        }
        landing.runOnce();
        // 啟動時的那一輪背景匯入可能同時拿走幾列
        await("landing APPLIED " + batch, () -> count(
                        "select count(*) from landing.profile_upsert where batch_id = ? and status = 'APPLIED'", batch)
                == rows.size());
    }

    protected record LandingRow(List<Map<String, Object>> identifiers, Map<String, Object> attributes) {}

    protected String profileOf(String type, String value) {
        return jdbc.queryForObject(
                "select profile_id from profile_identifier where id_type = ? and id_value = ?",
                String.class,
                type,
                value);
    }

    protected boolean suppressed(String profileId) throws Exception {
        return ok(key("GET", "/api/v1/profiles/" + profileId + "/suppression", null), 200)
                .path("suppressed")
                .asBoolean();
    }

    // ---------- 出件區帳號 ----------

    protected record Reader(String name, String password) {}

    protected Reader createReaderByScript() throws Exception {
        PostgreSQLContainer pg = SharedContainers.postgres();
        String name = "rd_" + uniq();
        String database = URI.create(env.getProperty("spring.datasource.url").substring("jdbc:".length()))
                .getPath()
                .substring(1);
        pg.copyFileToContainer(
                MountableFile.forHostPath(repoFile("tools/outbound/reader-create.sql")), "/tmp/reader-create.sql");
        var r = pg.execInContainer(
                "psql", "-X", "-v", "ON_ERROR_STOP=1", "-v", "reader=" + name,
                "-U", pg.getUsername(), "-d", database, "-f", "/tmp/reader-create.sql");
        String out = r.getStdout() + r.getStderr();
        assertThat(r.getExitCode()).as(out).isZero();
        Matcher m = Pattern.compile("password=(\\S+)").matcher(out);
        assertThat(m.find()).as(out).isTrue();
        return new Reader(name, m.group(1));
    }

    protected Connection connect(Reader reader) throws SQLException {
        return connect(reader, env.getProperty("spring.datasource.url"));
    }

    protected static Connection connect(Reader reader, String url) throws SQLException {
        Connection c = DriverManager.getConnection(url, reader.name(), reader.password());
        execute(c, "set statement_timeout = '30s'");
        return c;
    }

    protected static Path repoFile(String relative) throws IOException {
        Path dir = Path.of("").toAbsolutePath();
        while (dir != null && !Files.exists(dir.resolve(relative))) dir = dir.getParent();
        assertThat(dir).as(relative).isNotNull();
        return dir.resolve(relative);
    }

    /** 要是因為沒有權限（42501）才失敗；別的錯（打錯表名、語法、連線斷了）不算。 */
    protected static void assertNoPermission(Connection c, String sql) {
        assertThatThrownBy(() -> execute(c, sql))
                .as(sql)
                .isInstanceOfSatisfying(SQLException.class, e -> assertThat(e.getSQLState())
                        .as(e.getMessage())
                        .isEqualTo("42501"));
    }

    // ---------- 讀名單 ----------

    /** 沒有值的格寫成這個，跟空字串分開。 */
    protected static final String NONE = "<無>";

    protected static String row(String... values) {
        List<String> out = new ArrayList<>();
        for (String v : values) out.add(v == null ? NONE : v);
        return String.join("|", out);
    }

    /** 查詢結果的每一列依欄位順序接起來。 */
    protected static List<String> tuples(List<Map<String, String>> rows) {
        return rows.stream().map(r -> row(r.values().toArray(String[]::new))).toList();
    }

    /** CSV 資料列（不含欄名）解成跟 {@link #row} 同樣的格式；值裡不能有換行。 */
    protected static List<String> csvRows(String csv) {
        return lines(csv).stream().skip(1).map(line -> row(cells(line).toArray(String[]::new))).toList();
    }

    /** 有值的格一律用引號包住（內文的引號寫兩次），沒有值的格什麼都沒有（export.md §4）。 */
    private static List<String> cells(String line) {
        Matcher cell = Pattern.compile("\\G(?:\"((?:[^\"]|\"\")*)\")?(,|$)").matcher(line);
        List<String> out = new ArrayList<>();
        while (true) {
            assertThat(cell.find()).as("CSV 列格式：%s", line).isTrue();
            out.add(cell.group(1) == null ? null : cell.group(1).replace("\"\"", "\""));
            if (cell.group(2).isEmpty()) return out;
        }
    }

    /** 一個查詢讀完整份時的會員編號。 */
    protected static List<String> memberIds(Connection c, String exportId) throws SQLException {
        return members(c, exportId).stream().sorted().toList();
    }

    /** CSV 只勾 MEMBER_ID 時的會員編號。 */
    protected List<String> csvMembers(String exportId) throws Exception {
        return csvRows(csv(exportId)).stream().sorted().toList();
    }
}
