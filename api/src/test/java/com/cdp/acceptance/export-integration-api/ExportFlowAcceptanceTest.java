package com.cdp.acceptance.exportoutboundapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** 布告欄 v0.5.0 驗收條件 4（匯出部分）、5、6：串起來的流程。人數與名單都是照造的資料手算。 */
class ExportFlowAcceptanceTest extends ExportFlowBase {

    private static final String SHARED_AT = "select shared_at from outbound.list where list_id = '%s'";

    private Map<String, Object> inGroup(String group, Object... kv) {
        Map<String, Object> attributes = obj(kv);
        attributes.put(GROUP_KEY, group);
        return attributes;
    }

    private static LandingRow landingRow(Map<String, Object> attributes, String email, String memberId) {
        return new LandingRow(List.of(ident("EMAIL", email), ident("MEMBER_ID", memberId)), attributes);
    }

    // ---------- 4：封鎖 ----------

    @Test
    void uploadedBeforeTheyExist_thenLanded_areNotInTheListCsvOrOutbound() throws Exception {
        String g = "g" + uniq();
        String u = uniq();
        String blocked1 = "blocked1-" + u + "@example.com";
        String blocked2 = "blocked2-" + u + "@example.com";
        String free = "free-" + u + "@example.com";
        String outsider = "outsider-" + u + "@example.com";
        String editor = AuthHttp.loginNewUser(port, "EDITOR");

        JsonNode uploaded = ok(as(editor, "POST", "/api/v1/suppression-imports",
                obj("type", "EMAIL", "values", List.of(blocked1, blocked2))), 201);
        assertThat(uploaded.path("result").path("unmatched").asInt()).as("上傳時平台還不認得").isEqualTo(2);
        assertThat(count("select count(*) from profile_identifier where id_value in (?, ?)", blocked1, blocked2))
                .isZero();

        land(createSender(), List.of(
                landingRow(inGroup(g), blocked1, "A-" + u),
                landingRow(inGroup(g), blocked2, "B-" + u),
                landingRow(inGroup(g), free, "C-" + u),
                landingRow(inGroup("other" + u), outsider, "E-" + u)));
        person(g, obj(), ident("MEMBER_ID", "D-" + u));
        assertThat(suppressed(profileOf("EMAIL", blocked1))).isTrue();
        assertThat(suppressed(profileOf("EMAIL", blocked2))).isTrue();
        assertThat(suppressed(profileOf("EMAIL", free))).isFalse();

        // 分組裡 A B C D 四位，A B 被封鎖，剩 C D
        String id = create(audienceOf(g), List.of("MEMBER_ID"), List.of());
        JsonNode counts = awaitReady(id).path("counts");
        assertThat(counts.path("members").asInt()).isEqualTo(4);
        assertThat(counts.path("suppressed").asInt()).isEqualTo(2);
        assertThat(counts.path("no_identifier").asInt()).isZero();
        assertThat(counts.path("exported").asInt()).isEqualTo(2);
        assertThat(detail(id).path("suppressed_since").asInt(-1)).isZero();

        List<String> expected = List.of("C-" + u, "D-" + u);
        assertThat(csvMembers(id)).isEqualTo(expected);
        Reader reader = createReaderByScript();
        share(id, reader.name());
        try (Connection c = connect(reader)) {
            assertThat(memberIds(c, id)).isEqualTo(expected);
        }
    }

