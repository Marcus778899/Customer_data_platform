// 目錄是 audience-count-timeout-fix，package 沿用 journeyaudienceapi：EntryEngineBase 是 package-private。
package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;
import org.springframework.test.context.TestPropertySource;

import com.cdp.acceptance.audiencecounttimeoutfix.Slow;
import com.cdp.acceptance.audiencecounttimeoutfix.Slow.Timed;

/** 核准與定時重算跟兩個試算設定（這裡 1 秒、3 秒）都無關：重算上限 20 秒，鎖 6 秒仍要成功。 */
@TestPropertySource(properties = {
    "cdp.audience.query-timeout=PT1S",
    "CDP_AUDIENCE_ESTIMATE_TIMEOUT=PT3S",
    "cdp.audience.scan-timeout=PT20S"
})
@Timeout(value = 120, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class ScanOutlivesEstimateAcceptanceTest extends EntryEngineBase {

    @Autowired Environment env;

    @Test
    void approvalAndRecompute_outliveBothEstimateLimits() throws Exception {
        String seg = fieldAudience();
        Actor editor = actor("EDITOR");
        Actor admin = actor("ADMIN");
        String journey = newDraft(editor, entryJourney(seg));
        String review = submit(editor, journey);

        CompletableFuture<Timed> approval;
        try (Slow.Lock lock = Slow.lock(env, "profile")) {
            approval = Slow.start(() -> approveRaw(admin, journey, review));
            Slow.awaitBlocked(jdbc, 1);
            Thread.sleep(6000);
            assertThat(approval.isDone()).isFalse();
        }
        ok(Slow.get(approval).resp(), 200);

        try {
            String p = member();
            clock.advance(ONE_SCAN);
            CompletableFuture<Void> round;
            try (Slow.Lock lock = Slow.lock(env, "profile")) {
                round = CompletableFuture.runAsync(this::settle);
                Slow.awaitBlocked(jdbc, 1);
                Thread.sleep(6000);
            }
            round.get(30, TimeUnit.SECONDS);
            assertEnrolledOnce(journey, List.of(p));
        } finally {
            stop(journey);
        }
    }
}
