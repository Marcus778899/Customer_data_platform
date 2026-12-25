package com.cdp.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

import com.cdp.common.web.FieldError;
import com.cdp.landing.LandingOutcome;
import com.cdp.landing.LandingStore.EventImportRow;
import com.cdp.landing.LandingStore.ProfileUpsertRow;

import tools.jackson.databind.json.JsonMapper;

/** 真的 PostgreSQL（Flyway 套 V12）上驗證取件順序、到期過濾、狀態回寫與清理。 */
class JdbcLandingStoreIntegrationTest {

    private static final Instant NOW = Instant.parse("2026-12-01T00:00:00Z");

    private final JdbcClient jdbc = PgTestDb.fresh();
    private final JdbcLandingStore store = new JdbcLandingStore(jdbc, new JsonMapper());

    private long profileRow(String batch) {
        return jdbc.sql(
                        "insert into landing.profile_upsert (batch_id, source_id, identifiers, attributes)"
                                + " values (:b, 'etl', '[{\"type\":\"EMAIL\",\"value\":\"a@b.c\"}]'::jsonb,"
                                + " '{\"name\":\"A\"}'::jsonb) returning seq")
                .param("b", batch)
                .query(Long.class)
                .single();
    }

    private long eventRow(String key, boolean backfill) {
        return jdbc.sql(
                        "insert into landing.event_import (batch_id, source_id, external_key, name, occurred_at,"
                                + " identifiers, backfill) values ('b', 'etl', :k, 'order', :t,"
                                + " '[]'::jsonb, :bf) returning seq")
                .param("k", key)
                .param("t", java.time.OffsetDateTime.ofInstant(NOW, java.time.ZoneOffset.UTC))
                .param("bf", backfill)
                .query(Long.class)
                .single();
    }

    private String status(String table, long seq) {
        return jdbc.sql("select status from landing." + table + " where seq = :s").param("s", seq).query(String.class).single();
    }

    @Test
    void lockNextProfileRow_returnsOldestDueRow_andSkipsDeferred() {
        long first = profileRow("b1");
        long second = profileRow("b2");
        ProfileUpsertRow row = store.lockNextProfileRow(NOW).orElseThrow();
        assertThat(row.seq()).isEqualTo(first);
        assertThat(row.sourceId()).isEqualTo("etl");
        assertThat(row.identifiers()).contains("a@b.c");
        assertThat(row.attributes()).contains("name");
        assertThat(row.attempts()).isZero();

        assertThat(store.recordProfileFailure(first, NOW.plusSeconds(60))).isEqualTo(1);
        assertThat(store.lockNextProfileRow(NOW).orElseThrow().seq()).isEqualTo(second); // 第一列延後中
        assertThat(store.lockNextProfileRow(NOW.plusSeconds(61)).orElseThrow().seq()).isEqualTo(first);
        assertThat(store.recordProfileFailure(first, NOW)).isEqualTo(2);
    }

    @Test
    void completeProfile_writesOutcome_andOnlyOnPendingRows() {
        long seq = profileRow("b1");
        store.completeProfile(seq, LandingOutcome.applied("01PROFILE"), NOW);
        var m = jdbc.sql("select status, reason, errors, profile_id, processed_at from landing.profile_upsert where seq = :s")
                .param("s", seq).query().singleRow();
        assertThat(m.get("status")).isEqualTo("APPLIED");
        assertThat(m.get("reason")).isNull();
        assertThat(m.get("errors")).isNull();
        assertThat(m.get("profile_id")).isEqualTo("01PROFILE");
        assertThat(m.get("processed_at")).isNotNull();
        // 終態不再改變
        store.completeProfile(seq, LandingOutcome.conflict(), NOW);
        assertThat(status("profile_upsert", seq)).isEqualTo("APPLIED");
        assertThat(store.lockNextProfileRow(NOW)).isEmpty();
    }

