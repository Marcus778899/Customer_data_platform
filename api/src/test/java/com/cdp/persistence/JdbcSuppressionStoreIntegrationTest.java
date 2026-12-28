package com.cdp.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

import com.cdp.suppression.SuppressionStore;
import com.cdp.suppression.Suppressions;

import tools.jackson.databind.json.JsonMapper;

/** 發送與匯出用的封鎖判斷、退訂值比對（真的 PostgreSQL）。 */
class JdbcSuppressionStoreIntegrationTest {

    private static final Instant NOW = Instant.parse("2026-12-28T00:00:00Z");

    private static JdbcClient jdbc;
    private static JdbcSuppressionStore store;
    private static Suppressions suppressions;

    @BeforeAll
    static void migrate() {
        jdbc = PgTestDb.fresh();
        store = new JdbcSuppressionStore(jdbc, new JsonMapper());
        suppressions = new Suppressions(store);
    }

    private static void profile(String id, String attributes) {
        jdbc.sql("insert into profile (profile_id, attributes, created_at, updated_at)"
                        + " values (:id, cast(:a as jsonb), now(), now())")
                .param("id", id)
                .param("a", attributes)
                .update();
    }

    private static void enrollment(String id, String profileId) {
        jdbc.sql("insert into enrollment_record (enrollment_id, journey_id, journey_version, profile_id, status,"
                        + " current_node_id, trigger_snapshot, enrolled_at, updated_at) values (:id, 'j', 1, :p, 'ACTIVE', 'n',"
                        + " '{}'::jsonb, now(), now())")
                .param("id", id)
                .param("p", profileId)
                .update();
    }

    @Test
    void enrollmentIsSuppressedThroughAnyIdentifierOfTheProfile() {
        profile("p-mail", "{}");
        profile("p-free", "{}");
        jdbc.sql("insert into profile_identifier (id_type, id_value, profile_id, created_at)"
                        + " values ('MEMBER_ID', 'M-1', 'p-mail', now())")
                .update();
        enrollment("e-mail", "p-mail");
        enrollment("e-free", "p-free");
        jdbc.sql("insert into suppression_import (import_id, id_type, total, added, duplicated, invalid,"
                        + " created_at) values ('i1', 'MEMBER_ID', 1, 1, 0, 0, now())")
                .update();
        jdbc.sql("insert into suppression (suppression_id, target_type, target_value, source, import_id,"
                        + " created_at) values ('s1', 'MEMBER_ID', 'M-1', 'IMPORT', 'i1', now())")
                .update();

        assertThat(suppressions.isSuppressed("p-mail")).isTrue();
        assertThat(suppressions.isEnrollmentSuppressed("e-mail")).isTrue();
        assertThat(suppressions.isSuppressed("p-free")).isFalse();
        assertThat(suppressions.isEnrollmentSuppressed("e-free")).isFalse();
        assertThat(suppressions.isEnrollmentSuppressed("missing")).isFalse();

        store.lift(List.of("s1"), null, NOW, "x");
        assertThat(suppressions.isSuppressed("p-mail")).isFalse();
        assertThat(suppressions.isEnrollmentSuppressed("e-mail")).isFalse();
    }

    @Test
    void optOutComparisonTrimsUnicodeWhitespaceAndIgnoresCase() {
        profile("p-space", "{\"k\":\"　Yes\\t\"}");
        profile("p-nbsp", "{\"k\":\" yes\\n\"}");
        profile("p-blank", "{\"k\":\"　 \"}");
        profile("p-object", "{\"k\":{\"a\":\"yes\"}}");
        profile("p-null", "{\"k\":null}");

        assertThat(store.matchingProfiles("k", List.of("yes"))).containsExactlyInAnyOrder("p-space", "p-nbsp");
        assertThat(store.matchingProfiles("k", null)).containsExactlyInAnyOrder("p-space", "p-nbsp");
        assertThat(store.preview("k", List.of("no")))
                .isEqualTo(new SuppressionStore.PreviewCounts(0, 0, 2));
    }
}