    @Test
    void optOutArrivingFromLandingAfterTheList_isWithheld_untilAnAdminLifts() throws Exception {
        String g = "g" + uniq();
        String u = uniq();
        String optOut = "optout_" + u;
        String fieldId = ensureField(optOut, "退訂" + u, "STRING", "PUBLIC");
        ok(as(admin(), "POST", "/api/v1/suppression-rules",
                obj("field_id", fieldId, "values", List.of("yes"))), 201);
        Sender sender = createSender();
        String leaving = "leaving-" + u + "@example.com";
        land(sender, List.of(
                landingRow(inGroup(g, optOut, "no"), leaving, "A-" + u),
                landingRow(inGroup(g, optOut, "no"), "b-" + u + "@example.com", "B-" + u),
                landingRow(inGroup(g, optOut, "no"), "c-" + u + "@example.com", "C-" + u)));
        String id = create(audienceOf(g), List.of("MEMBER_ID"), List.of());
        JsonNode counts = awaitReady(id).path("counts");
        assertThat(counts.path("exported").asInt()).isEqualTo(3);
        Reader reader = createReaderByScript();
        share(id, reader.name());

        List<String> all = List.of("A-" + u, "B-" + u, "C-" + u);
        List<String> without = List.of("B-" + u, "C-" + u);
        try (Connection c = connect(reader)) {
            assertThat(csvMembers(id)).isEqualTo(all);
            assertThat(memberIds(c, id)).isEqualTo(all);

            land(sender, List.of(landingRow(Map.of(optOut, "yes"), leaving, "A-" + u)));
            String profileId = profileOf("EMAIL", leaving);
            assertThat(suppressed(profileId)).isTrue();

            assertThat(csvMembers(id)).isEqualTo(without);
            assertThat(memberIds(c, id)).isEqualTo(without);
            JsonNode d = detail(id);
            assertThat(d.path("export").path("counts")).as("快照人數不變").isEqualTo(counts);
            assertThat(d.path("suppressed_since").asInt(-1)).as("3 - 1 = 現在輸出 2 列").isEqualTo(1);

            lift(profileId);
            assertThat(csvMembers(id)).isEqualTo(all);
            assertThat(memberIds(c, id)).isEqualTo(all);
            assertThat(detail(id).path("suppressed_since").asInt(-1)).isZero();
        }
    }

    // ---------- CSV 與出件區 ----------

    @Test
    void csvAndTheThreeWaysToRead_giveTheSamePeopleAndValues() throws Exception {
        String g = "g" + uniq();
        String u = uniq();
        String cityKey = "city_" + u;
        String pointsKey = "points_" + u;
        String vipKey = "vip_" + u;
        List<String> attributes = List.of(
                ensureField(cityKey, "城市" + u, "STRING", "PUBLIC"),
                ensureField(pointsKey, "點數" + u, "NUMBER", "INTERNAL"),
                ensureField(vipKey, "貴賓" + u, "BOOLEAN", "PUBLIC"));

        person(g, obj(cityKey, "台北,\"中山\"", pointsKey, 1200.5, vipKey, true),
                ident("EMAIL", "a-" + u + "@example.com"), ident("PHONE", "0912000001"), ident("MEMBER_ID", "A-" + u));
        person(g, obj(cityKey, "高雄", pointsKey, 0, vipKey, false),
                ident("EMAIL", "b-" + u + "@example.com"), ident("MEMBER_ID", "B-" + u));
        person(g, obj(cityKey, ""), ident("PHONE", "0912000003"));
        person(g, obj(pointsKey, -5), ident("MEMBER_ID", "D-" + u));
        person(g, obj(), ident("EMAIL", "e-" + u + "@example.com"));
        String marked = person(g, obj(cityKey, "台南"), ident("MEMBER_ID", "F-" + u));
        suppressProfile(marked);
        person(g, obj(cityKey, "花蓮"));

        String id = create(audienceOf(g), List.of("EMAIL", "PHONE", "MEMBER_ID"), attributes);
        JsonNode counts = awaitReady(id).path("counts");
        assertThat(counts.path("members").asInt()).isEqualTo(7);
        assertThat(counts.path("suppressed").asInt()).isEqualTo(1);
        assertThat(counts.path("no_identifier").asInt()).isEqualTo(1);
        assertThat(counts.path("exported").asInt()).isEqualTo(5);

        List<String> expected = List.of(
                row("a-" + u + "@example.com", "+886912000001", "A-" + u, "台北,\"中山\"", "1200.5", "true"),
                row("b-" + u + "@example.com", null, "B-" + u, "高雄", "0", "false"),
                row(null, "+886912000003", null, "", null, null),
                row(null, null, "D-" + u, null, "-5", null),
                row("e-" + u + "@example.com", null, null, null, null, null));

        String csv = csv(id);
        assertThat(lines(csv).get(0))
                .isEqualTo("\"Email\",\"手機\",\"會員編號\",\"城市" + u + "\",\"點數" + u + "\",\"貴賓" + u + "\"");
        assertThat(csvRows(csv)).as("CSV").containsExactlyInAnyOrderElementsOf(expected);

        Reader reader = createReaderByScript();
        share(id, reader.name());
        String select = "select identifiers ->> 'EMAIL' as email, identifiers ->> 'PHONE' as phone,"
                + " identifiers ->> 'MEMBER_ID' as member_id, attributes ->> '" + cityKey + "' as city,"
                + " attributes ->> '" + pointsKey + "' as points, attributes ->> '" + vipKey + "' as vip"
                + " from outbound.list_member where list_id = '" + id + "'";
        try (Connection c = connect(reader)) {
            assertThat(tuples(rows(c, select))).as("讀法 1：一個查詢").containsExactlyInAnyOrderElementsOf(expected);

            List<String> fetched = new ArrayList<>();
            c.setAutoCommit(false);
            execute(c, "declare c cursor for " + select);
            for (int i = 0; i < 10; i++) {
                List<String> page = tuples(rows(c, "fetch 2 from c"));
                if (page.isEmpty()) break;
                fetched.addAll(page);
            }
            c.commit();
            c.setAutoCommit(true);
            assertThat(fetched).as("讀法 2：cursor").containsExactlyInAnyOrderElementsOf(expected);

            int max = Integer.parseInt(rows(c, "select max(row_no) as m from outbound.list_member where list_id = '"
                            + id + "'")
                    .get(0)
                    .get("m"));
            assertThat(max).isBetween(5, 100);
            List<String> ranged = new ArrayList<>();
            for (int from = 0; from < max; from += 2) {
                ranged.addAll(tuples(rows(c, select + " and row_no > " + from + " and row_no <= " + (from + 2))));
            }
            assertThat(ranged).as("讀法 3：row_no 區間").containsExactlyInAnyOrderElementsOf(expected);
        }
    }

