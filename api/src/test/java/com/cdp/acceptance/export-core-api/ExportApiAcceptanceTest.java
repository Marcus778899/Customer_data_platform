package com.cdp.acceptance.exportcoreapi;

import static com.cdp.acceptance.security.AuthHttp.ADMIN_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** export.md §2、§3：角色與 session 限定、建立的回應與檢查順序、清單、紀錄。 */
class ExportApiAcceptanceTest extends ExportBase {

    private static final String UNKNOWN = "01JXXXXXXXXXXXXXXXXXXXXXXX";

    private String oneMember() throws Exception {
        String group = "g" + uniq();
        person(group, obj(), ident("MEMBER_ID", "m-" + uniq()));
        return audienceOf(group);
    }

    // ---------- 角色 ----------

    @Test
    void previewCreateDownloadAndReaders_rejectAdminKey_andDownloadsAreNotRecorded() throws Exception {
        String segment = oneMember();
        String id = create(segment, List.of("MEMBER_ID"), List.of());
        ready(id);
        assertProblem(key("POST", "/api/v1/exports/preview",
                obj("segment_id", segment, "identifiers", List.of())), 403, "FORBIDDEN");
        assertProblem(key("POST", "/api/v1/exports", obj("segment_id", segment, "segment_version", 1,
                "identifiers", List.of("MEMBER_ID"), "attributes", List.of())), 403, "FORBIDDEN");
        assertProblem(key("GET", "/api/v1/exports/" + id + "/csv", null), 403, "FORBIDDEN");
        assertProblem(key("PUT", "/api/v1/exports/" + id + "/readers/agency_a", null), 403, "FORBIDDEN");
        assertProblem(key("DELETE", "/api/v1/exports/" + id + "/readers/agency_a", null), 403, "FORBIDDEN");
        assertThat(events(id).size()).isZero();
        assertThat(count("select count(*) from audience_export")).isEqualTo(1);

        assertThat(ok(key("GET", "/api/v1/exports", null), 200).path("items").size()).isEqualTo(1);
        assertThat(ok(key("GET", "/api/v1/exports/" + id, null), 200).path("export").path("export_id").asString())
                .isEqualTo(id);
        ok(key("GET", "/api/v1/exports/" + id + "/events", null), 200);
    }

    @Test
    void editorAndViewer_cannotUseAnyExportEndpoint() throws Exception {
        String segment = oneMember();
        String id = create(segment, List.of("MEMBER_ID"), List.of());
        ready(id);
        for (String role : List.of("EDITOR", "VIEWER")) {
            String cookie = AuthHttp.loginNewUser(port, role);
            assertProblem(createRaw(cookie, segment, 1, List.of("MEMBER_ID"), List.of()), 403, "FORBIDDEN");
            assertProblem(as(cookie, "POST", "/api/v1/exports/preview",
                    obj("segment_id", segment, "identifiers", List.of())), 403, "FORBIDDEN");
            for (String path : List.of("", "/" + id, "/" + id + "/events", "/" + id + "/csv")) {
                assertProblem(as(cookie, "GET", "/api/v1/exports" + path, null), 403, "FORBIDDEN");
            }
        }
        assertThat(events(id).size()).isZero();
    }

    @Test
    void headOnCsv_is405_andRecordsNothing() throws Exception {
        String id = create(oneMember(), List.of("MEMBER_ID"), List.of());
        ready(id);
        Resp head = AuthHttp.session(port, "HEAD", "/api/v1/exports/" + id + "/csv", admin(), null);
        assertThat(head.status()).isEqualTo(405);
        Resp bearer = AuthHttp.bearer(port, "HEAD", "/api/v1/exports/" + id + "/csv", ADMIN_KEY, null);
        assertThat(bearer.status()).isIn(403, 405);
        assertThat(events(id).size()).isZero();
    }

    // ---------- 建立 ----------

