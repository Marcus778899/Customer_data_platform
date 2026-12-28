package com.cdp.acceptance.exportoutboundapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** export.md §2、§3：出件區帳號清單、放到出件區、收回、紀錄筆數、檢查順序、同名重建、到期清理。 */
@ExtendWith(OutputCaptureExtension.class)
class OutboundShareAcceptanceTest extends OutboundBase {

    private static final String UNKNOWN = "01JXXXXXXXXXXXXXXXXXXXXXXX";

    private Map<String, String> readers() throws Exception {
        JsonNode items = ok(key("GET", "/api/v1/outbound-readers", null), 200).path("items");
        Map<String, String> out = new LinkedHashMap<>();
        items.forEach(i -> out.put(i.path("name").asString(), i.path("status").asString()));
        assertThat(out).hasSize(items.size());
        return out;
    }

    /** 名單的 readers：name → status。 */
    private static Map<String, String> statuses(JsonNode export) {
        Map<String, String> out = new LinkedHashMap<>();
        export.path("readers").forEach(r -> out.put(r.path("name").asString(), r.path("status").asString()));
        assertThat(out).as("同一個 name 最多一筆").hasSize(export.path("readers").size());
        return out;
    }

    /** 由舊到新的 "action reader"。 */
    private List<String> shareEvents(String exportId) throws Exception {
        List<String> out = new ArrayList<>();
        events(exportId).forEach(e -> out.add(0, e.path("action").asString() + " " + e.path("reader").asString()));
        return out;
    }

    private void drop(String role) {
        jdbc.execute("drop role " + role);
    }

    @Test
    void outboundReaders_listsDirectMembersOnly_sortedByName_withStatus() throws Exception {
        String active = createReader();
        String revoked = createReader();
        jdbc.execute("alter role " + revoked + " nologin");
        String u = uniq();
        String stranger = "st_" + u;
        String sender = "sn_" + u;
        String superMember = "su_" + u;
        String adminMember = "ad_" + u;
        String indirect = "in_" + u;
        jdbc.execute("create role " + stranger + " login");
        jdbc.execute("create role " + sender + " login in role cdp_landing_sender");
        jdbc.execute("create role " + superMember + " superuser login in role cdp_outbound_reader");
        jdbc.execute("create role " + adminMember + " login");
        jdbc.execute("grant cdp_outbound_reader to " + adminMember + " with admin option");
        jdbc.execute("create role " + indirect + " login in role " + active);
        try {
            Map<String, String> listed = readers();
            assertThat(listed).containsEntry(active, "ACTIVE").containsEntry(revoked, "REVOKED")
                    .doesNotContainKeys(stranger, sender, superMember, adminMember, indirect,
                            "cdp_outbound_reader", env.getProperty("spring.datasource.username"));
            assertThat(new ArrayList<>(listed.keySet())).isSorted();

            String id = listOf("m" + u);
            for (String name : List.of(stranger, sender, superMember, adminMember, indirect, "nobody_" + u,
                    "cdp_outbound_reader")) {
                assertProblem(putReader(id, name), 404, "OUTBOUND_READER_NOT_FOUND");
            }
            assertThat(export(id).path("readers").size()).isZero();
            assertThat(events(id).size()).isZero();
        } finally {
            jdbc.execute("drop role " + superMember);
            jdbc.execute("drop role " + indirect);
        }
    }

    @Test
    void noReaderAccounts_isAnEmptyList() throws Exception {
        for (String name : jdbc.queryForList(
                "select r.rolname from pg_roles r join pg_auth_members a on a.member = r.oid"
                        + " where a.roleid = 'cdp_outbound_reader'::regrole and not r.rolsuper and not a.admin_option",
                String.class)) {
            drop(name);
        }
        JsonNode body = ok(key("GET", "/api/v1/outbound-readers", null), 200);
        assertThat(body.path("items").isArray()).isTrue();
        assertThat(body.path("items").size()).isZero();
    }

