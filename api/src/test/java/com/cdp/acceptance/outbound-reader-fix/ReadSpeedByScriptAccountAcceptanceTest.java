package com.cdp.acceptance.outboundreaderfix;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.DynamicTest.dynamicTest;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;
import org.junit.jupiter.api.Timeout;
import org.springframework.test.context.TestPropertySource;

/**
 * 驗收 1、2：腳本建的帳號，整份、cursor、一段 5,000 列都在 {@link #BUDGET_MS} 內讀完，被封鎖的人都不給（D-112）。
 *
 * <p>資料形狀（照 export-stats-fix review 建議 1）：70,000 位客戶，每位都有 EMAIL 與 MEMBER_ID；名單 30,000 人；
 * 上傳的 EMAIL 退訂 20,000 筆（比客戶少）或 130,000 筆（比客戶多）；資料庫統計只看過上傳的退訂，之後才有
 * 100,000 筆按人退訂（統計以為按人封鎖幾乎沒有列）；自動更新統計關掉。兩組各有「按人退訂之前就做好」與
 * 「之後才做好」的名單。
 *
 * <p>沒有帳號設定時的依據：PGlite 0.6.4（回報 PostgreSQL 19.0）重現，<b>不是正式的 PostgreSQL 18</b>。
 * cursor 第一批四種情況都要 23～26 秒；一段 5,000 列在「比客戶多」兩種情況 22～26 秒、在「比客戶少」約 0.07 秒
 * （本來就快）；整份約 0.1～0.25 秒，但這<b>不代表整份本來就快</b>：回報 PostgreSQL 18.7 的 PGlite 上，沒有設定時
 * 讀整份約 117 秒（#470）。加 {@code enable_nestloop = off} 後全部 0.06～0.36 秒。
 *
 * <p>所有情況共用一份資料，依序執行；讀取用 statement_timeout 限時，慢的情況最多花 {@link #BUDGET_MS}。
 */
