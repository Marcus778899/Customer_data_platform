package com.cdp.acceptance.fieldregistryapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** fields.md §4：PENDING 上限 2,000 筆（事件＋欄位合計）；手動新增不受限。獨立資料庫才數得準。 */
@TestPropertySource(properties = "cdp.test.context=field-cap")
class PendingCapAcceptanceTest extends FieldBase {

    private static final String PENDING_TOTAL =
            "select (select count(*) from field_definition where status = 'PENDING')"
                    + " + (select count(*) from event_definition where status = 'PENDING')";

    private int pending() {
        return jdbc.queryForObject(PENDING_TOTAL, Integer.class);
    }

    @Test
    void pendingStopsAtTwoThousand_butManualCreationStillWorks() throws Exception {
        Map<String, Object> attributes = new LinkedHashMap<>();
        for (int i = 0; i < 2100; i++) attributes.put("k" + i, 1);
        AtomicInteger round = new AtomicInteger();
        await("2000 pending definitions", () -> {
            try {
                // 有界集合可能分批收下：同一批鍵重送（值換掉，確定是一次寫入）
                if (round.get() % 20 == 0) {
                    int value = round.get();
                    attributes.replaceAll((k, v) -> value);
                    putProfile(new LinkedHashMap<>(attributes));
                }
                round.incrementAndGet();
                return pending() >= 2000 ? Boolean.TRUE : null;
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        });

        String name = "evt_over_" + uniq();
        ingest(name, obj("amount", 1));
        putProfile(new LinkedHashMap<>(attributes));
        Thread.sleep(7_000);
        assertThat(pending()).isEqualTo(2000);
        assertThat(findEvent(name)).as("超過上限不再登記").isNull();

        createEvent("manual_" + uniq(), "手動事件");
        createField(null, "manual_" + uniq(), "手動欄位", "STRING", "PUBLIC");
    }
}
