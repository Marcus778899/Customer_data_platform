package com.cdp.acceptance.landinghardeningapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/**
 * 契約 landing.md §1（#362、#364）：超過上限的新列寫入時被拒（以 {@code octet_length(欄位::text)} 計）、
 * {@code batch_id} 不可含控制字元。邊界：剛好等於上限可寫，多 1 byte 不可。
 */
class RowLimitsAcceptanceTest extends HardeningBase {

    private static final int KB = 1024;

    /** {@code ::text} 輸出剛好 {@code bytes} 位元組的 JSON 物件（{@code {"k": "xx…"}}）。 */
    private String jsonObject(int bytes) {
        return verified("{\"k\": \"" + "x".repeat(bytes - 9) + "\"}", bytes);
    }

    /** {@code ::text} 輸出剛好 {@code bytes} 位元組的 JSON 陣列（{@code ["xx…"]}）。 */
    private String jsonArray(int bytes) {
        return verified("[\"" + "x".repeat(bytes - 4) + "\"]", bytes);
    }

    private String verified(String json, int bytes) {
        assertThat(jdbc.queryForObject("select octet_length(?::jsonb::text)", Integer.class, json)).isEqualTo(bytes);
        return json;
    }

    private void assertLimit(String table, String column, String atLimit, String over) throws Exception {
        String sender = createSender();
        Map<String, Object> ok = "profile_upsert".equals(table) ? profileColumns() : eventColumns();
        ok.put(column, atLimit);
        insert(sender, table, ok);
        Map<String, Object> bad = "profile_upsert".equals(table) ? profileColumns() : eventColumns();
        bad.put(column, over);
        assertCheckViolation(table + "." + column + " 超過上限", () -> insert(sender, table, bad));
        assertThat(jdbc.queryForObject(
                        "select count(*) from landing." + table + " where source_id = ?", Integer.class, sender))
                .isEqualTo(1);
    }

    @Test
    void identifiers_limitIs32KB() throws Exception {
        for (String table : List.of("profile_upsert", "event_import")) {
            assertLimit(table, "identifiers", jsonArray(32 * KB), jsonArray(32 * KB + 1));
        }
    }

    @Test
    void attributesAndProperties_limitIs64KB() throws Exception {
        assertLimit("profile_upsert", "attributes", jsonObject(64 * KB), jsonObject(64 * KB + 1));
        assertLimit("event_import", "properties", jsonObject(64 * KB), jsonObject(64 * KB + 1));
    }

    @Test
    void sourcePayload_limitIs256KB() throws Exception {
        for (String table : List.of("profile_upsert", "event_import")) {
            assertLimit(table, "source_payload", jsonObject(256 * KB), jsonObject(256 * KB + 1));
        }
    }

    @Test
    void externalKeyAndName_limitIs1KBInBytes() throws Exception {
        assertLimit("event_import", "external_key", "k".repeat(KB), "k".repeat(KB + 1));
        assertLimit("event_import", "name", "n".repeat(KB), "n".repeat(KB + 1));
        // 以位元組計不是字數：341 個中文字 = 1023 bytes，342 個 = 1026 bytes
        assertLimit("event_import", "external_key", "訂".repeat(341), "訂".repeat(342));
        assertLimit("event_import", "name", "單".repeat(341), "單".repeat(342));
    }

    @Test
    void batchId_withControlCharacters_isRejected() throws Exception {
        String sender = createSender();
        String forged = "2026-01-01 ERROR landing_processing_failed source_id=other";
        List<String> bad = List.of(
                "b\n" + forged,
                "b\r" + forged,
                "b\r\n" + forged,
                "b\tx",
                "b" + (char) 27 + "[2Kx",
                "b" + (char) 1,
                "b" + (char) 127,
                "trailing\n");
        for (String batch : bad) {
            Map<String, Object> p = profileColumns();
            p.put("batch_id", batch);
            assertCheckViolation("profile batch_id " + printable(batch), () -> insert(sender, "profile_upsert", p));
            Map<String, Object> e = eventColumns();
            e.put("batch_id", batch);
            assertCheckViolation("event batch_id " + printable(batch), () -> insert(sender, "event_import", e));
        }
    }

    @Test
    void batchId_withSpacesAndNonAscii_isStillAccepted() throws Exception {
        String sender = createSender();
        Map<String, Object> p = profileColumns();
        p.put("batch_id", "批次 2026-12-01 #1 ?&'");
        insert(sender, "profile_upsert", p);
        Map<String, Object> e = eventColumns();
        e.put("batch_id", "批次 2026-12-01 #1 ?&'");
        insert(sender, "event_import", e);
    }

    private static String printable(String s) {
        StringBuilder b = new StringBuilder();
        s.chars().forEach(c -> b.append(c < 32 || c == 127 ? "<" + c + ">" : String.valueOf((char) c)));
        return b.toString();
    }
}