    @Test
    void completeProfile_rejectedAndConflict_storeErrorsJson() {
        long a = profileRow("b1");
        long b = profileRow("b2");
        store.completeProfile(a, LandingOutcome.rejected(List.of(new FieldError("identifiers[0].value", "格式不正確"))), NOW);
        store.completeProfile(b, LandingOutcome.processingFailed(), NOW);
        assertThat(jdbc.sql("select errors::text from landing.profile_upsert where seq = :s").param("s", a).query(String.class).single())
                .contains("identifiers[0].value").contains("field").contains("message");
        assertThat(jdbc.sql("select reason from landing.profile_upsert where seq = :s").param("s", b).query(String.class).single())
                .isEqualTo("PROCESSING_FAILED");
        assertThat(jdbc.sql("select errors::text from landing.profile_upsert where seq = :s").param("s", b).query(String.class).single())
                .isEqualTo("[]");
    }

    @Test
    void eventRows_nonBackfillFirst_deferAndComplete() {
        long backfill = eventRow("k1", true);
        long live = eventRow("k2", false);
        EventImportRow row = store.lockNextEventRow(NOW).orElseThrow();
        assertThat(row.seq()).isEqualTo(live);
        assertThat(row.externalKey()).isEqualTo("k2");
        assertThat(row.name()).isEqualTo("order");
        assertThat(row.occurredAt()).isEqualTo(NOW);
        assertThat(row.backfill()).isFalse();
        assertThat(row.properties()).isNull();

        store.deferEvent(live, NOW.plusSeconds(60));
        assertThat(store.lockNextEventRow(NOW).orElseThrow().seq()).isEqualTo(backfill);
        assertThat(jdbc.sql("select attempts from landing.event_import where seq = :s").param("s", live).query(Integer.class).single())
                .isEqualTo(1);
        assertThat(store.recordEventFailure(live, NOW)).as("等了一次，失敗從 1 起算").isEqualTo(1);
        assertThat(store.recordEventFailure(live, NOW)).isEqualTo(2);
        store.deferEvent(live, NOW);
        assertThat(jdbc.sql("select failures from landing.event_import where seq = :s").param("s", live).query(Integer.class).single())
                .as("又等一次，連續失敗重新計").isZero();
        assertThat(store.recordEventFailure(live, NOW)).isEqualTo(1);
        assertThat(jdbc.sql("select attempts from landing.event_import where seq = :s").param("s", live).query(Integer.class).single())
                .as("defer、fail、fail、defer、fail 共 5 次")
                .isEqualTo(5);

        store.completeEvent(live, LandingOutcome.appliedEvent("01PROFILE", "01EVENT"), NOW);
        var m = jdbc.sql("select status, profile_id, event_id from landing.event_import where seq = :s").param("s", live).query().singleRow();
        assertThat(m.get("status")).isEqualTo("APPLIED");
        assertThat(m.get("event_id")).isEqualTo("01EVENT");
        store.completeEvent(backfill, LandingOutcome.duplicate("01EVENT", null), NOW);
        assertThat(status("event_import", backfill)).isEqualTo("DUPLICATE");
    }

    @Test
    void deleteExpired_usesRetentionPerStatus_keepsPending_andHonoursLimit() {
        long oldApplied = terminalProfile("APPLIED", null, "01P", 8);
        long freshApplied = terminalProfile("APPLIED", null, "01P", 6);
        long midRejected = terminalProfile("REJECTED", "VALIDATION_FAILED", null, 8);
        long oldRejected = terminalProfile("REJECTED", "VALIDATION_FAILED", null, 31);
        long pending = profileRow("old");
        jdbc.sql("update landing.profile_upsert set submitted_at = now() - interval '90 days' where seq = :s").param("s", pending).update();
        long oldEvent = jdbc.sql(
                        "insert into landing.event_import (batch_id, source_id, external_key, name, occurred_at, identifiers,"
                                + " status, event_id, processed_at) values ('b', 'etl', 'k', 'n', now(), '[]'::jsonb,"
                                + " 'DUPLICATE', '01E', now() - interval '9 days') returning seq")
                .query(Long.class).single();

        Instant now = jdbc.sql("select now()").query(java.time.OffsetDateTime.class).single().toInstant();
        assertThat(store.deleteExpired(now.minus(java.time.Duration.ofDays(7)), now.minus(java.time.Duration.ofDays(30)), 1000))
                .isEqualTo(3);
        assertThat(exists("profile_upsert", oldApplied)).isFalse();
        assertThat(exists("profile_upsert", oldRejected)).isFalse();
        assertThat(exists("event_import", oldEvent)).isFalse();
        assertThat(exists("profile_upsert", freshApplied)).isTrue();
        assertThat(exists("profile_upsert", midRejected)).isTrue();
        assertThat(exists("profile_upsert", pending)).isTrue();

        // limit：每張表各最多刪 limit 列
        terminalProfile("APPLIED", null, "01P", 20);
        terminalProfile("APPLIED", null, "01P", 21);
        assertThat(store.deleteExpired(now.minus(java.time.Duration.ofDays(7)), now.minus(java.time.Duration.ofDays(30)), 1))
                .isEqualTo(1);
    }