    @Test
    void shareAndUnshare_areRecordedOnce_andRepeatsChangeNothing() throws Exception {
        String id = listOf("m" + uniq());
        String z = "zz_" + uniq();
        String a = "aa_" + uniq();
        createRole(z);
        createRole(a);
        Instant first = clock.instant();

        JsonNode e = share(id, z);
        assertThat(e.path("export_id").asString()).isEqualTo(id);
        JsonNode entry = e.path("readers").get(0);
        assertThat(entry.path("name").asString()).isEqualTo(z);
        assertThat(entry.path("status").asString()).isEqualTo("ACTIVE");
        assertThat(entry.path("shared_by").path("user_id").asString()).isNotBlank();
        assertThat(entry.path("shared_by").path("display_name").asString()).isNotBlank();
        assertThat(time(entry, "shared_at")).isEqualTo(first);

        clock.set(first.plusSeconds(60));
        assertThat(share(id, z).path("readers")).isEqualTo(e.path("readers"));
        assertThat(shareEvents(id)).containsExactly("SHARED " + z);

        JsonNode two = share(id, a);
        assertThat(new ArrayList<>(statuses(two).keySet())).containsExactly(a, z);
        assertThat(export(id).path("readers")).isEqualTo(two.path("readers"));
        JsonNode listed = ok(key("GET", "/api/v1/exports", null), 200).path("items").get(0);
        assertThat(listed.path("readers")).isEqualTo(two.path("readers"));

        clock.set(first.plusSeconds(120));
        assertThat(statuses(unshare(id, z))).containsOnlyKeys(a);
        assertThat(statuses(unshare(id, z))).containsOnlyKeys(a);
        assertThat(statuses(unshare(id, "never_shared"))).containsOnlyKeys(a);
        assertThat(shareEvents(id)).containsExactly("SHARED " + z, "SHARED " + a, "UNSHARED " + z);
        JsonNode newest = events(id).get(0);
        assertThat(time(newest, "at")).isEqualTo(first.plusSeconds(120));
        assertThat(newest.path("actor").path("display_name").asString()).isNotBlank();
        try (Connection c = connect(z)) {
            assertThat(lists(c)).isEmpty();
        }
        try (Connection c = connect(a)) {
            assertThat(lists(c)).containsExactly(id);
        }
    }

    @Test
    void revokedAccount_cannotBeSharedTo_butCanBeRemoved() throws Exception {
        String id = listOf("m" + uniq());
        String shared = createReader();
        String fresh = createReader();
        share(id, shared);
        jdbc.execute("alter role " + shared + " nologin");
        jdbc.execute("alter role " + fresh + " nologin");

        assertThat(statuses(export(id))).containsExactly(Map.entry(shared, "REVOKED"));
        assertProblem(putReader(id, shared), 409, "OUTBOUND_READER_REVOKED");
        assertProblem(putReader(id, fresh), 409, "OUTBOUND_READER_REVOKED");
        assertThat(statuses(unshare(id, shared))).isEmpty();
        assertThat(shareEvents(id)).containsExactly("SHARED " + shared, "UNSHARED " + shared);
    }

    @Test
    void recreatedAccountWithTheSameName_seesNothing_untilSharedAgain() throws Exception {
        String member = "m" + uniq();
        String id = listOf(member);
        String reader = createReader();
        Instant first = clock.instant();
        share(id, reader);
        drop(reader);
        assertThat(statuses(export(id))).containsExactly(Map.entry(reader, "MISSING"));
        assertProblem(putReader(id, reader), 404, "OUTBOUND_READER_NOT_FOUND");

        createRole(reader);
        assertThat(statuses(export(id))).containsExactly(Map.entry(reader, "MISSING"));
        try (Connection c = connect(reader)) {
            assertThat(lists(c)).isEmpty();
            assertThat(members(c, id)).isEmpty();

            clock.set(first.plusSeconds(60));
            JsonNode again = share(id, reader);
            assertThat(statuses(again)).containsExactly(Map.entry(reader, "ACTIVE"));
            assertThat(time(again.path("readers").get(0), "shared_at")).isEqualTo(first.plusSeconds(60));
            assertThat(readerRows(id)).isEqualTo(1);
            assertThat(members(c, id)).containsExactly(member);
        }
        assertThat(shareEvents(id)).containsExactly("SHARED " + reader, "SHARED " + reader);
    }

