package com.cdp.acceptance.exportcoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.test.context.TestPropertySource;

import tools.jackson.databind.JsonNode;

/** export.md §3：放進名單超過 1,000,000 人立刻失敗，剛好可以。資料直接寫資料庫。 */
@TestPropertySource(properties = "cdp.export.timeout=PT20M")
class RowLimitAcceptanceTest extends ExportBase {

    @Test
    @Timeout(value = 20, unit = TimeUnit.MINUTES, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
    void moreThanOneMillion_fails_andExactlyOneMillionSucceeds() throws Exception {
        String g = "g" + uniq();
        String segment = bulkAudience(g, 1_000_001, 1);

        String over = create(segment, List.of("MEMBER_ID"), List.of());
        runLoop();
        JsonNode failed = export(over);
        assertThat(failed.path("status").asString()).as(failed.toString()).isEqualTo("FAILED");
        assertThat(failed.path("failure").asString()).isEqualTo("TOO_MANY_ROWS");
        assertThat(attempts(over)).isEqualTo(1);
        assertThat(members(over)).isZero();

        // 受眾人數仍是 1,000,001，放進名單的剛好一百萬
        jdbc.update("delete from profile_identifier where id_type = 'MEMBER_ID' and id_value = ?", g + "-1");
        String exact = create(segment, List.of("MEMBER_ID"), List.of());
        JsonNode e = ready(exact);
        assertThat(e.path("counts").path("members").asInt()).isEqualTo(1_000_001);
        assertThat(e.path("counts").path("exported").asInt()).isEqualTo(1_000_000);
        jdbc.execute("truncate table audience_export_member, profile_identifier, profile cascade");
    }
}
