package com.cdp.acceptance.exportstatsfix;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/**
 * 驗收 3、4：名單做好後，出件區帳號馬上就讀得快。照 contract-tidy review「讀取很慢」第 2 種情況造資料：
 * 統計只看過上傳的 email 封鎖名單與舊名單，之後才有指定退訂欄位那種（PROFILE）退訂與新名單，且自動更新統計關掉。
 *
 * <p>門檻：30,000 人 × 30,000 筆退訂，沒更新名單統計時是兩邊逐一比對（九億次，數十秒以上）；有更新時不到 1 秒。
 * 讀取帳號的 statement_timeout 設 5 秒，超過就是失敗。
 */
@Timeout(value = 300, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class ReadSpeedAcceptanceTest extends StatsBase {

    private static final int SIZE = 30_000;
    private static final int PAGE = 5_000;

    /** 舊名單＋上傳的 email 封鎖名單，然後更新一次統計（之後都不再自動更新）。 */
    private void usedForAWhile() throws Exception {
        String old = pendingList(SIZE);
        ready(old);
        String importId = "I" + uniq();
        jdbc.update("insert into suppression_import (import_id, id_type, total, added, duplicated, invalid,"
                + " created_at) values (?, 'EMAIL', ?, ?, 0, 0, now())", importId, SIZE, SIZE);
        jdbc.update("insert into suppression (suppression_id, target_type, target_value, source, import_id,"
                + " created_at) select ? || g, 'EMAIL', 'u' || g || '@example.com', 'IMPORT', ?, now()"
                + " from generate_series(1, ?) g", "E" + uniq(), importId, SIZE);
        for (String table : List.of(
                "profile", "profile_identifier", "suppression", "audience_export", "audience_export_member")) {
            jdbc.execute("analyze " + table);
        }
    }

    /** 名單以外的客戶大量退訂（按人的封鎖）。 */
    private void manyProfilesOptOut() {
        jdbc.update("insert into suppression (suppression_id, target_type, target_value, source, created_at)"
                + " select ? || g, 'PROFILE', ? || g, 'MANUAL', now() from generate_series(1, ?) g",
                "S" + uniq(), "Z" + uniq(), SIZE);
    }

    /** 整份與一段都要在 statement_timeout 內讀完。 */
    private void assertReadsFast(Connection c, String exportId, List<String> expected) throws SQLException {
        execute(c, "set statement_timeout = '5s'");
        assertThat(readIds(c, "list_id = '" + exportId + "'")).isEqualTo(expected);
        List<String> firstPage = snapshotMembers(exportId).subList(0, PAGE).stream()
                .filter(new HashSet<>(expected)::contains)
                .toList();
        assertThat(readIds(c, "list_id = '" + exportId + "' and row_no > 0 and row_no <= " + PAGE))
                .isEqualTo(firstPage);
    }

    private List<String> snapshotMembers(String exportId) {
        return jdbc.queryForList(
                "select identifiers ->> 'MEMBER_ID' from audience_export_member where export_id = ? order by row_no",
                String.class, exportId);
    }

    @Test
    void readerReadsTheWholeListAndOnePage_rightAfterItIsReady() throws Exception {
        usedForAWhile();
        manyProfilesOptOut();
        String id = pendingList(SIZE);
        ready(id);
        List<String> expected = snapshotMembers(id);
        assertThat(expected).hasSize(SIZE);
        String reader = createReader();
        share(id, reader);

        try (Connection c = connect(reader)) {
            assertReadsFast(c, id, expected);
        }
    }

    @Test
    void optOutsAddedAfterTheListWasMade_keepReadingFast_andAreNeverGiven() throws Exception {
        usedForAWhile();
        String id = pendingList(SIZE);
        ready(id);
        List<String> all = snapshotMembers(id);
        String reader = createReader();
        share(id, reader);

        manyProfilesOptOut();
        // 名單裡每十人有一人按人封鎖
        jdbc.update("insert into suppression (suppression_id, target_type, target_value, source, created_at)"
                + " select ? || row_no, 'PROFILE', profile_id, 'MANUAL', now() from audience_export_member"
                + " where export_id = ? and row_no % 10 = 0", "P" + uniq(), id);
        // 上傳的識別碼與 API 按人封鎖也照樣擋
        ok(key("POST", "/api/v1/suppression-imports",
                obj("type", "MEMBER_ID", "values", List.of(all.get(0)))), 201);
        String second = jdbc.queryForObject(
                "select profile_id from audience_export_member where export_id = ? and row_no = 2",
                String.class, id);
        ok(key("POST", "/api/v1/suppressions", obj("profile_id", second, "note", null)), 201);
        List<String> expected = new ArrayList<>();
        for (int i = 2; i < all.size(); i++) {
            if ((i + 1) % 10 != 0) expected.add(all.get(i));
        }
        assertThat(expected).hasSize(SIZE - SIZE / 10 - 2);

        try (Connection c = connect(reader)) {
            assertReadsFast(c, id, expected);
        }
    }
}
