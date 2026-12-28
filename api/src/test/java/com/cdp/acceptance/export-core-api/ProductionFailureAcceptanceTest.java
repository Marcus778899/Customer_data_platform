package com.cdp.acceptance.exportcoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.test.context.TestPropertySource;

import tools.jackson.databind.JsonNode;

/** export.md §3「製作時發生」表（超過一百萬人見 RowLimitAcceptanceTest）。 */
@TestPropertySource(properties = "cdp.export.timeout=PT3S")
@ExtendWith(OutputCaptureExtension.class)
class ProductionFailureAcceptanceTest extends ExportBase {

    private String member;
    private String profile;

    private String pending() throws Exception {
        String g = "g" + uniq();
        member = "secret-member-" + uniq();
        String key = ensureField("fail_attr", "失敗測試欄", "STRING", "PII");
        profile = person(g, obj("fail_attr", "secret-attr-" + member), ident("MEMBER_ID", member));
        return create(audienceOf(g), List.of("MEMBER_ID"), List.of(key));
    }

    private void assertFailed(String id, String failure) throws Exception {
        JsonNode e = export(id);
        assertThat(e.path("status").asString()).as(e.toString()).isEqualTo("FAILED");
        assertThat(e.path("failure").asString()).isEqualTo(failure);
        for (String field : List.of("counts", "snapshot_at", "csv_expires_at", "expires_at", "purged_at")) {
            assertThat(e.path(field).isNull()).as(field).isTrue();
        }
        assertThat(e.path("csv_available").asBoolean()).isFalse();
        assertThat(members(id)).isZero();
        assertThat(detail(id).toString()).doesNotContain(member, profile);
    }

    private void assertNoListContentIn(CapturedOutput output) {
        assertThat(output.getAll()).doesNotContain(member, profile);
    }

    @Test
    void timeout_failsImmediately(CapturedOutput output) throws Exception {
        String id = pending();
        try (Held held = blockProduction()) {
            background(this::runLoop).get(40, java.util.concurrent.TimeUnit.SECONDS);
        }
        assertFailed(id, "QUERY_TIMEOUT");
        assertThat(attempts(id)).isEqualTo(1);
        assertNoListContentIn(output);
        // 可以再建一份
        String segment = export(id).path("segment_id").asString();
        ok(createRaw(admin(), segment, 1, List.of("MEMBER_ID"), List.of()), 201);
    }

    @Test
    void permanentDatabaseErrors_failImmediately(CapturedOutput output) throws Exception {
        for (String sqlState : List.of("23514", "22012", "42501")) {
            String id = pending();
            injectFault("audience_export_member", "insert", sqlState);
            runLoop();
            assertFailed(id, "PROCESSING_FAILED");
            assertThat(attempts(id)).as(sqlState).isEqualTo(1);
            assertNoListContentIn(output);
            dropInjectedTriggers();
        }
    }

    @Test
    void nonDatabaseError_failsImmediately() throws Exception {
        String id = pending();
        // 固定版本的條件壞掉：解析時在 Java 端就失敗
        jdbc.update("update audience_version set definition = '{\"tree\": {\"type\": \"bogus\"}}'::jsonb"
                + " where segment_id = (select segment_id from audience_export where export_id = ?)", id);
        runLoop();
        assertThat(status(id)).isEqualTo("FAILED");
        assertThat(jdbc.queryForObject("select failure from audience_export where export_id = ?", String.class, id))
                .isEqualTo("PROCESSING_FAILED");
        assertThat(attempts(id)).isEqualTo(1);
        assertThat(members(id)).isZero();
    }

    @Test
    void transientErrors_retry_andTheThirdFailureIsFinal(CapturedOutput output) throws Exception {
        String id = pending();
        injectFault("audience_export_member", "insert", "40001");
        for (int attempt = 1; attempt <= 2; attempt++) {
            runLoop();
            assertThat(export(id).path("status").asString()).isEqualTo("PREPARING");
            assertThat(attempts(id)).isEqualTo(attempt);
            assertThat(members(id)).isZero();
        }
        runLoop();
        assertFailed(id, "PROCESSING_FAILED");
        assertThat(attempts(id)).isEqualTo(3);
        assertNoListContentIn(output);
    }

    @Test
    void transientError_thenSuccess_isReady() throws Exception {
        String id = pending();
        injectFault("audience_export_member", "insert", "53200");
        runLoop();
        assertThat(status(id)).isEqualTo("PREPARING");
        dropInjectedTriggers();
        ready(id);
        assertThat(attempts(id)).isEqualTo(2);
        assertThat(members(id)).isEqualTo(1);
    }

    @Test
    void stoppedMidway_countsAsAnAttempt() throws Exception {
        // 已經試過 2 次且沒有人在做：還能做第 3 次
        String second = pending();
        jdbc.update("update audience_export set attempts = 2 where export_id = ?", second);
        ready(second);
        assertThat(attempts(second)).isEqualTo(3);
        // 3 次用完卻還在製作中 = 上次做到一半服務停掉
        String third = pending();
        jdbc.update("update audience_export set attempts = 3 where export_id = ?", third);
        runLoop();
        assertFailed(third, "PROCESSING_FAILED");
        assertThat(attempts(third)).isEqualTo(3);
    }
}