    // ---------- 6：只讀得到指定的名單 ----------

    private String listWith(String... memberIds) throws Exception {
        String g = "g" + uniq();
        for (String m : memberIds) person(g, obj(), ident("MEMBER_ID", m));
        String id = create(audienceOf(g), List.of("MEMBER_ID"), List.of());
        awaitReady(id);
        return id;
    }

    private static List<String> allReadable(Connection c) throws SQLException {
        return rows(c, "select list_id, identifiers ->> 'MEMBER_ID' as m from outbound.list_member").stream()
                .map(r -> r.get("list_id") + " " + r.get("m"))
                .sorted()
                .toList();
    }

    @Test
    void eachScriptAccount_readsOnlyWhatWasSharedWithIt() throws Exception {
        String u = uniq();
        String first = listWith("a1-" + u, "a2-" + u);
        String second = listWith("b1-" + u);
        String neverShared = listWith("n1-" + u);
        Reader one = createReaderByScript();
        Reader two = createReaderByScript();
        Reader nothing = createReaderByScript();
        share(first, one.name());
        share(second, two.name());

        try (Connection c1 = connect(one); Connection c2 = connect(two); Connection c3 = connect(nothing)) {
            assertThat(lists(c1)).containsExactly(first);
            assertThat(allReadable(c1)).containsExactly(first + " a1-" + u, first + " a2-" + u);
            assertThat(lists(c2)).containsExactly(second);
            assertThat(allReadable(c2)).containsExactly(second + " b1-" + u);
            assertThat(memberIds(c1, second)).isEmpty();
            assertThat(memberIds(c1, neverShared)).isEmpty();
            assertThat(memberIds(c2, first)).isEmpty();
            assertThat(lists(c3)).isEmpty();
            assertThat(allReadable(c3)).isEmpty();
            assertNoPermission(c1, "select 1 from public.audience_export_member");
            assertNoPermission(c1, "select 1 from public.profile");

            unshare(first, one.name());
            assertThat(lists(c1)).isEmpty();
            assertThat(memberIds(c1, first)).isEmpty();
            assertThat(memberIds(c2, second)).as("收回一份不影響別人").containsExactly("b1-" + u);
        }
    }