    @Test
    void renamedOrRemovedFromGroup_isMissing_andCanStillBeRemoved() throws Exception {
        String id = listOf("m" + uniq());
        String renamed = createReader();
        String removed = createReader();
        share(id, renamed);
        share(id, removed);
        String newName = renamed + "_new";
        jdbc.execute("alter role " + renamed + " rename to " + newName);
        jdbc.execute("revoke cdp_outbound_reader from " + removed);

        assertThat(statuses(export(id))).containsOnly(Map.entry(renamed, "MISSING"), Map.entry(removed, "MISSING"));
        // 改名後的帳號要重新放才讀得到（重設密碼只為確定連得上）
        jdbc.execute("alter role " + newName + " password '" + PASSWORD + "'");
        try (Connection c = connect(newName)) {
            assertThat(lists(c)).isEmpty();
        }
        assertThat(statuses(unshare(id, renamed))).containsOnlyKeys(removed);
        assertThat(statuses(unshare(id, removed))).isEmpty();
        assertThat(shareEvents(id)).containsExactly(
                "SHARED " + renamed, "SHARED " + removed, "UNSHARED " + renamed, "UNSHARED " + removed);
    }

    @Test
    void share_checksExport_thenState_thenReader() throws Exception {
        String nobody = "nobody_" + uniq();
        assertProblem(putReader(UNKNOWN, nobody), 404, "EXPORT_NOT_FOUND");
        assertProblem(deleteReader(UNKNOWN, nobody), 404, "EXPORT_NOT_FOUND");

        String group = "g" + uniq();
        person(group, obj(), ident("MEMBER_ID", "m" + uniq()));
        String preparing = create(audienceOf(group), List.of("MEMBER_ID"), List.of());
        assertProblem(putReader(preparing, nobody), 409, "EXPORT_NOT_READY");
        jdbc.update("update audience_export set status = 'FAILED', failure = 'PROCESSING_FAILED' where export_id = ?",
                preparing);
        assertProblem(putReader(preparing, createReader()), 409, "EXPORT_NOT_READY");
        assertThat(readerRows(preparing)).isZero();

        String id = listOf("m" + uniq());
        String reader = createReader();
        share(id, reader);
        assertProblem(putReader(id, nobody), 404, "OUTBOUND_READER_NOT_FOUND");

        // CSV 期限過了、名單還沒到期：仍可放
        clock.set(time(export(id), "csv_expires_at"));
        String late = createReader();
        share(id, late);

        clock.set(time(export(id), "expires_at"));
        assertProblem(putReader(id, nobody), 409, "EXPORT_EXPIRED");
        assertProblem(putReader(id, reader), 409, "EXPORT_EXPIRED");
        JsonNode e = export(id);
        assertThat(e.path("status").asString()).isEqualTo("EXPIRED");
        assertThat(e.path("readers").size()).isZero();
        assertThat(unshare(id, reader).path("readers").size()).isZero();
        assertThat(shareEvents(id)).containsExactly("SHARED " + reader, "SHARED " + late);
    }

    @Test
    void theRecordAndTheChange_areOneTransaction(CapturedOutput output) throws Exception {
        String member = "secret-" + uniq();
        String id = listOf(member);
        String reader = createReader();
        injectFault("audience_export_event", "insert", "40001");
        assertThat(putReader(id, reader).status()).isGreaterThanOrEqualTo(500);
        assertThat(readerRows(id)).isZero();
        dropInjectedTriggers();

        share(id, reader);
        injectFault("audience_export_event", "insert", "40001");
        Resp failed = deleteReader(id, reader);
        assertThat(failed.status()).isGreaterThanOrEqualTo(500);
        assertThat(failed.body()).doesNotContain(member);
        assertThat(readerRows(id)).isEqualTo(1);
        dropInjectedTriggers();
        assertThat(shareEvents(id)).containsExactly("SHARED " + reader);
        assertThat(output.getAll()).doesNotContain(member);
    }

