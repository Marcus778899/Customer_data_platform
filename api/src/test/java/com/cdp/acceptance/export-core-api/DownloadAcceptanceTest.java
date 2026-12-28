package com.cdp.acceptance.exportcoreapi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

/** export.md §4：分頁下載完整、中途失敗與到期時中斷連線、先記紀錄才給檔案（真的起伺服器）。 */
@ExtendWith(OutputCaptureExtension.class)
class DownloadAcceptanceTest extends ExportBase {

    /** 超過兩頁（每頁 5,000 列），每列約 2 KB：第一頁就大於用戶端與核心的緩衝。 */
    private static final int PEOPLE = 12_000;

    private static final int BLOB = 2_000;

    private String largeExport(String group) throws Exception {
        String blob = ensureField("export_blob", "大欄位", "STRING", "PUBLIC");
        String id = create(bulkAudience(group, PEOPLE, BLOB), List.of("MEMBER_ID"), List.of(blob));
        assertThat(ready(id).path("counts").path("exported").asInt()).isEqualTo(PEOPLE);
        return id;
    }

    /** 先讀一小段（伺服器已開始送），做 action，再把剩下的讀完。 */
    private static byte[] readInTwoSteps(InputStream in, Runnable action, ByteArrayOutputStream out)
            throws IOException {
        out.write(in.readNBytes(1024));
        action.run();
        in.transferTo(out);
        return out.toByteArray();
    }

    @Test
    void largeList_isDownloadedCompletely_eachPersonOnce_inStableOrder() throws Exception {
        String g = "g" + uniq();
        String id = largeExport(g);

        List<String> rows = lines(csv(id));

        String blob = "x".repeat(BLOB);
        assertThat(rows.get(0)).isEqualTo("\"會員編號\",\"大欄位\"");
        Set<String> expected = IntStream.rangeClosed(1, PEOPLE)
                .mapToObj(i -> "\"" + g + "-" + i + "\",\"" + blob + "\"")
                .collect(Collectors.toSet());
        // 不用 containsExactlyInAnyOrder：上萬列時太慢，失敗訊息也印不完
        assertThat(rows).hasSize(PEOPLE + 1);
        assertThat(new HashSet<>(rows.subList(1, rows.size())).equals(expected)).as("每人恰好一列").isTrue();
        assertThat(lines(csv(id)).equals(rows)).as("每次下載順序相同").isTrue();
    }

    @Test
    void failureAfterSendingStarted_breaksTheConnection_andStillCountsAsADownload(CapturedOutput output)
            throws Exception {
        String g = "g" + uniq();
        String id = largeExport(g);
        // 快照少了後半：第一頁送出後才會發現列數不對
        jdbc.update("delete from audience_export_member where export_id = ? and row_no in"
                + " (select row_no from audience_export_member where export_id = ? order by row_no desc limit 6000)",
                id, id);
        assertThat(members(id)).isEqualTo(6_000);

        HttpResponse<InputStream> r = openDownload(id);
        assertThat(r.statusCode()).isEqualTo(200);
        ByteArrayOutputStream received = new ByteArrayOutputStream();
        try (InputStream in = r.body()) {
            assertThatThrownBy(() -> in.transferTo(received)).isInstanceOf(IOException.class);
        }
        assertThat(received.toString(StandardCharsets.UTF_8)).doesNotContain("problem", "request_id", "INTERNAL_ERROR");
        assertThat(events(id).size()).isEqualTo(1);
        assertThat(output.getAll()).doesNotContain(g + "-1", "x".repeat(100));
    }

    @Test
    void retentionReachedDuringDownload_breaksTheConnection() throws Exception {
        String g = "g" + uniq();
        String id = largeExport(g);
        var expiresAt = time(export(id), "expires_at");

        HttpResponse<InputStream> r = openDownload(id);
        assertThat(r.statusCode()).isEqualTo(200);
        ByteArrayOutputStream received = new ByteArrayOutputStream();
        try (InputStream in = r.body()) {
            assertThatThrownBy(() -> readInTwoSteps(in, () -> clock.set(expiresAt), received))
                    .isInstanceOf(IOException.class);
        }
        assertThat(received.toString(StandardCharsets.UTF_8).split("\r\n").length).isLessThan(PEOPLE + 1);
    }

    @Test
    void csvDeadlineReachedDuringDownload_stillSendsTheWholeFile() throws Exception {
        String g = "g" + uniq();
        String id = largeExport(g);
        var deadline = time(export(id), "csv_expires_at");

        HttpResponse<InputStream> r = openDownload(id);
        assertThat(r.statusCode()).isEqualTo(200);
        ByteArrayOutputStream received = new ByteArrayOutputStream();
        try (InputStream in = r.body()) {
            readInTwoSteps(in, () -> clock.set(deadline), received);
        }
        assertThat(lines(received.toString(StandardCharsets.UTF_8))).hasSize(PEOPLE + 1);
    }

    @Test
    void noFile_whenTheDownloadCannotBeRecorded() throws Exception {
        String g = "g" + uniq();
        String member = "secret-" + uniq();
        person(g, obj(), ident("MEMBER_ID", member));
        String id = create(audienceOf(g), List.of("MEMBER_ID"), List.of());
        ready(id);
        injectFault("audience_export_event", "insert", "23514");

        HttpResponse<byte[]> r = download(id);

        assertThat(r.statusCode()).isGreaterThanOrEqualTo(400);
        assertThat(new String(r.body(), StandardCharsets.UTF_8)).doesNotContain(member, "會員編號");
        assertThat(count("select count(*) from audience_export_event where export_id = ?", id)).isZero();
    }
}