    @Test
    void unsharedAndSharedAgainHalfway_theMiddleRangeIsEmpty_andSharedAtTellsTheReader() throws Exception {
        String u = uniq();
        String id = listWith("m1-" + u, "m2-" + u, "m3-" + u, "m4-" + u, "m5-" + u, "m6-" + u);
        Reader reader = createReaderByScript();
        share(id, reader.name());
        String range = "select identifiers, attributes from outbound.list_member where list_id = '" + id + "'";

        try (Connection c = connect(reader)) {
            assertThat(rows(c, "show transaction_isolation").get(0).values()).containsExactly("read committed");
            // 照契約 export.md §7 讀法 3 的順序
            List<Map<String, String>> before = rows(c, SHARED_AT.formatted(id));
            assertThat(before).hasSize(1);
            int max = Integer.parseInt(rows(c, "select max(row_no) as m from outbound.list_member where list_id = '"
                            + id + "'")
                    .get(0)
                    .get("m"));
            assertThat(max).as("造的資料要能切成三段").isBetween(6, 100);
            int step = (max + 2) / 3;
            int firstPart = rows(c, range + " and row_no > 0 and row_no <= " + step).size();

            unshare(id, reader.name());
            int middlePart = rows(c, range + " and row_no > " + step + " and row_no <= " + 2 * step).size();

            clock.set(clock.instant().plusSeconds(5));
            share(id, reader.name());
            int lastPart = rows(c, range + " and row_no > " + 2 * step + " and row_no <= " + max).size();
            List<Map<String, String>> after = rows(c, SHARED_AT.formatted(id));

            assertThat(firstPart).isPositive();
            assertThat(middlePart).as("收回期間那一段：0 列、不報錯").isZero();
            assertThat(lastPart).isPositive();
            assertThat(firstPart + lastPart).as("讀到的不完整").isLessThan(6);
            assertThat(after).as("最後仍查得到名單").hasSize(1);
            assertThat(after.get(0).get("shared_at")).as("讀取方靠這個看出不完整")
                    .isNotEqualTo(before.get(0).get("shared_at"));
        }
    }

    // ---------- 5：只有管理員能匯出 ----------

    private record Admin(String userId, String cookie) {}

    private Admin newAdmin() throws Exception {
        String email = AuthHttp.uniqueEmail();
        String userId = AuthHttp.createUserId(port, email, "ADMIN");
        return new Admin(userId, AuthHttp.login(port, email, AuthHttp.PASSWORD));
    }

    private List<Integer> recordCounts() {
        return List.of(
                count("select count(*) from audience_export"),
                count("select count(*) from audience_export_member"),
                count("select count(*) from audience_export_event"),
                count("select count(*) from audience_export_reader"));
    }

    /** 編輯者、檢視者打匯出的每個端點都是 403，打完什麼紀錄都沒有多、也沒有少。 */
    private void assertAllDenied(List<String> cookies, String segmentId, String exportId, String reader)
            throws Exception {
        List<Integer> before = recordCounts();
        String base = "/api/v1/exports/" + exportId;
        for (String cookie : cookies) {
            List<Resp> responses = List.of(
                    as(cookie, "POST", "/api/v1/exports/preview",
                            obj("segment_id", segmentId, "identifiers", List.of("MEMBER_ID"))),
                    createRaw(cookie, segmentId, 1, List.of("MEMBER_ID"), List.of()),
                    as(cookie, "GET", "/api/v1/exports", null),
                    as(cookie, "GET", base, null),
                    as(cookie, "GET", base + "/events", null),
                    as(cookie, "GET", base + "/csv", null),
                    as(cookie, "GET", "/api/v1/outbound-readers", null),
                    as(cookie, "PUT", base + "/readers/" + reader, null),
                    as(cookie, "DELETE", base + "/readers/" + reader, null));
            for (Resp r : responses) assertProblem(r, 403, "FORBIDDEN");
        }
        assertThat(recordCounts()).isEqualTo(before);
    }

