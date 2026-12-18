package com.cdp.acceptance.landingretryapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/**
 * landing-retry-api 驗收：「連續」失敗——失敗後又等一次（認不到客戶）→ failures 歸零重新計。
 * 重試間隔拉到 1 秒，留時間在兩次嘗試之間暫時拿掉客戶識別碼。
 */
@TestPropertySource(properties = "cdp.landing.retry-interval=PT1S")
class FailureResetAcceptanceTest extends RetryBase {

    @Test
    void failureThenWaitAgain_resetsConsecutiveFailures() throws Exception {
        String sender = createSender();
        String email = "reset-" + uniq() + "@example.com";
        Fault fault = installFault(sender, 1000);
        createCoreProfile(email);
        Map<String, Object> idRow = jdbc.queryForMap(
                "select id_type, id_value, profile_id from profile_identifier where id_value = ?", email);
        fault.enable();

        long seq = sendEvent(sender, "b", "R-1", email);
        await("first failure", () -> failures(seq) >= 1 ? true : null);
        // 下一次嘗試在 1 秒後：先拿掉識別碼，讓那次變成「等客戶」
        assertThat(failures(seq)).as("還沒到上限").isLessThan(MAX_ATTEMPTS);
        jdbc.update("delete from profile_identifier where id_type = ? and id_value = ?", idRow.get("id_type"), idRow.get("id_value"));
        int before = attempts(seq);
        await("wait again", () -> attempts(seq) > before ? true : null);

        assertThat(failures(seq)).as("等客戶一次，連續失敗重新計").isZero();
        assertThat(result(sender, seq).get("status")).isEqualTo("PENDING");

        jdbc.update("insert into profile_identifier (id_type, id_value, profile_id) values (?, ?, ?)",
                idRow.get("id_type"), idRow.get("id_value"), idRow.get("profile_id"));
        Map<String, Object> r = awaitFinal(sender, seq);

        assertThat(r.get("status")).isEqualTo("REJECTED");
        assertThat(r.get("reason")).isEqualTo("PROCESSING_FAILED");
        assertThat(failures(seq)).isEqualTo(MAX_ATTEMPTS);
        assertThat(fault.calls()).as("歸零前 1 次＋歸零後連續 3 次；沒歸零的話第 3 次就會放棄").isEqualTo(1 + MAX_ATTEMPTS);
    }
}
