package com.cdp.acceptance.landinghardeningapi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.doAnswer;

import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

import com.cdp.ingest.EventStore;
import com.cdp.ingest.NormalizedEvent;
import com.cdp.profile.ProfileWriteRequest;
import com.cdp.profile.ProfileWriter;

/**
 * #362、設計 audience.md「威脅與對策」收件區列：單列任何 {@code Throwable}（含 {@code Error}，例如記憶體不足）只記該列
 * 失敗——達上限寫 PROCESSING_FAILED；同佇列其他客戶列、事件列與清理照常。
 * 故障接縫：核心寫入端（{@link ProfileWriter}、{@link EventStore}）只對帶標記的那一列丟 {@code Error}。
 */
class RowErrorIsolationAcceptanceTest extends HardeningBase {

    @MockitoSpyBean ProfileWriter writer;
    @MockitoSpyBean EventStore events;

    private String profileStatus(String batch) {
        return jdbc.queryForObject("select status from landing.profile_upsert where batch_id = ?", String.class, batch);
    }

    private String eventStatus(String batch) {
        return jdbc.queryForObject("select status from landing.event_import where batch_id = ?", String.class, batch);
    }

    private Map<String, Object> awaitDone(String table, String batch) throws Exception {
        return await(table + " " + batch, () -> {
            Map<String, Object> r = jdbc.queryForMap(
                    "select status, reason, errors::text as errors, attempts from landing." + table + " where batch_id = ?",
                    batch);
            return "PENDING".equals(r.get("status")) ? null : r;
        });
    }

    /** 早就過期的成功列：清理有在跑就會消失。 */
    private String insertExpiredRow() {
        String batch = "expired-" + uniq();
        jdbc.update(
                "insert into landing.profile_upsert (batch_id, source_id, identifiers, status, profile_id, processed_at)"
                        + " values (?, 'etl_old', '[]', 'APPLIED', 'p-old', now() - interval '30 days')",
                batch);
        return batch;
    }

    private void awaitDeleted(String batch) throws Exception {
        await("cleanup of " + batch, () -> jdbc.queryForObject(
                        "select count(*) from landing.profile_upsert where batch_id = ?", Integer.class, batch) == 0
                ? Boolean.TRUE
                : null);
    }

    private static void assertProcessingFailed(Map<String, Object> row) {
        assertThat(row.get("status")).isEqualTo("REJECTED");
        assertThat(row.get("reason")).isEqualTo("PROCESSING_FAILED");
        assertThat(row.get("errors")).isEqualTo("[]");
        assertThat(((Number) row.get("attempts")).intValue()).isEqualTo(3);
    }

    @Test
    void errorOnOneProfileRow_failsOnlyThatRow_andQueuesAndCleanupContinue() throws Exception {
        doAnswer(inv -> {
                    ProfileWriteRequest request = inv.getArgument(1);
                    if (request.attributes() != null && request.attributes().containsKey("poison")) {
                        throw new OutOfMemoryError("test: simulated oversized row");
                    }
                    return inv.callRealMethod();
                })
                .when(writer)
                .upsert(any(), any());
        String sender = createSender();
        Map<String, Object> poison = profileColumns();
        poison.put("attributes", "{\"poison\": 1}");
        insert(sender, "profile_upsert", poison);

        String email = "after-" + uniq() + "@example.com";
        Map<String, Object> next = profileColumns();
        next.put("identifiers", emailIdentifiers(email));
        insert(sender, "profile_upsert", next);
        Map<String, Object> event = eventColumns();
        event.put("identifiers", emailIdentifiers(email));
        insert(sender, "event_import", event);
        String expired = insertExpiredRow();

        assertProcessingFailed(awaitDone("profile_upsert", (String) poison.get("batch_id")));
        awaitDone("profile_upsert", (String) next.get("batch_id"));
        awaitDone("event_import", (String) event.get("batch_id"));
        assertThat(profileStatus((String) next.get("batch_id"))).isEqualTo("APPLIED");
        assertThat(eventStatus((String) event.get("batch_id"))).isEqualTo("APPLIED");
        awaitDeleted(expired);
    }

    @Test
    void errorOnOneEventRow_failsOnlyThatRow_andQueuesAndCleanupContinue() throws Exception {
        String poisonName = "poison_" + uniq();
        doAnswer(inv -> {
                    NormalizedEvent e = inv.getArgument(0);
                    if (poisonName.equals(e.name())) {
                        throw new StackOverflowError("test: simulated deeply nested row");
                    }
                    return inv.callRealMethod();
                })
                .when(events)
                .insertIfAbsent(any(), anyBoolean());
        String sender = createSender();
        String email = "ev-" + uniq() + "@example.com";
        Map<String, Object> profile = profileColumns();
        profile.put("identifiers", emailIdentifiers(email));
        insert(sender, "profile_upsert", profile);
        awaitDone("profile_upsert", (String) profile.get("batch_id"));

        Map<String, Object> poison = eventColumns();
        poison.put("name", poisonName);
        poison.put("identifiers", emailIdentifiers(email));
        insert(sender, "event_import", poison);
        Map<String, Object> next = eventColumns();
        next.put("identifiers", emailIdentifiers(email));
        insert(sender, "event_import", next);
        String expired = insertExpiredRow();

        assertProcessingFailed(awaitDone("event_import", (String) poison.get("batch_id")));
        awaitDone("event_import", (String) next.get("batch_id"));
        assertThat(eventStatus((String) next.get("batch_id"))).isEqualTo("APPLIED");
        awaitDeleted(expired);

        Map<String, Object> later = profileColumns();
        insert(sender, "profile_upsert", later);
        awaitDone("profile_upsert", (String) later.get("batch_id"));
        assertThat(profileStatus((String) later.get("batch_id"))).isEqualTo("APPLIED");
    }
}