    @Test
    void editorAndViewerAreRefusedAtEveryStep_andEveryAdminActionSaysWho() throws Exception {
        String g = "g" + uniq();
        person(g, obj(), ident("MEMBER_ID", "m-" + uniq()));
        String segment = audienceOf(g);
        List<String> others =
                List.of(AuthHttp.loginNewUser(port, "EDITOR"), AuthHttp.loginNewUser(port, "VIEWER"));
        Admin maker = newAdmin();
        Admin sender = newAdmin();
        Reader reader = createReaderByScript();

        assertAllDenied(others, segment, "01JXXXXXXXXXXXXXXXXXXXXXXX", reader.name());
        assertThat(recordCounts()).containsExactly(0, 0, 0, 0);

        String id;
        // 讓背景迴圈停在製作中：不然它可能在比對前後列數時寫進名單，或搶先做完、測不到製作中
        try (Held held = blockProduction()) {
            id = ok(createRaw(maker.cookie(), segment, 1, List.of("MEMBER_ID"), List.of()), 201)
                    .path("export_id")
                    .asString();
            await("production blocked", this::someoneWaitsForLock);
            assertAllDenied(others, segment, id, reader.name());
            assertThat(status(id)).isEqualTo("PREPARING");
        }
        awaitReady(id);
        assertAllDenied(others, segment, id, reader.name());

        ok(as(sender.cookie(), "PUT", "/api/v1/exports/" + id + "/readers/" + reader.name(), null), 200);
        Resp downloaded = as(sender.cookie(), "GET", "/api/v1/exports/" + id + "/csv", null);
        assertThat(downloaded.status()).as(downloaded.body()).isEqualTo(200);
        JsonNode shared = export(id);
        assertThat(shared.path("created_by").path("user_id").asString()).isEqualTo(maker.userId());
        assertThat(shared.path("readers").get(0).path("shared_by").path("user_id").asString())
                .isEqualTo(sender.userId());

        assertAllDenied(others, segment, id, reader.name());
        try (Connection c = connect(reader)) {
            assertThat(lists(c)).as("被拒絕的收回沒有生效").containsExactly(id);
        }

        ok(as(maker.cookie(), "DELETE", "/api/v1/exports/" + id + "/readers/" + reader.name(), null), 200);
        assertAllDenied(others, segment, id, reader.name());
        try (Connection c = connect(reader)) {
            assertThat(lists(c)).as("被拒絕的放出沒有生效").isEmpty();
        }

        List<String> log = new ArrayList<>();
        events(id).forEach(e -> log.add(e.path("action").asString() + " "
                + e.path("actor").path("user_id").asString() + " "
                + (e.path("reader").isNull() ? "-" : e.path("reader").asString())));
        assertThat(log).containsExactlyInAnyOrder(
                "SHARED " + sender.userId() + " " + reader.name(),
                "DOWNLOADED " + sender.userId() + " -",
                "UNSHARED " + maker.userId() + " " + reader.name());
    }

    // ---------- 保留期限 ----------