    @Test
    void create_returnsPreparingExport_withColumnsInContractOrder() throws Exception {
        String group = "g" + uniq();
        person(group, obj(), ident("EMAIL", uniq() + "@example.com"));
        String name = "高價值" + uniq();
        String segment = audience(name, groupIs(group));
        String tier = ensureField("api_tier", "會員等級" + uniq(), "STRING", "PUBLIC");
        String city = ensureField("api_city", "城市" + uniq(), "STRING", "PII");
        String email = AuthHttp.uniqueEmail();
        String userId = AuthHttp.createUserId(port, email, "ADMIN");
        String cookie = AuthHttp.login(port, email, AuthHttp.PASSWORD);

        JsonNode e = ok(createRaw(cookie, segment, 1, List.of("PHONE", "EMAIL"), List.of(city, tier)), 201);

        assertThat(e.path("export_id").asString()).hasSize(26);
        assertThat(e.path("segment_id").asString()).isEqualTo(segment);
        assertThat(e.path("segment_name").asString()).isEqualTo(name);
        assertThat(e.path("segment_version").asInt()).isEqualTo(1);
        assertThat(e.path("status").asString()).isEqualTo("PREPARING");
        for (String field : List.of("failure", "counts", "snapshot_at", "csv_expires_at", "expires_at", "purged_at")) {
            assertThat(e.has(field)).as(field).isTrue();
            assertThat(e.path(field).isNull()).as(field).isTrue();
        }
        assertThat(e.path("csv_available").asBoolean()).isFalse();
        assertThat(e.path("readers").isArray()).isTrue();
        assertThat(e.path("readers").size()).isZero();
        assertThat(e.path("created_at").asString()).isNotBlank();
        assertThat(e.path("created_by").path("user_id").asString()).isEqualTo(userId);
        assertThat(e.path("created_by").path("display_name").asString()).isEqualTo("QA ADMIN");

        JsonNode columns = e.path("columns");
        List<String> keys = new ArrayList<>();
        columns.forEach(c -> keys.add(c.path("kind").asString() + ":" + c.path("key").asString()));
        assertThat(keys).containsExactly(
                "IDENTIFIER:EMAIL", "IDENTIFIER:PHONE", "ATTRIBUTE:api_city", "ATTRIBUTE:api_tier");
        assertThat(columns.get(0).path("header").asString()).isEqualTo("Email");
        assertThat(columns.get(1).path("header").asString()).isEqualTo("手機");
        for (String field : List.of("field_id", "data_type", "sensitivity")) {
            assertThat(columns.get(0).path(field).isNull()).as(field).isTrue();
        }
        assertThat(columns.get(2).path("field_id").asString()).isEqualTo(city);
        assertThat(columns.get(2).path("data_type").asString()).isEqualTo("STRING");
        assertThat(columns.get(2).path("sensitivity").asString()).isEqualTo("PII");
    }

    @Test
    void invalidRequests_are400_andWriteNothing() throws Exception {
        String segment = oneMember();
        String cookie = admin();
        String active = ensureField("api_ok", "可匯出" + uniq(), "STRING", "PUBLIC");
        String disabled = ensureField("api_off_" + uniq(), "停用欄" + uniq(), "STRING", "PUBLIC");
        ok(key("PATCH", "/api/v1/fields/" + disabled, obj("status", "DISABLED")), 200);
        String eventName = "export_evt_" + uniq();
        ok(key("POST", "/api/v1/event-definitions",
                obj("event_name", eventName, "display_name", "事件" + uniq())), 201);
        String eventField = ok(key("POST", "/api/v1/fields", obj("scope", "EVENT", "event_name", eventName,
                        "key", "amount", "display_name", "金額", "data_type", "NUMBER", "sensitivity", "PUBLIC")), 201)
                .path("field_id").asString();

        Map<String, Object> valid = obj("segment_id", segment, "segment_version", 1,
                "identifiers", List.of("MEMBER_ID"), "attributes", List.of());
        Map<String, Object> noAttributes = new LinkedHashMap<>(valid);
        noAttributes.remove("attributes");
        List<String> tooMany = new ArrayList<>();
        for (int i = 0; i < 51; i++) tooMany.add(ensureField("api_many_" + i, "大量欄位" + i, "STRING", "PUBLIC"));

        List<Map<String, Object>> bad = new ArrayList<>();
        bad.add(noAttributes);
        bad.add(with(valid, "identifiers", List.of()));
        bad.add(with(valid, "identifiers", List.of("MEMBER_ID", "MEMBER_ID")));
        bad.add(with(valid, "identifiers", List.of("FAX")));
        bad.add(with(valid, "attributes", List.of(active, active)));
        bad.add(with(valid, "attributes", List.of(UNKNOWN)));
        bad.add(with(valid, "attributes", List.of(disabled)));
        bad.add(with(valid, "attributes", List.of(eventField)));
        bad.add(with(valid, "attributes", tooMany));
        // 400 先於 404
        bad.add(with(valid, "segment_id", UNKNOWN, "identifiers", List.of()));
        for (Map<String, Object> body : bad) {
            assertProblem(as(cookie, "POST", "/api/v1/exports", body), 400, "VALIDATION_FAILED");
        }
        assertThat(errorFields(as(cookie, "POST", "/api/v1/exports",
                with(valid, "attributes", List.of(active, disabled))))).contains("attributes[1]");
        assertThat(count("select count(*) from audience_export")).isZero();

        ok(as(cookie, "POST", "/api/v1/exports", with(valid, "attributes", tooMany.subList(0, 50))), 201);
    }

