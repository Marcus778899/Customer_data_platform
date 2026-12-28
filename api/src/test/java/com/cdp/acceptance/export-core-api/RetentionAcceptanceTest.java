package com.cdp.acceptance.exportcoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.ConfigurableApplicationContext;

import tools.jackson.databind.JsonNode;

/** export.md §5、spec 07「V21」清理：期限那一刻就算到期；內容分批刪完，紀錄保留。 */
@ExtendWith(OutputCaptureExtension.class)
class RetentionAcceptanceTest extends ExportBase {

    private String readyExport(int people) throws Exception {
        String blob = ensureField("export_blob", "大欄位", "STRING", "PUBLIC");
        String id = create(bulkAudience("g" + uniq(), people, 1), List.of("MEMBER_ID"), List.of(blob));
        ready(id);
        assertThat(members(id)).isEqualTo(people);
        return id;
    }

    private boolean purged(String id) {
        return count("select count(*) from audience_export where export_id = ? and purged_at is not null", id) == 1;
    }

    private List<String> listed(String status) throws Exception {
        List<String> out = new java.util.ArrayList<>();
        ok(as(admin(), "GET", "/api/v1/exports?status=" + status, null), 200).path("items")
                .forEach(e -> out.add(e.path("export_id").asString()));
        return out;
    }

    /** 清理失敗只要求「下一輪再試」，runOnce 本身丟不丟例外都可以。 */
    private void runLoopIgnoringFailure() {
        try {
            runLoop();
        } catch (AssertionError e) {
            if (!(e.getCause() instanceof java.lang.reflect.InvocationTargetException)) throw e;
        }
    }

    private static Instant justBefore(Instant at) {
        return at.minusMillis(1);
    }

    @Test
    void csvDeadline_theInstantItIsReached_downloadIsRefused() throws Exception {
        String id = readyExport(3);
        Instant deadline = time(export(id), "csv_expires_at");

        clock.set(justBefore(deadline));
        assertThat(export(id).path("csv_available").asBoolean()).isTrue();
        csv(id);

        clock.set(deadline);
        JsonNode e = export(id);
        assertThat(e.path("csv_available").asBoolean()).isFalse();
        assertThat(e.path("status").asString()).isEqualTo("READY");
        assertProblem(as(admin(), "GET", "/api/v1/exports/" + id + "/csv", null), 409, "EXPORT_CSV_EXPIRED");
        assertThat(events(id).size()).isEqualTo(1);
    }

    @Test
    void retention_theInstantItIsReached_isExpired_evenBeforeDeletion() throws Exception {
        String id = readyExport(3);
        JsonNode before = export(id);
        Instant deadline = time(before, "expires_at");

        clock.set(justBefore(deadline));
        assertThat(export(id).path("status").asString()).isEqualTo("READY");
        assertThat(detail(id).path("suppressed_since").asInt(-1)).isZero();
        assertThat(listed("READY")).containsExactly(id);
        assertThat(listed("EXPIRED")).isEmpty();

        clock.set(deadline);
        JsonNode d = detail(id);
        JsonNode e = d.path("export");
        assertThat(e.path("status").asString()).isEqualTo("EXPIRED");
        assertThat(d.path("suppressed_since").isNull()).isTrue();
        assertThat(e.path("csv_available").asBoolean()).isFalse();
        assertThat(e.path("counts")).isEqualTo(before.path("counts"));
        assertThat(e.path("readers").size()).isZero();
        assertThat(e.path("purged_at").isNull()).isTrue();
        assertThat(listed("EXPIRED")).containsExactly(id);
        assertThat(listed("READY")).isEmpty();
        assertThat(listed("READY,EXPIRED")).containsExactly(id);
        assertProblem(as(admin(), "GET", "/api/v1/exports/" + id + "/csv", null), 409, "EXPORT_CSV_EXPIRED");
    }

