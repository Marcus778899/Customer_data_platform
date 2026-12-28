package com.cdp.acceptance.exportcoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.springframework.context.ConfigurableApplicationContext;

import com.zaxxer.hikari.HikariDataSource;

/** 多個執行個體（真的多條連線）與資料庫全域逾時（spec 07「V21」製作）。 */
class ProductionConcurrencyAcceptanceTest extends ExportBase {

    private String pending() throws Exception {
        String g = "g" + uniq();
        person(g, obj(), ident("MEMBER_ID", "m" + uniq()));
        return create(audienceOf(g), List.of("MEMBER_ID"), List.of());
    }

    @Test
    void whileOneInstanceDoesTheThirdAttempt_anotherNeitherCountsNorFailsIt() throws Exception {
        String id;
        try (ConfigurableApplicationContext other = secondInstance()) {
            String target = pending();
            id = target;
            jdbc.update("update audience_export set attempts = 2 where export_id = ?", target);
            CompletableFuture<Void> working;
            try (Held held = blockProduction()) {
                working = background(this::runLoop);
                await("production blocked", this::someoneWaitsForLock);
                assertThat(attempts(id)).isEqualTo(3);

                background(() -> runLoopOn(other)).get(20, TimeUnit.SECONDS);

                assertThat(status(id)).isEqualTo("PREPARING");
                assertThat(attempts(id)).isEqualTo(3);
            }
            working.get(30, TimeUnit.SECONDS);
        }
        assertThat(status(id)).isEqualTo("READY");
        assertThat(attempts(id)).isEqualTo(3);
        assertThat(members(id)).isEqualTo(1);
    }

    @Test
    void exportLockHeldElsewhere_isSkippedWithoutCounting() throws Exception {
        String id = pending();
        jdbc.update("update audience_export set attempts = 3 where export_id = ?", id);
        try (Held held = new Held(
                "select pg_advisory_xact_lock(hashtextextended('cdp.export:' || ?, 0))", id)) {
            background(this::runLoop).get(20, TimeUnit.SECONDS);
            assertThat(status(id)).isEqualTo("PREPARING");
            assertThat(attempts(id)).isEqualTo(3);
        }
    }

    @Test
    void databaseWideTimeouts_doNotCutOffProduction() throws Exception {
        String id = pending();
        HikariDataSource pool = ctx.getBean(HikariDataSource.class);
        try {
            alterDatabase("set transaction_timeout = ''4s''");
            alterDatabase("set idle_in_transaction_session_timeout = ''2s''");
            pool.getHikariPoolMXBean().softEvictConnections();
            await("new settings", () -> "4s".equals(
                    jdbc.queryForObject("show transaction_timeout", String.class)));

            CompletableFuture<Void> working;
            try (Held held = blockProduction()) {
                working = background(this::runLoop);
                await("production blocked", this::someoneWaitsForLock);
                // 超過兩個全域值
                Thread.sleep(7_000);
                assertThat(someoneWaitsForLock()).as("算名單的交易被全域逾時切掉").isTrue();
                assertThat(count("select count(*) from pg_locks l join pg_database d on d.oid = l.database"
                        + " where l.locktype = 'advisory' and l.granted and d.datname = current_database()"))
                        .as("外層持鎖的交易被切掉").isPositive();
            }
            working.get(30, TimeUnit.SECONDS);
            assertThat(status(id)).isEqualTo("READY");
            assertThat(attempts(id)).isEqualTo(1);
        } finally {
            alterDatabase("reset transaction_timeout");
            alterDatabase("reset idle_in_transaction_session_timeout");
            pool.getHikariPoolMXBean().softEvictConnections();
        }
    }

    private void alterDatabase(String clause) {
        jdbc.execute("do $$ begin execute format('alter database %I " + clause + "', current_database()); end $$");
    }
}