    @Test
    void afterSevenDaysOnlyOutboundReads_after180DaysNothing_andTheRecordStays() throws Exception {
        String u = uniq();
        String id = listWith("m1-" + u, "m2-" + u);
        JsonNode made = export(id);
        Instant snapshotAt = time(made, "snapshot_at");
        assertThat(Duration.between(snapshotAt, time(made, "csv_expires_at"))).isEqualTo(Duration.ofDays(7));
        assertThat(Duration.between(snapshotAt, time(made, "expires_at"))).isEqualTo(Duration.ofDays(180));
        Reader reader = createReaderByScript();
        share(id, reader.name());
        csv(id);
        JsonNode eventsBefore = events(id);
        List<String> both = List.of("m1-" + u, "m2-" + u);

        try (Connection c = connect(reader)) {
            // 等同過了 7 天多：CSV 期限已過，快照期限還沒
            expireInDatabase(id, "172 days");
            clock.set(Instant.now());
            assertProblem(as(admin(), "GET", "/api/v1/exports/" + id + "/csv", null), 409, "EXPORT_CSV_EXPIRED");
            assertThat(export(id).path("status").asString()).isEqualTo("READY");
            assertThat(export(id).path("csv_available").asBoolean()).isFalse();
            assertThat(memberIds(c, id)).isEqualTo(both);
            assertThat(members(id)).isEqualTo(2);

            // 等同過了 180 天
            expireInDatabase(id, "-1 minute");
            clock.set(Instant.now());
            assertThat(lists(c)).isEmpty();
            assertThat(memberIds(c, id)).isEmpty();
            assertProblem(as(admin(), "GET", "/api/v1/exports/" + id + "/csv", null), 409, "EXPORT_CSV_EXPIRED");

            await("背景迴圈刪除到期名單", () -> purged(id));
            assertThat(members(id)).as("內容真的刪除").isZero();
            assertThat(memberIds(c, id)).isEmpty();
        }

        JsonNode after = export(id);
        assertThat(after.path("status").asString()).isEqualTo("EXPIRED");
        assertThat(after.path("purged_at").isNull()).isFalse();
        for (String kept : List.of("segment_id", "segment_name", "segment_version", "counts", "columns",
                "created_by", "created_at")) {
            assertThat(after.path(kept)).as(kept).isEqualTo(made.path(kept));
        }
        assertThat(after.path("counts").path("exported").asInt()).isEqualTo(2);
        assertThat(events(id)).isEqualTo(eventsBefore);
        assertThat(eventsBefore.size()).as("一次放出、一次下載").isEqualTo(2);
    }

    // ---------- 高度敏感 ----------

    @Test
    void fieldRaisedToRestrictedAfterPressingExport_thisListKeepsIt_theNextCannotPickIt() throws Exception {
        String g = "g" + uniq();
        String u = uniq();
        String key = "secret_" + u;
        String field = ensureField(key, "代號" + u, "STRING", "PUBLIC");
        person(g, obj(key, "V-" + u), ident("MEMBER_ID", "m-" + u));
        String segment = audienceOf(g);

        String id;
        // 讓背景迴圈停在製作中，確定改敏感等級時名單還沒做好
        try (Held held = blockProduction()) {
            id = create(segment, List.of("MEMBER_ID"), List.of(field));
            await("production blocked", this::someoneWaitsForLock);
            ok(key("PATCH", "/api/v1/fields/" + field,
                    obj("display_name", "代號" + u, "data_type", "STRING", "sensitivity", "RESTRICTED")), 200);
            assertThat(status(id)).isEqualTo("PREPARING");
        }
        awaitReady(id);

        assertThat(csvRows(csv(id))).containsExactly(row("m-" + u, "V-" + u));
        Reader reader = createReaderByScript();
        share(id, reader.name());
        try (Connection c = connect(reader)) {
            assertThat(tuples(rows(c, "select identifiers ->> 'MEMBER_ID' as m, attributes ->> '" + key
                            + "' as v from outbound.list_member where list_id = '" + id + "'")))
                    .containsExactly(row("m-" + u, "V-" + u));
        }

        List<Integer> before = recordCounts();
        Resp refused = createRaw(admin(), segment, 1, List.of("MEMBER_ID"), List.of(field));
        assertProblem(refused, 400, "VALIDATION_FAILED");
        assertThat(refused.json().path("errors").get(0).path("field").asString()).isEqualTo("attributes[0]");
        assertThat(refused.json().path("errors").get(0).path("message").asString()).contains("高度敏感");
        assertThat(recordCounts()).isEqualTo(before);

        String next = create(segment, List.of("MEMBER_ID"), List.of());
        awaitReady(next);
        assertThat(csvRows(csv(next))).containsExactly(row("m-" + u));
    }
}
