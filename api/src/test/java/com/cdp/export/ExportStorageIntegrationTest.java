package com.cdp.export;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.postgresql.PostgreSQLContainer;

import com.cdp.audience.SqlFragment;
import com.cdp.persistence.JdbcExportStore;
import com.cdp.profile.IdentifierType;

import tools.jackson.databind.PropertyNamingStrategies;
import tools.jackson.databind.json.JsonMapper;

/** V21 與 JdbcExportStore 的 SQL（真的 PostgreSQL）。 */
class ExportStorageIntegrationTest {

    private static final Instant NOW = Instant.parse("2026-12-28T00:00:00Z");
    private static final SqlFragment MEMBERS =
            new SqlFragment("select p.profile_id from profile p where p.attributes ->> 'g' = :a0", Map.of("a0", "x"));

    private static PostgreSQLContainer pg;
    private static JdbcClient jdbc;
    private static ExportStore store;

    @BeforeAll
    static void migrate() {
        pg = new PostgreSQLContainer("postgres:18-alpine");
        pg.start();
        DriverManagerDataSource ds =
                new DriverManagerDataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword());
        Flyway.configure().dataSource(ds).load().migrate();
        jdbc = JdbcClient.create(ds);
        store = new JdbcExportStore(
                jdbc,
                JsonMapper.builder()
                        .propertyNamingStrategy(PropertyNamingStrategies.SNAKE_CASE)
                        .build());
    }

    @AfterAll
    static void stop() {
        pg.stop();
    }

    private static void profile(String id, String attributes) {
        jdbc.sql("insert into profile (profile_id, attributes, created_at, updated_at)"
                        + " values (:id, cast(:a as jsonb), now(), now())")
                .param("id", id)
                .param("a", attributes)
                .update();
    }

    private static void identifier(String type, String value, String profileId, int minute) {
        jdbc.sql("insert into profile_identifier (id_type, id_value, profile_id, created_at)"
                        + " values (:t, :v, :p, timestamptz '2026-01-01' + :m * interval '1 minute')")
                .param("t", type)
                .param("v", value)
                .param("p", profileId)
                .param("m", minute)
                .update();
    }

    private static ExportStore.NewExport export(String id, String segment) {
        return new ExportStore.NewExport(
                id,
                segment,
                "受眾",
                1,
                Map.of(segment, 1),
                List.of(
                        new ExportColumn("IDENTIFIER", "EMAIL", "Email", null, null, null),
                        new ExportColumn("ATTRIBUTE", "tags", "標籤", "F", "ARRAY", "PUBLIC"),
                        new ExportColumn("ATTRIBUTE", "n", "數", "G", "NUMBER", "PUBLIC")),
                "U1",
                NOW);
    }

    @Test
    void snapshotCountsPagesSuppressionAndPurge() {
        profile("p1", "{\"g\":\"x\",\"tags\":[\"a\",\"b\"],\"n\":0.1000000000000000000001,\"other\":1}");
        identifier("EMAIL", "old@x.com", "p1", 1);
        identifier("EMAIL", "z-new@x.com", "p1", 2);
        profile("p2", "{\"g\":\"x\",\"n\":null}");
        identifier("MEMBER_ID", "B", "p2", 1);
        identifier("MEMBER_ID", "A", "p2", 1);
        profile("p3", "{\"g\":\"x\"}");
        identifier("EMAIL", "blocked@x.com", "p3", 1);
        profile("p4", "{\"g\":\"x\"}");
        profile("other", "{\"g\":\"y\"}");
        suppress("s0", "p3");

        store.insert(export("E1", "S1"));
        assertThatThrownBy(() -> store.insert(export("E2", "S1"))).isInstanceOf(DuplicateKeyException.class);
        assertThat(store.preparing(10)).extracting(ExportStore.Candidate::exportId).containsExactly("E1");
        assertThat(store.tryLockProduction("E1")).isTrue();
        store.disableTransactionTimeouts();
        store.addAttempt("E1");

        ExportViews.Counts preview = store.count(MEMBERS, List.of());
        assertThat(preview.exported()).isZero();
        assertThat(preview.noIdentifier()).isEqualTo(3);

        ExportViews.Counts counts = store.snapshot(
                "E1", MEMBERS, List.of(IdentifierType.EMAIL, IdentifierType.MEMBER_ID), List.of("tags", "n"), 100);
        assertThat(counts.members()).isEqualTo(4);
        assertThat(counts.suppressed()).isEqualTo(1);
        assertThat(counts.noIdentifier()).isEqualTo(1);
        assertThat(counts.exported()).isEqualTo(2);
        assertThat(counts.consentUnknown()).isEqualTo(2);
        assertThat(counts.identifiers()).hasSize(5);
        assertThat(counts.identifiers().get(0))
                .isEqualTo(new ExportViews.IdentifierCount(IdentifierType.EMAIL, 1, 1));
        assertThat(counts.identifiers().get(2))
                .isEqualTo(new ExportViews.IdentifierCount(IdentifierType.MEMBER_ID, 1, 1));

        assertThatThrownBy(() -> store.markReady("E1", counts, NOW, NOW, NOW))
                .isInstanceOf(DataIntegrityViolationException.class);
        store.markReady("E1", counts, NOW, NOW.plusSeconds(10), NOW.plusSeconds(100));
        ExportStore.Record ready = store.find("E1").orElseThrow();
        assertThat(ready.counts()).isEqualTo(counts);
        assertThat(ready.columns()).isEqualTo(export("E1", "S1").columns());

        List<ExportStore.SnapshotRow> rows = store.page("E1", ready.columns(), 0, 10);
        assertThat(rows).extracting(ExportStore.SnapshotRow::cells).containsExactlyInAnyOrder(
                java.util.Arrays.asList("z-new@x.com", "[\"a\", \"b\"]", "0.1000000000000000000001"),
                java.util.Arrays.asList(null, null, null));
        assertThat(rows).flatExtracting(ExportStore.SnapshotRow::json).containsOnlyOnce(true);
        assertThat(rows).noneMatch(ExportStore.SnapshotRow::suppressed);
        assertThat(store.countSuppressed("E1")).isZero();

        suppress("s1", "p1");
        assertThat(store.countSuppressed("E1")).isEqualTo(1);
        assertThat(store.page("E1", ready.columns(), 0, 10))
                .filteredOn(ExportStore.SnapshotRow::suppressed)
                .hasSize(1);

        store.insertDownload("D1", "E1", "U1", NOW);
        store.insertDownload("D2", "E1", "U1", NOW);
        List<ExportStore.EventRow> events = store.events("E1", null, 10);
        assertThat(events).extracting(e -> e.event().eventId()).containsExactly("D2", "D1");
        assertThat(store.events(
                        "E1",
                        new com.cdp.query.PageCursor(NOW, Long.toString(events.get(0).seq())),
                        10))
                .extracting(e -> e.event().eventId())
                .containsExactly("D1");

        Instant expiry = NOW.plusSeconds(100);
        assertThat(store.list("S1", Set.of(ExportStatus.READY), expiry, null, 10)).isEmpty();
        assertThat(store.list(null, Set.of(ExportStatus.EXPIRED, ExportStatus.FAILED), expiry, null, 10))
                .hasSize(1);
        assertThat(store.expired(expiry.minusMillis(1))).isEmpty();
        assertThat(store.expired(expiry)).extracting(ExportStore.Expired::exportId).containsExactly("E1");
        assertThat(store.deleteMembers("E1", 1)).isEqualTo(1);
        assertThat(store.markPurged("E1", expiry)).isFalse();
        assertThat(store.deleteMembers("E1", 10)).isEqualTo(1);
        assertThat(store.markPurged("E1", expiry)).isTrue();
        assertThat(store.expired(expiry)).isEmpty();
    }

    @Test
    void failedKeepsNoCounts_andOnlyWhenAttemptsAreUsedUp() {
        store.insert(export("F1", "S2"));
        store.markFailed("F1", ExportFailure.PROCESSING_FAILED, 3);
        assertThat(store.lockPreparing("F1")).isPresent();
        store.markFailed("F1", ExportFailure.QUERY_TIMEOUT, 0);
        assertThat(store.find("F1").orElseThrow().failure()).isEqualTo(ExportFailure.QUERY_TIMEOUT);
        assertThat(store.find("F1").orElseThrow().counts()).isNull();
        assertThat(store.lockPreparing("F1")).isEmpty();
    }

    /** 預覽只數人數、不挑值，每個數字都要跟同一份資料做出來的名單一樣。 */
    @Test
    void previewCountsEqualSnapshotCounts() {
        SqlFragment nobody = members("pv-none");
        assertPreviewEqualsSnapshot("nobody", nobody, 0, 0, 0, 0);

        profile("pv1", "{\"g\":\"pv\",\"pv_opt\":\"yes\",\"pv_old\":\"yes\"}");
        identifier("EMAIL", "pv1-a@x.com", "pv1", 1);
        identifier("EMAIL", "pv1-b@x.com", "pv1", 2);
        identifier("PHONE", "+886911000001", "pv1", 1);
        identifier("MEMBER_ID", "pv1", "pv1", 1);
        identifier("LINE_USER_ID", "pv1", "pv1", 1);
        identifier("DEVICE_ID", "pv1-a", "pv1", 1);
        identifier("DEVICE_ID", "pv1-b", "pv1", 1);
        profile("pv2", "{\"g\":\"pv\",\"pv_old\":\"yes\"}");
        identifier("MEMBER_ID", "pv2", "pv2", 1);
        profile("pv3", "{\"g\":\"pv\"}");
        profile("pv4", "{\"g\":\"pv\"}");
        identifier("EMAIL", "pv4@x.com", "pv4", 1);
        profile("pv5", "{\"g\":\"pv\"}");
        identifier("EMAIL", "pv5@x.com", "pv5", 1);
        suppress("pv-s1", "pv4");
        jdbc.sql("insert into suppression_import (import_id, id_type, total, added, duplicated, invalid, created_at)"
                        + " values ('pv-i', 'EMAIL', 1, 1, 0, 0, now())")
                .update();
        jdbc.sql("insert into suppression (suppression_id, target_type, target_value, source, import_id, created_at)"
                        + " values ('pv-s2', 'EMAIL', 'pv5@x.com', 'IMPORT', 'pv-i', now())")
                .update();
        rule("pv-active", "pv_opt", "ACTIVE");
        rule("pv-removed", "pv_old", "REMOVED");

        // 5 人、2 人被封鎖；pv1 有五種，pv2 只有會員編號（它的退訂欄位已移除，算狀態未知），pv3 什麼都沒有
        SqlFragment some = members("pv");
        assertPreviewEqualsSnapshot("none-selected", some, 5, 2, 0, 0);
        ExportViews.Counts one = assertPreviewEqualsSnapshot("one", some, 5, 2, 1, 0, IdentifierType.EMAIL);
        assertThat(one.identifiers()).containsExactly(
                new ExportViews.IdentifierCount(IdentifierType.EMAIL, 1, 1),
                new ExportViews.IdentifierCount(IdentifierType.PHONE, 1, 0),
                new ExportViews.IdentifierCount(IdentifierType.MEMBER_ID, 2, 0),
                new ExportViews.IdentifierCount(IdentifierType.LINE_USER_ID, 1, 0),
                new ExportViews.IdentifierCount(IdentifierType.DEVICE_ID, 1, 1));
        assertPreviewEqualsSnapshot("all", some, 5, 2, 2, 1, IdentifierType.values());

        // 勾的那種沒有人有
        profile("pv6", "{\"g\":\"pv-nophone\"}");
        identifier("EMAIL", "pv6@x.com", "pv6", 1);
        ExportViews.Counts noPhone = assertPreviewEqualsSnapshot(
                "nophone", members("pv-nophone"), 1, 0, 0, 0, IdentifierType.PHONE);
        assertThat(noPhone.identifiers()).hasSize(5);
        assertThat(noPhone.identifiers().get(1))
                .isEqualTo(new ExportViews.IdentifierCount(IdentifierType.PHONE, 0, 0));

        // 全部被封鎖
        profile("pv7", "{\"g\":\"pv-blocked\"}");
        identifier("EMAIL", "pv7@x.com", "pv7", 1);
        suppress("pv-s3", "pv7");
        ExportViews.Counts blocked = assertPreviewEqualsSnapshot(
                "blocked", members("pv-blocked"), 1, 1, 0, 0, IdentifierType.EMAIL);
        assertThat(blocked.identifiers()).allMatch(c -> c.people() == 0 && c.multiple() == 0);
    }

    private static SqlFragment members(String group) {
        return new SqlFragment(MEMBERS.sql(), Map.of("a0", group));
    }

    private static ExportViews.Counts assertPreviewEqualsSnapshot(
            String name,
            SqlFragment members,
            int total,
            int suppressed,
            int exported,
            int consentUnknown,
            IdentifierType... types) {
        ExportViews.Counts preview = store.count(members, List.of(types));
        store.insert(export("PV-" + name, "PV-" + name));
        ExportViews.Counts snapshot =
                store.snapshot("PV-" + name, members, List.of(types), List.of("pv_opt"), 100);
        // 別的測試會列出製作中的匯出：用完就刪
        for (String table : List.of("audience_export_member", "audience_export")) {
            jdbc.sql("delete from " + table + " where export_id = :id").param("id", "PV-" + name).update();
        }
        assertThat(preview).as(name).isEqualTo(snapshot);
        assertThat(preview.members()).as(name).isEqualTo(total);
        assertThat(preview.suppressed()).as(name).isEqualTo(suppressed);
        assertThat(preview.exported()).as(name).isEqualTo(exported);
        assertThat(preview.noIdentifier()).as(name).isEqualTo(total - suppressed - exported);
        assertThat(preview.consentUnknown()).as(name).isEqualTo(consentUnknown);
        return preview;
    }

    private static void rule(String id, String fieldKey, String status) {
        jdbc.sql("insert into suppression_rule (rule_id, field_id, field_key, status, created_at)"
                        + " values (:id, :id, :key, :status, now())")
                .param("id", id)
                .param("key", fieldKey)
                .param("status", status)
                .update();
    }

    private static void suppress(String id, String profileId) {
        jdbc.sql("insert into suppression (suppression_id, target_type, target_value, source, created_at)"
                        + " values (:id, 'PROFILE', :p, 'MANUAL', now())")
                .param("id", id)
                .param("p", profileId)
                .update();
    }
}