    @Test
    void restrictedField_cannotBeExported_butMayBeUsedByTheAudience() throws Exception {
        String secret = ensureField("api_secret", "身分證字號", "STRING", "RESTRICTED");
        person("unused", obj("api_secret", "A123"), ident("MEMBER_ID", "m-" + uniq()));
        String segment = audience("受眾" + uniq(), obj(
                "tree", obj("type", "attribute", "field", "api_secret", "operator", "EQ", "value", "A123"),
                "exclusions", List.of()));

        Resp r = createRaw(admin(), segment, 1, List.of("MEMBER_ID"), List.of(secret));
        assertProblem(r, 400, "VALIDATION_FAILED");
        assertThat(r.json().path("errors").get(0).path("field").asString()).isEqualTo("attributes[0]");
        assertThat(r.json().path("errors").get(0).path("message").asString())
                .contains("「身分證字號」是高度敏感欄位，不能匯出");

        String id = create(segment, List.of("MEMBER_ID"), List.of());
        assertThat(ready(id).path("counts").path("exported").asInt()).isEqualTo(1);
    }

    @Test
    void checksAreInContractOrder_notFound_thenVersion_thenInProgress() throws Exception {
        String segment = oneMember();
        assertProblem(createRaw(admin(), UNKNOWN, 1, List.of("MEMBER_ID"), List.of()), 404, "AUDIENCE_NOT_FOUND");
        String first = create(segment, List.of("MEMBER_ID"), List.of());
        assertProblem(createRaw(admin(), segment, 2, List.of("MEMBER_ID"), List.of()), 409, "AUDIENCE_CONFLICT");
        assertProblem(createRaw(admin(), segment, 1, List.of("EMAIL"), List.of()), 409, "EXPORT_IN_PROGRESS");
        // 別的管理員、別的受眾不受影響
        String other = AuthHttp.loginNewUser(port, "ADMIN");
        ok(createRaw(other, segment, 1, List.of("MEMBER_ID"), List.of()), 201);
        ok(createRaw(admin(), oneMember(), 1, List.of("MEMBER_ID"), List.of()), 201);
        ready(first);
        ok(createRaw(admin(), segment, 1, List.of("MEMBER_ID"), List.of()), 201);
    }

    @Test
    void twoSimultaneousCreates_makeExactlyOne() throws Exception {
        String segment = oneMember();
        String cookie = admin();
        for (int round = 0; round < 5; round++) {
            CyclicBarrier start = new CyclicBarrier(2);
            ExecutorService pool = Executors.newFixedThreadPool(2);
            try {
                List<CompletableFuture<Resp>> futures = new ArrayList<>();
                for (int i = 0; i < 2; i++) {
                    futures.add(CompletableFuture.supplyAsync(() -> {
                        try {
                            start.await(10, TimeUnit.SECONDS);
                            return createRaw(cookie, segment, 1, List.of("MEMBER_ID"), List.of());
                        } catch (Exception e) {
                            throw new IllegalStateException(e);
                        }
                    }, pool));
                }
                List<Resp> results = new ArrayList<>();
                for (CompletableFuture<Resp> f : futures) results.add(f.get(30, TimeUnit.SECONDS));
                assertThat(results).extracting(Resp::status).containsExactlyInAnyOrder(201, 409);
                assertThat(results).filteredOn(r -> r.status() == 409).allSatisfy(
                        r -> assertThat(r.code()).isEqualTo("EXPORT_IN_PROGRESS"));
            } finally {
                pool.shutdownNow();
            }
            runLoop();
            await("export done", () -> count("select count(*) from audience_export where status = 'PREPARING'") == 0);
        }
    }

    // ---------- 查詢 ----------