@TestPropertySource(properties = {"cdp.export.timeout=PT2M", "cdp.audience.query-timeout=PT30S"})
@Timeout(value = 300, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class ReadSpeedByScriptAccountAcceptanceTest extends ReaderBase {

    /** 一種讀法讀完（cursor 是全部 FETCH 合計）的上限。有設定時遠低於 1 秒，沒有時 20 秒以上。 */
    private static final long BUDGET_MS = 4_000;

    private static final int CUSTOMERS = 70_000;
    private static final int LIST_SIZE = 30_000;
    private static final int FEWER_UPLOADS = 20_000;
    private static final int MORE_UPLOADS = 130_000;
    private static final int PROFILE_OPT_OUTS = 100_000;
    private static final int PAGE = 5_000;

    private static final List<String> TABLES =
            List.of("audience_export_member", "suppression", "profile", "profile_identifier");

    private final String group = "g" + uniq();
    private final String prefix = "B" + uniq();
    private Reader reader;
    private String segment;

    @BeforeEach
    void autoAnalyzeOff() {
        for (String table : TABLES) jdbc.execute("alter table " + table + " set (autovacuum_enabled = false)");
    }

    @AfterEach
    void autoAnalyzeBack() {
        for (String table : TABLES) jdbc.execute("alter table " + table + " reset (autovacuum_enabled)");
    }

    private enum Way {
        整份,
        cursor,
        一段5000列
    }

    @TestFactory
    Stream<DynamicTest> scriptCreatedAccount_readsEveryWayQuickly() throws Exception {
        customers();
        reader = createReaderByScript();

        uploadEmailOptOuts(FEWER_UPLOADS);
        for (String table : List.of(
                "profile", "profile_identifier", "suppression", "audience_export", "audience_export_member")) {
            jdbc.execute("analyze " + table);
        }
        String madeFirst = sharedList();
        optOutOtherProfiles();
        String madeAfterOptOuts = sharedList();
        blockSomeMembers();

        List<String> later = new ArrayList<>();
        return Stream.of(
                        reads("上傳比客戶少、名單做好之後才大量退訂", () -> madeFirst),
                        reads("上傳比客戶少、大量退訂之後才做名單", () -> madeAfterOptOuts),
                        Stream.of(dynamicTest("換資料：上傳比客戶多", () -> {
                            jdbc.execute("truncate table suppression, suppression_import cascade");
                            uploadEmailOptOuts(MORE_UPLOADS);
                            jdbc.execute("analyze suppression");
                            optOutOtherProfiles();
                            later.add(sharedList());
                            blockSomeMembers();
                        })),
                        reads("上傳比客戶多、名單做好之後才大量退訂", () -> madeFirst),
                        reads("上傳比客戶多、大量退訂之後才做名單", () -> later.get(0)))
                .flatMap(s -> s);
    }

    private interface ListId {
        String get();
    }

    private Stream<DynamicTest> reads(String situation, ListId list) {
        return Stream.of(Way.values())
                .map(way -> dynamicTest(situation + "：" + way, () -> assertRead(list.get(), way)));
    }

    // ---------- 讀取 ----------

    private void assertRead(String exportId, Way way) throws SQLException {
        List<String> expected = unblockedMembers(exportId, way == Way.一段5000列 ? PAGE : LIST_SIZE);
        String select = "select identifiers ->> 'MEMBER_ID' from outbound.list_member where list_id = '"
                + exportId + "'";
        List<String> actual = new ArrayList<>();
        try (Connection c = connect(reader)) {
            long deadline = System.currentTimeMillis() + BUDGET_MS;
            try {
                switch (way) {
                    case 整份 -> readInto(c, deadline, select, actual);
                    case 一段5000列 -> readInto(c, deadline, select + " and row_no > 0 and row_no <= " + PAGE, actual);
                    case cursor -> {
                        execute(c, "begin");
                        execute(c, "declare c cursor for " + select);
                        while (readInto(c, deadline, "fetch 5000 from c", actual) > 0) {
                            // 取到沒有列
                        }
                        execute(c, "commit");
                    }
                }
            } catch (SQLException e) {
                if (!"57014".equals(e.getSQLState())) throw e;
                throw new AssertionError(way + " 超過 " + BUDGET_MS + " ms，只讀到 " + actual.size() + " 列", e);
            }
        }
        // 順序沒有意義；排序後比，避免三萬筆的逐一配對
        assertThat(actual.stream().sorted().toList()).isEqualTo(expected.stream().sorted().toList());
    }

    /** 剩下的時間當這一句的 statement_timeout；回傳這一句讀到幾列。 */
    private static int readInto(Connection c, long deadline, String sql, List<String> into) throws SQLException {
        long left = Math.max(1, deadline - System.currentTimeMillis());
        execute(c, "set statement_timeout = " + left);
        int n = 0;
        try (Statement st = c.createStatement();
                ResultSet rs = st.executeQuery(sql)) {
            while (rs.next()) {
                into.add(rs.getString(1));
                n++;
            }
        }
        return n;
    }

    /** 快照裡 row_no 不超過上限、現在沒被封鎖的會員編號。 */
    private List<String> unblockedMembers(String exportId, int maxRowNo) {
        List<String> out = jdbc.queryForList(
                        "select identifiers ->> 'MEMBER_ID' from audience_export_member"
                                + " where export_id = ? and row_no <= ?",
                        String.class, exportId, maxRowNo)
                .stream()
                .filter(m -> !blocked(Integer.parseInt(m.substring(1))))
                .toList();
        assertThat(out).as("情境：有人被封鎖、也有人可以給").hasSizeGreaterThan(maxRowNo / 2)
                .hasSizeLessThan(maxRowNo);
        return out;
    }

    // ---------- 資料 ----------

    /** 客戶 g 的會員編號是 M{g}、email 是 u{g}@example.com；前 LIST_SIZE 位在受眾裡。 */
    private void customers() throws Exception {
        jdbc.update("insert into profile (profile_id, attributes, created_at, updated_at)"
                        + " select ? || lpad(g::text, 13, '0'), jsonb_build_object('export_grp',"
                        + " case when g <= ? then ?::text else 'other' end), now(), now() from generate_series(1, ?) g",
                prefix, LIST_SIZE, group, CUSTOMERS);
        for (String[] type : new String[][] {{"MEMBER_ID", "'M' || g"}, {"EMAIL", "'u' || g || '@example.com'"}}) {
            jdbc.update("insert into profile_identifier (id_type, id_value, profile_id, created_at)"
                            + " select '" + type[0] + "', " + type[1] + ", ? || lpad(g::text, 13, '0'), now()"
                            + " from generate_series(1, ?) g",
                    prefix, CUSTOMERS);
        }
        assertThat(count("select count(*) from profile_identifier")).isEqualTo(2 * CUSTOMERS);
        segment = audienceOf(group);
    }

    /** 上傳的 email 退訂，都不是受眾裡的人。 */
    private void uploadEmailOptOuts(int howMany) {
        String importId = "I" + uniq();
        jdbc.update("insert into suppression_import (import_id, id_type, total, added, duplicated, invalid,"
                + " created_at) values (?, 'EMAIL', ?, ?, 0, 0, now())", importId, howMany, howMany);
        jdbc.update("insert into suppression (suppression_id, target_type, target_value, source, import_id,"
                        + " created_at) select ? || g, 'EMAIL', 'u' || g || '@example.com', 'IMPORT', ?, now()"
                        + " from generate_series(?, ?) g",
                "E" + uniq(), importId, LIST_SIZE + 1, LIST_SIZE + howMany);
    }

    /** 受眾以外的大量按人退訂。 */
    private void optOutOtherProfiles() {
        jdbc.update("insert into suppression (suppression_id, target_type, target_value, source, created_at)"
                        + " select ? || g, 'PROFILE', ? || g, 'MANUAL', now() from generate_series(1, ?) g",
                "S" + uniq(), "Z" + uniq(), PROFILE_OPT_OUTS);
    }

    private static boolean blocked(int g) {
        return g % 10 == 3 || g == 5 || g == 7 || g == 8;
    }

    /** 受眾裡的人之後退訂：按人（直接寫與 API）、上傳的會員編號、上傳的 email。跟 {@link #blocked} 一致。 */
    private void blockSomeMembers() throws Exception {
        jdbc.update("insert into suppression (suppression_id, target_type, target_value, source, created_at)"
                        + " select ? || g, 'PROFILE', ? || lpad(g::text, 13, '0'), 'MANUAL', now()"
                        + " from generate_series(1, ?) g where g % 10 = 3",
                "P" + uniq(), prefix, LIST_SIZE);
        ok(key("POST", "/api/v1/suppression-imports", obj("type", "MEMBER_ID", "values", List.of("M5"))), 201);
        ok(key("POST", "/api/v1/suppression-imports",
                obj("type", "EMAIL", "values", List.of("u7@example.com"))), 201);
        ok(key("POST", "/api/v1/suppressions",
                obj("profile_id", prefix + String.format("%013d", 8), "note", null)), 201);
    }

    private String sharedList() throws Exception {
        String id = create(segment, List.of("MEMBER_ID", "EMAIL"), List.of());
        ready(id);
        assertThat(members(id)).isEqualTo(LIST_SIZE);
        share(id, reader);
        return id;
    }
}