    @Test
    void sharing_waitsForTheExportRow_andRechecksExpiry() throws Exception {
        String id = listOf("m" + uniq());
        String reader = createReader();
        String cookie = admin();
        CompletableFuture<Resp> put = new CompletableFuture<>();
        try (Connection other = DriverManager.getConnection(env.getProperty("spring.datasource.url"),
                env.getProperty("spring.datasource.username"), env.getProperty("spring.datasource.password"))) {
            other.setAutoCommit(false);
            execute(other, "set local lock_timeout = '10s'");
            execute(other, "select 1 from audience_export where export_id = '" + id + "' for update");
            background(() -> {
                try {
                    put.complete(as(cookie, "PUT", "/api/v1/exports/" + id + "/readers/" + reader, null));
                } catch (Exception e) {
                    put.completeExceptionally(e);
                }
            });
            await("PUT waits for the export row", this::someoneWaitsForLock);
            // 持鎖的一方（像到期清理）讓它到期後提交
            Instant gone = clock.instant().minus(Duration.ofSeconds(1));
            execute(other, "update audience_export set snapshot_at = '" + gone.minus(Duration.ofDays(2))
                    + "', csv_expires_at = '" + gone.minus(Duration.ofDays(1)) + "', expires_at = '" + gone
                    + "' where export_id = '" + id + "'");
            other.commit();
        }
        assertProblem(put.get(30, TimeUnit.SECONDS), 409, "EXPORT_EXPIRED");
        assertThat(readerRows(id)).isZero();
        assertThat(events(id).size()).isZero();
    }

    /** 在另一條執行緒呼叫，最多等 10 秒：等製作完才回應就會逾時。 */
    private Resp promptly(String method, String path) throws Exception {
        String cookie = admin();
        CompletableFuture<Resp> response = new CompletableFuture<>();
        background(() -> {
            try {
                response.complete(as(cookie, method, path, null));
            } catch (Exception e) {
                response.completeExceptionally(e);
            }
        });
        return response.get(10, TimeUnit.SECONDS);
    }

    @Test
    void whileTheListIsBeingProduced_shareAndUnshare_answerWithoutWaiting() throws Exception {
        String group = "g" + uniq();
        person(group, obj(), ident("MEMBER_ID", "m" + uniq()));
        String id = create(audienceOf(group), List.of("MEMBER_ID"), List.of());
        String reader = createReader();
        String path = "/api/v1/exports/" + id + "/readers/" + reader;
        admin();

        CompletableFuture<Void> production;
        // 製作停在讀封鎖名單，它的交易這時鎖著匯出那一列
        try (Held held = blockProduction()) {
            production = background(this::runLoop);
            await("production holds the export row", this::someoneWaitsForLock);

            assertProblem(promptly("PUT", path), 409, "EXPORT_NOT_READY");
            JsonNode unchanged = ok(promptly("DELETE", path), 200);
            assertThat(unchanged.path("export_id").asString()).isEqualTo(id);
            assertThat(unchanged.path("status").asString()).isEqualTo("PREPARING");
            assertThat(unchanged.path("readers").size()).isZero();
            assertThat(production).as("製作還沒做完").isNotDone();
        }
        production.get(30, TimeUnit.SECONDS);
        assertThat(export(id).path("status").asString()).isEqualTo("READY");
        assertThat(readerRows(id)).isZero();
        assertThat(events(id).size()).isZero();
    }

    private boolean purged(String id) {
        return count("select count(*) from audience_export where export_id = ? and purged_at is not null", id) == 1;
    }

    private void runLoopIgnoringFailure() {
        try {
            runLoop();
        } catch (AssertionError e) {
            if (!(e.getCause() instanceof java.lang.reflect.InvocationTargetException)) throw e;
        }
    }

    @Test
    void purge_removesReaderRows_inTheSameTransactionAsPurgedAt_andKeepsTheHistory() throws Exception {
        String old = listOf("m" + uniq());
        String live = listOf("n" + uniq());
        String reader = createReader();
        share(old, reader);
        share(live, reader);
        expireInDatabase(old, "0 seconds");
        // 清理看的是核心的時鐘
        clock.set(Instant.now().plusSeconds(60));
        injectFault("audience_export_reader", "delete", "40001");

        for (int i = 0; i < 2; i++) runLoopIgnoringFailure();
        assertThat(members(old)).isZero();
        assertThat(readerRows(old)).isEqualTo(1);
        assertThat(purged(old)).as("出件區那一列刪不掉就不可寫 purged_at").isFalse();

        dropReaderTriggers();
        for (int i = 0; i < 3 && !purged(old); i++) runLoop();
        assertThat(purged(old)).isTrue();
        assertThat(readerRows(old)).isZero();
        assertThat(readerRows(live)).isEqualTo(1);
        assertThat(export(old).path("readers").size()).isZero();
        assertThat(shareEvents(old)).containsExactly("SHARED " + reader);
        try (Connection c = connect(reader)) {
            assertThat(lists(c)).containsExactly(live);
        }
    }
}