    private long terminalProfile(String status, String reason, String profileId, int daysAgo) {
        return jdbc.sql(
                        "insert into landing.profile_upsert (batch_id, source_id, identifiers, status, reason, profile_id,"
                                + " processed_at) values ('old', 'etl', '[]'::jsonb, :st, :re, :pid,"
                                + " now() - make_interval(days => :d)) returning seq")
                .param("st", status).param("re", reason).param("pid", profileId).param("d", daysAgo)
                .query(Long.class).single();
    }

    private boolean exists(String table, long seq) {
        return jdbc.sql("select count(*) from landing." + table + " where seq = :s").param("s", seq).query(Integer.class).single() > 0;
    }

    private com.cdp.ingest.NormalizedEvent coreEvent(String id) {
        return new com.cdp.ingest.NormalizedEvent(
                id, com.cdp.ingest.SourceType.EXTERNAL_SYSTEM, "etl", "order", NOW.minusSeconds(60), NOW,
                new com.cdp.ingest.EventIdentity("P1", List.of()), java.util.Map.of("a", 1),
                new com.cdp.ingest.EventContext(null, null, "VERIFIED", null, null, null));
    }

    @Test
    void eventStore_insertsNormalAndBackfillEvents_andReportsExistence() {
        com.cdp.field.FieldObserver fields = org.mockito.Mockito.mock(com.cdp.field.FieldObserver.class);
        JdbcEventStore events = new JdbcEventStore(jdbc, new JsonMapper(), fields);
        String normal = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
        String back = "01ARZ3NDEKTSV4RRFFQ69G5FAW";
        assertThat(events.exists(normal)).isFalse();
        assertThat(events.insertIfAbsent(coreEvent(normal))).isTrue();
        assertThat(events.insertIfAbsent(coreEvent(normal))).isFalse();
        assertThat(events.insertIfAbsent(coreEvent(back), true)).isTrue();
        assertThat(events.insertIfAbsent(coreEvent(back), true)).isFalse();
        assertThat(events.exists(normal)).isTrue();
        // 只有真的寫入的事件才登記字典
        org.mockito.Mockito.verify(fields, org.mockito.Mockito.times(2))
                .observeAfterCommit(com.cdp.field.FieldScope.EVENT, "order", java.util.Map.of("a", 1));

        assertThat(jdbc.sql("select dispatch_outcome from event where event_id = :i").param("i", normal)
                .query(String.class).optional()).isEmpty();
        assertThat(jdbc.sql("select dispatch_outcome from event where event_id = :i").param("i", back)
                .query(String.class).single()).isEqualTo("BACKFILL");
        assertThat(jdbc.sql("select backfill and dispatched_at = received_at from event where event_id = :i")
                .param("i", back).query(Boolean.class).single()).isTrue();
        assertThat(jdbc.sql("select count(*) from event where dispatched_at is null and event_id = :i")
                .param("i", normal).query(Long.class).single()).isEqualTo(1L);
        assertThat(events.lockUndispatched(10, NOW.plusSeconds(1)).stream().map(e -> e.eventId()).toList())
                .doesNotContain(back);
    }
}
