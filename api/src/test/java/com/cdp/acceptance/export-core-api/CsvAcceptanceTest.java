package com.cdp.acceptance.exportcoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URLDecoder;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

/** export.md §4：值的寫法與公式防護（逐位元組）、欄名、回應標頭與檔名。 */
class CsvAcceptanceTest extends ExportBase {

    private static final String VALUE_KEY = "csv_val";
    private static final String VALUE_HEADER = "測試值";

    /** 屬性的 JSON 原值（null = 沒有這個鍵）→ CSV 裡那一格的內容。 */
    static Stream<Arguments> cells() {
        return Stream.of(
                // 契約 §4 對照表
                cell(str("=1+1"), "\"'=1+1\""),
                cell(str("+886912345678"), "\"+886912345678\""),
                cell(str("@SUM(A1)"), "\"'@SUM(A1)\""),
                cell(str("-5"), "\"-5\""),
                cell(str(" =1+1"), "\"' =1+1\""),
                cell(str("-"), "\"'-\""),
                cell(str("＝1+1"), "\"'＝1+1\""),
                cell(str("王\"小\"明, A"), "\"王\"\"小\"\"明, A\""),
                cell(str("+1+cmd|' /C calc'!A0"), "\"'+1+cmd|' /C calc'!A0\""),
                cell("[\"a\",\"b\"]", "\"[\"\"a\"\",\"\"b\"\"]\""),
                // 規則的其他情形
                cell(str("+1"), "\"+1\""),
                cell(str("-12.50"), "\"-12.50\""),
                cell(str("+1."), "\"'+1.\""),
                cell(str("-1e5"), "\"'-1e5\""),
                cell(str("－5"), "\"'－5\""),
                cell(str("＋886"), "\"'＋886\""),
                cell(str("＠x"), "\"'＠x\""),
                cell(str(" +886912345678"), "\"' +886912345678\""),
                cell(str("\u3000=1"), "\"'\u3000=1\""),
                cell(str("\u00A0+a"), "\"'\u00A0+a\""),
                cell(str("\u200B@a"), "\"'\u200B@a\""),
                cell(str("\u2028=1"), "\"'\u2028=1\""),
                cell(str("\u0001=1"), "\"'\u0001=1\""),
                cell(str("\tabc"), "\"'\tabc\""),
                cell(str("\rabc"), "\"'\rabc\""),
                cell(str("\nabc"), "\"'\nabc\""),
                cell(str("  abc"), "\"  abc\""),
                cell(str("a=1"), "\"a=1\""),
                cell(str("第一行\r\n第二行"), "\"第一行\r\n第二行\""),
                cell(str(""), "\"\""),
                cell("-5", "\"-5\""),
                cell("9007199254740993", "\"9007199254740993\""),
                cell("0.1000000000000000000001", "\"0.1000000000000000000001\""),
                cell("true", "\"true\""),
                cell("[1,2.5,\"x, y\"]", "\"[1,2.5,\"\"x, y\"\"]\""),
                cell("{\"a\":[1,2]}", "\"{\"\"a\"\":[1,2]}\""),
                cell("null", ""),
                cell(null, ""));
    }

    private static Arguments cell(String json, String expected) {
        return Arguments.of(json, expected);
    }

    private static String str(String value) {
        return JSON.writeValueAsString(value);
    }

