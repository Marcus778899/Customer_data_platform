package com.cdp.acceptance.landingeventimport;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** landing-event-import 驗收：契約 landing.md §4「事件 ID」向量（固定送件帳號 etl_vector，值由獨立計算產生）。 */
class EventIdVectorAcceptanceTest extends LandingEventBase {

    private static final String SENDER = "etl_vector";

    private static final Map<String, String> VECTORS = Map.of(
            "ORD-1001", "473ETG24R77FPK9RRYNWSV353N",
            "ord-1001", "1CRBMTQ0ZR8EK81DF4J76Z5Y78", // 區分大小寫
            " ORD-1001", "4QJT18QYMC4HHDJ2S74D3V4JTW", // 不 trim
            "訂單-001", "4YJF90AZ50PY9TSYGM6QBVTH9Q", // UTF-8
            "a".repeat(200), "3MHZFB109HTKSJ0T25F2D6XHA5", // 長度上限
            "x", "1P2QM7KMQRP8FBY2W3CEEWDA0V");

    @Test
    void eventId_matchesContractVectors() throws Exception {
        createSender(SENDER);
        String email = "vec-" + uniq() + "@example.com";
        createCoreProfile(List.of(ident("EMAIL", email)));

        for (Map.Entry<String, String> v : VECTORS.entrySet()) {
            // 這個送件帳號在共用資料庫可能已有同鍵事件（重跑）：不論 APPLIED 或 DUPLICATE，event_id 都要等於向量
            long seq = sendEvent(SENDER, "vec-" + uniq(), v.getKey(), newEventName(),
                    OffsetDateTime.now().minusMinutes(1), List.of(ident("EMAIL", email)), null, false);
            Map<String, Object> r = awaitEvent(SENDER, seq);
            assertThat(r.get("status")).as(v.getKey()).isIn("APPLIED", "DUPLICATE");
            assertThat(r.get("event_id")).as(v.getKey()).isEqualTo(v.getValue());
            assertThat(jdbc.queryForObject("select count(*) from event where event_id = ?", Integer.class, v.getValue()))
                    .isEqualTo(1);
        }
    }

    @Test
    void eventId_isUlidShaped_andFirstCharIs0to7() throws Exception {
        String sender = createSender();
        String email = "shape-" + uniq() + "@example.com";
        createCoreProfile(List.of(ident("EMAIL", email)));
        for (int i = 0; i < 5; i++) {
            long seq = sendEvent(sender, "shape", "K" + i, newEventName(), List.of(ident("EMAIL", email)));
            String id = (String) awaitEvent(sender, seq).get("event_id");
            assertThat(id).matches("[0-7][0-9A-HJKMNP-TV-Z]{25}");
            assertThat(id).isEqualTo(expectedEventId(sender, "K" + i));
        }
    }
}