    @Test
    void cleanup_deletesContentInBatches_keepsTheRecord_andLeavesLiveListsAlone() throws Exception {
        String old = readyExport(12_000);
        csv(old);
        Instant deadline = time(export(old), "expires_at");
        clock.set(NOW.plus(Duration.ofDays(1)));
        String live = readyExport(2);
        jdbc.execute("create table if not exists qa_deletes (tx bigint)");
        jdbc.execute("truncate qa_deletes");
        jdbc.execute("create or replace function qa_log_delete() returns trigger language plpgsql as $$"
                + " begin insert into qa_deletes values (txid_current()); return old; end $$");
        jdbc.execute("create trigger qa_fault before delete on audience_export_member"
                + " for each row execute function qa_log_delete()");

        clock.set(justBefore(deadline));
        runLoop();
        assertThat(members(old)).isEqualTo(12_000);
        assertThat(purged(old)).isFalse();

        clock.set(deadline);
        for (int i = 0; i < 5 && !purged(old); i++) runLoop();

        assertThat(purged(old)).isTrue();
        assertThat(members(old)).isZero();
        assertThat(count("select coalesce(max(n), 0) from (select count(*) n from qa_deletes group by tx) t"))
                .isBetween(1, 5_000);
        assertThat(members(live)).isEqualTo(2);
        JsonNode e = export(old);
        assertThat(e.path("status").asString()).isEqualTo("EXPIRED");
        assertThat(time(e, "purged_at")).isEqualTo(deadline);
        assertThat(e.path("counts").path("exported").asInt()).isEqualTo(12_000);
        assertThat(events(old).size()).isEqualTo(1);
    }

    @Test
    void rowsHeldByAnotherInstanceThatRollsBack_areStillDeleted_beforePurgedAtIsWritten() throws Exception {
        String id = readyExport(20);
        clock.set(time(export(id), "expires_at"));
        try (Held other = new Held(
                "delete from audience_export_member where export_id = ? and row_no in"
                        + " (select row_no from audience_export_member where export_id = ? order by row_no limit 3)",
                id, id)) {
            for (int i = 0; i < 3; i++) background(this::runLoop).get(30, TimeUnit.SECONDS);
            assertThat(members(id)).as("只剩對方鎖住的").isEqualTo(3);
            assertThat(purged(id)).isFalse();
        }
        for (int i = 0; i < 3 && !purged(id); i++) runLoop();
        assertThat(members(id)).isZero();
        assertThat(purged(id)).isTrue();
    }

    @Test
    void twoInstancesCleaningAtOnce_deleteEverything() throws Exception {
        String id = readyExport(12_000);
        Instant deadline = time(export(id), "expires_at");
        try (ConfigurableApplicationContext other = secondInstance()) {
            clock.set(deadline);
            CompletableFuture<Void> a = background(this::runLoop);
            CompletableFuture<Void> b = background(() -> runLoopOn(other));
            a.get(60, TimeUnit.SECONDS);
            b.get(60, TimeUnit.SECONDS);
            for (int i = 0; i < 5 && !purged(id); i++) runLoop();
        }
        assertThat(members(id)).isZero();
        assertThat(purged(id)).isTrue();
    }

    @Test
    void failedDeletion_staysUnreadable_isRetried_andLogsAnErrorAfterOneDay(CapturedOutput output)
            throws Exception {
        String id = readyExport(3);
        Instant deadline = time(export(id), "expires_at");
        String profile = jdbc.queryForObject(
                "select profile_id from audience_export_member where export_id = ? limit 1", String.class, id);
        injectFault("audience_export_member", "delete", "40001");

        clock.set(deadline);
        runLoopIgnoringFailure();
        assertThat(members(id)).isEqualTo(3);
        assertThat(purged(id)).isFalse();
        assertThat(export(id).path("status").asString()).isEqualTo("EXPIRED");

        clock.set(deadline.plus(Duration.ofDays(1)).plusSeconds(1));
        runLoopIgnoringFailure();
        assertThat(output.getAll().lines().filter(l -> l.contains("ERROR") && l.contains(id))).isNotEmpty();
        assertThat(output.getAll()).doesNotContain(profile);

        dropInjectedTriggers();
        runLoop();
        assertThat(members(id)).isZero();
        assertThat(purged(id)).isTrue();
    }
}