    @Test
    void unknownExport_is404_andNotReadyCsv_is409() throws Exception {
        for (String path : List.of("", "/events", "/csv")) {
            assertProblem(as(admin(), "GET", "/api/v1/exports/" + UNKNOWN + path, null), 404, "EXPORT_NOT_FOUND");
        }
        String id = create(oneMember(), List.of("MEMBER_ID"), List.of());
        assertProblem(as(admin(), "GET", "/api/v1/exports/" + id + "/csv", null), 409, "EXPORT_NOT_READY");
        assertThat(detail(id).path("suppressed_since").isNull()).isTrue();
        jdbc.update("update audience_export set status = 'FAILED', failure = 'PROCESSING_FAILED'"
                + " where export_id = ?", id);
        assertProblem(as(admin(), "GET", "/api/v1/exports/" + id + "/csv", null), 409, "EXPORT_NOT_READY");
        assertThat(events(id).size()).isZero();
    }

    @Test
    void list_isNewestFirst_filtersAndPages() throws Exception {
        String a = oneMember();
        String b = oneMember();
        String first = create(a, List.of("MEMBER_ID"), List.of());
        ready(first);
        clock.set(NOW.plusSeconds(10));
        String second = create(b, List.of("MEMBER_ID"), List.of());
        ready(second);
        clock.set(NOW.plusSeconds(20));
        String third = create(a, List.of("MEMBER_ID"), List.of());

        assertThat(ids("")).containsExactly(third, second, first);
        assertThat(ids("?segment_id=" + a)).containsExactly(third, first);
        assertThat(ids("?status=PREPARING")).containsExactly(third);
        assertThat(ids("?status=READY,PREPARING&segment_id=" + b)).containsExactly(second);
        assertThat(ids("?status=FAILED")).isEmpty();

        JsonNode page = ok(as(admin(), "GET", "/api/v1/exports?limit=2", null), 200);
        assertThat(page.path("items").size()).isEqualTo(2);
        JsonNode rest = ok(as(admin(), "GET",
                "/api/v1/exports?limit=2&cursor=" + page.path("next_cursor").asString(), null), 200);
        assertThat(rest.path("items").size()).isEqualTo(1);
        assertThat(rest.path("items").get(0).path("export_id").asString()).isEqualTo(first);

        for (String bad : List.of("limit=0", "limit=101", "status=DONE", "cursor=!!!")) {
            assertProblem(as(admin(), "GET", "/api/v1/exports?" + bad, null), 400, "VALIDATION_FAILED");
        }
    }

    @Test
    void events_recordEveryDownload_newestFirst_withPaging() throws Exception {
        String id = create(oneMember(), List.of("MEMBER_ID"), List.of());
        ready(id);
        clock.set(NOW.plusSeconds(60));
        csv(id);
        clock.set(NOW.plusSeconds(120));
        csv(id);

        JsonNode items = events(id);
        assertThat(items.size()).isEqualTo(2);
        assertThat(time(items.get(0), "at")).isEqualTo(NOW.plusSeconds(120));
        assertThat(time(items.get(1), "at")).isEqualTo(NOW.plusSeconds(60));
        for (JsonNode e : items) {
            assertThat(e.path("event_id").asString()).isNotBlank();
            assertThat(e.path("action").asString()).isEqualTo("DOWNLOADED");
            assertThat(e.path("reader").isNull()).isTrue();
            assertThat(e.path("actor").path("display_name").asString()).isEqualTo("QA ADMIN");
        }
        JsonNode page = ok(as(admin(), "GET", "/api/v1/exports/" + id + "/events?limit=1", null), 200);
        JsonNode rest = ok(as(admin(), "GET", "/api/v1/exports/" + id + "/events?limit=1&cursor="
                + page.path("next_cursor").asString(), null), 200);
        assertThat(time(rest.path("items").get(0), "at")).isEqualTo(NOW.plusSeconds(60));
    }

    // ---------- 工具 ----------

    private List<String> ids(String query) throws Exception {
        List<String> out = new ArrayList<>();
        ok(as(admin(), "GET", "/api/v1/exports" + query, null), 200).path("items")
                .forEach(e -> out.add(e.path("export_id").asString()));
        return out;
    }

    private static List<String> errorFields(Resp r) {
        List<String> out = new ArrayList<>();
        r.json().path("errors").forEach(e -> out.add(e.path("field").asString()));
        return out;
    }

    private static Map<String, Object> with(Map<String, Object> base, Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>(base);
        m.putAll(obj(kv));
        return m;
    }
}
