package com.cdp.acceptance.landingretryapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/**
 * landing-retry-api 驗收：「連續」失敗——失敗後又等一次（認不到客戶）→ failures 歸零重新計。
 * 不靠時間差：重試間隔拉到 1 小時，排程不會自己再取同一列；測試每一輪都把 next_attempt_at 改成現在
 * 來「驅動」下一輪，並等 attempts 增加（該輪處理完）才進下一步，所以輪次與識別碼的切換順序是確定的。
 */
@TestPropertySource(properties = "cdp.landing.retry-interval=PT1H")
class FailureResetAcceptanceTest extends RetryBase {

    /** 讓該列下一輪立刻到期（輪詢仍每 0.2 秒掃一次，只是這列平時被排到 1 小時後）。 */
    private void makeDue(long seq) {
        jdbc.update("update landing.event_import set next_attempt_at = now() where seq = ? and status = 'PENDING'", seq);
    }

    @Test
    void failureThenWaitAgain_resetsConsecutiveFailures() throws Exception {
        String sender = createSender();
        String email = "reset-" + uniq() + "@example.com";
        Fault fault = installFault(sender, 1000);
        createCoreProfile(email);
        Map<String, Object> idRow = jdbc.queryForMap(
                "select id_type, id_value, profile_id from profile_identifier where id_value = ?", email);
        fault.enable();

        // 第 1 輪（新列立刻處理）：認到客戶、寫 event 被 trigger 擋 → failures=1
        long seq = sendEvent(sender, "b", "R-1", email);
        await("first failure", () -> failures(seq) == 1 && attempts(seq) >= 1 ? true : null);
        assertThat(fault.calls()).isEqualTo(1);

        // 第 2 輪：先拿掉識別碼，這一輪變成「等客戶」
        jdbc.update("delete from profile_identifier where id_type = ? and id_value = ?",
                idRow.get("id_type"), idRow.get("id_value"));
        int before = attempts(seq);
        makeDue(seq);
        await("wait round", () -> attempts(seq) > before && failures(seq) == 0 ? true : null);
        assertThat(result(sender, seq).get("status")).isEqualTo("PENDING");
        assertThat(fault.calls()).as("等客戶那輪沒寫 event").isEqualTo(1);

        // 之後識別碼回來，連續失敗從 0 起算：第 1、2 次仍 PENDING，第 3 次放棄
        jdbc.update("insert into profile_identifier (id_type, id_value, profile_id, created_at) values (?, ?, ?, now())",
                idRow.get("id_type"), idRow.get("id_value"), idRow.get("profile_id"));
        for (int n = 1; n < MAX_ATTEMPTS; n++) {
            int b = attempts(seq);
            int expected = n;
            makeDue(seq);
            await("failure " + n, () -> attempts(seq) > b && failures(seq) == expected ? true : null);
            assertThat(result(sender, seq).get("status")).as("連續第 %d 次失敗還沒到上限", n).isEqualTo("PENDING");
        }
        makeDue(seq);
        Map<String, Object> r = awaitFinal(sender, seq);

        assertThat(r.get("status")).isEqualTo("REJECTED");
        assertThat(r.get("reason")).isEqualTo("PROCESSING_FAILED");
        assertThat(failures(seq)).isEqualTo(MAX_ATTEMPTS);
        assertThat(fault.calls()).as("歸零前 1 次＋歸零後連續 3 次；沒歸零的話第 3 次就會放棄").isEqualTo(1 + MAX_ATTEMPTS);
    }
}