    @ParameterizedTest(name = "[{index}] {0}")
    @MethodSource("cells")
    void cellIsWrittenExactly(String json, String expected) throws Exception {
        String field = ensureField(VALUE_KEY, VALUE_HEADER, "STRING", "PUBLIC");
        String g = "g" + uniq();
        String member = "m" + uniq();
        String profile = person(g, obj(), ident("MEMBER_ID", member));
        if (json != null) {
            jdbc.update("update profile set attributes = jsonb_set(attributes, '{csv_val}', ?::jsonb)"
                    + " where profile_id = ?", json, profile);
        }
        String id = create(audienceOf(g), List.of("MEMBER_ID"), List.of(field));
        ready(id);

        byte[] body = download(id).body();

        String file = BOM + "\"會員編號\",\"測試值\"\r\n\"" + member + "\"," + expected + "\r\n";
        assertThat(new String(body, StandardCharsets.UTF_8)).isEqualTo(file);
        assertThat(body).isEqualTo(file.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void identifierValuesAreGuardedToo_andPhonesStayAsNumbers() throws Exception {
        String g = "g" + uniq();
        String u = uniq();
        person(g, obj(), ident("EMAIL", "=a" + u + "@x.com"), ident("PHONE", "0912-345-678"));
        String id = create(audienceOf(g), List.of("EMAIL", "PHONE"), List.of());
        ready(id);
        assertThat(lines(csv(id))).containsExactly(
                "\"Email\",\"手機\"", "\"'=a" + u + "@x.com\",\"+886912345678\"");
    }

    @Test
    void headers_areGuarded_andDuplicatesGetTheKey() throws Exception {
        String danger = ensureField("hdr_danger", "=危險欄名", "STRING", "PUBLIC");
        String phone = ensureField("hdr_mobile", "手機", "STRING", "PUBLIC");
        String mail = ensureField("hdr_mail", "email", "STRING", "PUBLIC");
        String g = "g" + uniq();
        String u = uniq();
        person(g, obj("hdr_mobile", "v1"), ident("EMAIL", u + "@x.com"));
        String id = create(audienceOf(g), List.of("EMAIL", "PHONE"), List.of(danger, phone, mail));
        var export = ready(id);

        assertThat(export.path("columns").get(2).path("header").asString()).isEqualTo("=危險欄名");
        assertThat(lines(csv(id))).containsExactly(
                "\"Email\",\"手機\",\"'=危險欄名\",\"手機（hdr_mobile）\",\"email（hdr_mail）\"",
                "\"" + u + "@x.com\",,,\"v1\",");
    }

    @Test
    void responseHeaders_andFileName() throws Exception {
        String g = "g" + uniq();
        person(g, obj(), ident("MEMBER_ID", "m" + uniq()));
        String name = "高價值 a\\b/c:d*e?f\"g<h>i|j+k%" + uniq();
        String segment = audience(name, groupIs(g));
        // 控制字元直接寫進資料庫，不依賴受眾 API 收不收
        jdbc.update("update audience set name = ? where segment_id = ?", "\u0001\t" + name, segment);
        String id = create(segment, List.of("MEMBER_ID"), List.of());
        ready(id);
        jdbc.update("update audience set name = ? where segment_id = ?", "之後改名" + uniq(), segment);

        HttpResponse<byte[]> r = download(id);

        assertThat(r.statusCode()).isEqualTo(200);
        assertThat(r.headers().firstValue("Content-Type").orElse("").toLowerCase().replace(" ", ""))
                .isEqualTo("text/csv;charset=utf-8");
        assertThat(r.headers().firstValue("Cache-Control").orElse("")).contains("no-store");
        String disposition = r.headers().firstValue("Content-Disposition").orElse("");
        assertThat(disposition).startsWith("attachment").contains("filename=\"export-" + id + ".csv\"");
        Matcher m = Pattern.compile("filename\\*=(?i:utf-8)''([^;\\s]+)").matcher(disposition);
        assertThat(m.find()).as(disposition).isTrue();
        assertThat(m.group(1)).matches("[A-Za-z0-9!#$&+\\-.^_`|~%]+");
        // 日期取平台時區（台北 6/16），不是 UTC 的 6/15
        String expected = "__" + name.replaceAll("[\\\\/:*?\"<>|]", "_") + "-20260616.csv";
        assertThat(URLDecoder.decode(m.group(1).replace("+", "%2B"), StandardCharsets.UTF_8)).isEqualTo(expected);
    }
}
