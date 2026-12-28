package com.cdp.acceptance.suppressioncoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/**
 * spec 07「V20」並行（退訂欄位）：指定與客戶寫入、改型別、停用同時發生。測試用自己的交易持鎖讓其中一方停在半路，
 * 所有等待都有上限。
 */
class OptOutConcurrencyAcceptanceTest extends SuppressionBase {

    private final ExecutorService pool = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r);
        t.setDaemon(true);
        return t;
    });

    @AfterEach
    void shutdown() {
        pool.shutdownNow();
    }

    private <T> Future<T> run(Callable<T> task) {
        return pool.submit(task);
    }

    private static <T> T get(Future<T> f) throws Exception {
        return f.get(20, TimeUnit.SECONDS);
    }

    @Test
    void customerWriteInFlightWhileDesignating_isNotMissed() throws Exception {
        JsonNode f = field("STRING");
        String p = withAttribute(fkey(f), "no");
        Future<Resp> write;
        Future<Resp> designate;
        try (Held held = new Held("select 1 from profile where profile_id = ? for update", p)) {
            write = run(() -> putRaw(p, obj("attributes", obj(fkey(f), "yes"))));
            awaitBlocked(1, write);
            designate = run(() -> createRuleRaw(ruleBody(f, "yes")));
            awaitBlocked(2, designate);
        }
        ok(get(write), 200);
        ok(get(designate), 201);
        assertSuppressed(p, 1);
    }

    @Test
    void customerWriteArrivingWhileDesignatingRuns_isNotMissed() throws Exception {
        JsonNode f = field("STRING");
        withAttribute(fkey(f), "yes");
        String p = withAttribute(fkey(f), "no");
        Future<Resp> designate;
        Future<Resp> write;
        try (Held held = new Held("lock table suppression in share mode")) {
            designate = run(() -> createRuleRaw(ruleBody(f, "yes")));
            awaitBlocked(1, designate);
            write = run(() -> putRaw(p, obj("attributes", obj(fkey(f), "yes"))));
            awaitBlocked(2, write);
        }
        ok(get(designate), 201);
        ok(get(write), 200);
        assertSuppressed(p, 1);
    }

    @Test
    void manyWritersAndDesignation_everyoneEndsUpSuppressed() throws Exception {
        JsonNode f = field("STRING");
        List<String> people = new ArrayList<>();
        for (int i = 0; i < 24; i++) people.add(withAttribute(fkey(f), "no"));
        CyclicBarrier go = new CyclicBarrier(2);
        Future<Void> writes = run(() -> {
            for (int i = 0; i < people.size(); i++) {
                if (i == 6) go.await(10, TimeUnit.SECONDS);
                set(people.get(i), fkey(f), "yes");
            }
            return null;
        });
        go.await(10, TimeUnit.SECONDS);
        rule(f, "yes");
        get(writes);

        for (String p : people) assertSuppressed(p, 1);
    }

    /** 改型別或停用先成功 → 指定依新的型別與狀態檢查。持欄位列鎖模擬正在進行中的另一方。 */
    private void designateAfterConcurrentChange(String change) throws Exception {
        JsonNode f = field("STRING");
        Future<Resp> designate;
        try (Held held = new Held("select 1 from field_definition where field_id = ? for update", fid(f))) {
            designate = run(() -> createRuleRaw(ruleBody(f, "yes")));
            awaitBlocked(1, designate);
            assertThat(designate.isDone()).as("指定要等欄位列鎖").isFalse();
            held.execute("update field_definition set " + change + " where field_id = ?", fid(f));
            held.commit();
        }
        assertProblem(get(designate), 400, "VALIDATION_FAILED");
        assertThat(ok(key("GET", "/api/v1/suppression-rules", null), 200).path("items").size()).isZero();
    }

    @Test
    void designateWaitsForAnInFlightTypeChange() throws Exception {
        designateAfterConcurrentChange("data_type = 'DATE'");
    }

    @Test
    void designateWaitsForAnInFlightDisable() throws Exception {
        designateAfterConcurrentChange("status = 'DISABLED'");
    }

    @Test
    void designateAndTypeChangeAtTheSameTime_neverBothSucceed() throws Exception {
        for (int i = 0; i < 8; i++) {
            JsonNode f = field("STRING");
            CyclicBarrier go = new CyclicBarrier(2);
            Future<Resp> designate = run(() -> {
                go.await(10, TimeUnit.SECONDS);
                return createRuleRaw(ruleBody(f, "yes"));
            });
            go.await(10, TimeUnit.SECONDS);
            Resp change = key("PATCH", "/api/v1/fields/" + fid(f), obj("data_type", "DATE"));
            Resp created = get(designate);

            if (created.status() == 201) {
                assertProblem(change, 409, "FIELD_IN_USE");
                ok(removeRaw(created.json().path("rule_id").asString()), 200);
            } else {
                assertProblem(created, 400, "VALIDATION_FAILED");
                ok(change, 200);
            }
        }
    }
}
