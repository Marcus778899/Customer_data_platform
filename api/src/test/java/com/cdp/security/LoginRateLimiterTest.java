package com.cdp.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;

import org.junit.jupiter.api.Test;

class LoginRateLimiterTest {

    /** 可手動撥動的時鐘。 */
    private static final class MutableClock extends Clock {
        private Instant now = Instant.parse("2026-10-22T00:00:00Z");

        void advance(Duration d) {
            now = now.plus(d);
        }

        @Override
        public ZoneOffset getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    private static final String IP = "203.0.113.1";

    private final MutableClock clock = new MutableClock();
    private final LoginRateLimiter limiter = new LoginRateLimiter(new LoginProperties(3, Duration.ofSeconds(10), 5), clock);

    private void fail(String key) {
        assertThat(limiter.tryBegin(key, IP)).isEmpty();
        limiter.finish(key, IP, LoginRateLimiter.Outcome.FAILURE);
    }

    private Duration locked(String key) {
        return limiter.tryBegin(key, IP).orElse(Duration.ZERO);
    }

    @Test
    void locks_when_count_reaches_threshold_until_last_failure_plus_lockout() {
        fail("a");
        fail("a");
        fail("a");
        assertThat(locked("a")).isEqualTo(Duration.ofSeconds(10));
        clock.advance(Duration.ofSeconds(4));
        assertThat(locked("a")).isEqualTo(Duration.ofSeconds(6));
        clock.advance(Duration.ofSeconds(6));
        assertThat(limiter.tryBegin("a", IP)).isEmpty();
    }

    @Test
    void attempts_while_locked_do_not_extend_the_lock() {
        for (int i = 0; i < 3; i++) fail("a");
        clock.advance(Duration.ofSeconds(5));
        assertThat(locked("a")).isEqualTo(Duration.ofSeconds(5));
        assertThat(locked("a")).isEqualTo(Duration.ofSeconds(5));
    }

    @Test
    void count_restarts_when_last_failure_is_older_than_lockout() {
        fail("a");
        fail("a");
        clock.advance(Duration.ofSeconds(11));
        fail("a");
        fail("a");
        assertThat(locked("a")).isZero();
        limiter.finish("a", IP, LoginRateLimiter.Outcome.ABORTED);
    }

    @Test
    void success_resets_and_keys_are_independent() {
        fail("a");
        fail("a");
        assertThat(limiter.tryBegin("a", IP)).isEmpty();
        limiter.finish("a", IP, LoginRateLimiter.Outcome.SUCCESS);
        fail("a");
        fail("a");
        assertThat(limiter.tryBegin("b", IP)).isEmpty();
    }

    @Test
    void aborted_attempt_releases_slot_without_counting() {
        for (int i = 0; i < 10; i++) {
            assertThat(limiter.tryBegin("a", IP)).isEmpty();
            limiter.finish("a", IP, LoginRateLimiter.Outcome.ABORTED);
        }
        assertThat(limiter.tryBegin("a", IP)).isEmpty();
    }

    @Test
    void in_flight_attempts_count_toward_the_threshold() {
        assertThat(limiter.tryBegin("a", IP)).isEmpty();
        assertThat(limiter.tryBegin("a", IP)).isEmpty();
        assertThat(limiter.tryBegin("a", IP)).isEmpty();
        assertThat(limiter.tryBegin("a", IP)).isPresent();
    }

    @Test
    void concurrent_wrong_passwords_never_admit_more_than_the_threshold() throws Exception {
        int threads = 40;
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(threads);
        java.util.concurrent.CountDownLatch go = new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.atomic.AtomicInteger admitted = new java.util.concurrent.atomic.AtomicInteger();
        java.util.List<java.util.concurrent.Future<?>> fs = new java.util.ArrayList<>();
        for (int i = 0; i < threads; i++) {
            fs.add(pool.submit(() -> {
                go.await();
                if (limiter.tryBegin("race", IP).isEmpty()) {
                    admitted.incrementAndGet();
                    Thread.sleep(50); // 模擬 BCrypt
                    limiter.finish("race", IP, LoginRateLimiter.Outcome.FAILURE);
                }
                return null;
            }));
        }
        go.countDown();
        for (var f : fs) f.get();
        pool.shutdown();
        assertThat(admitted.get()).isEqualTo(3);
        assertThat(limiter.tryBegin("race", IP)).isPresent();
    }

    @Test
    void email_lock_is_per_source_and_does_not_lock_other_sources() {
        for (int i = 0; i < 3; i++) {
            assertThat(limiter.tryBegin("a", "1.1.1.1")).isEmpty();
            limiter.finish("a", "1.1.1.1", LoginRateLimiter.Outcome.FAILURE);
        }
        assertThat(limiter.tryBegin("a", "1.1.1.1")).isPresent();
        assertThat(limiter.tryBegin("a", "2.2.2.2")).isEmpty();
    }

    @Test
    void source_lock_after_ip_max_failures_across_emails_and_success_does_not_reset_it() {
        for (int i = 0; i < 4; i++) fail("u" + i);
        assertThat(limiter.tryBegin("ok", IP)).isEmpty();
        limiter.finish("ok", IP, LoginRateLimiter.Outcome.SUCCESS);
        fail("u5");
        assertThat(locked("new")).isEqualTo(Duration.ofSeconds(10));
        assertThat(limiter.tryBegin("new", "9.9.9.9")).isEmpty();
        clock.advance(Duration.ofSeconds(10));
        assertThat(limiter.tryBegin("new", IP)).isEmpty();
    }

    @Test
    void blocked_by_account_gives_back_the_source_slot() {
        for (int i = 0; i < 3; i++) fail("a");
        for (int i = 0; i < 20; i++) assertThat(limiter.tryBegin("a", IP)).isPresent();
        assertThat(limiter.sourceEntries()).isEqualTo(1);
    }

    @Test
    void global_concurrency_cap_blocks_with_retry_1s_and_releases_on_finish() {
        LoginRateLimiter l = new LoginRateLimiter(new LoginProperties(50, Duration.ofSeconds(10), 50), clock, 2, 100);
        assertThat(l.tryBegin("a", "1.1.1.1")).isEmpty();
        assertThat(l.tryBegin("b", "1.1.1.2")).isEmpty();
        assertThat(l.tryBegin("c", "1.1.1.3")).contains(Duration.ofSeconds(1));
        l.finish("a", "1.1.1.1", LoginRateLimiter.Outcome.ABORTED);
        assertThat(l.tryBegin("c", "1.1.1.3")).isEmpty();
        // 被擋下的請求不計數
        assertThat(l.sourceEntries()).isEqualTo(2);
    }

    @Test
    void tables_are_capped_and_evict_least_recently_used() {
        LoginRateLimiter l = new LoginRateLimiter(new LoginProperties(3, Duration.ofSeconds(10), 5), clock, 8, 3);
        for (int i = 0; i < 10; i++) {
            assertThat(l.tryBegin("e" + i, "ip" + i)).isEmpty();
            l.finish("e" + i, "ip" + i, LoginRateLimiter.Outcome.FAILURE);
        }
        assertThat(l.accountEntries()).isEqualTo(3);
        assertThat(l.sourceEntries()).isEqualTo(3);
        assertThat(LoginRateLimiter.MAX_ENTRIES).isEqualTo(100_000);
    }

    @Test
    void ip_max_failures_below_one_fails_startup() {
        assertThatThrownBy(() -> new LoginRateLimiter(new LoginProperties(1, Duration.ofSeconds(1), 0), clock))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("cdp.login.ip-max-failures");
    }

    private void failPassword(String userId) {
        assertThat(limiter.tryBeginPasswordChange(userId)).isEmpty();
        limiter.finishPasswordChange(userId, LoginRateLimiter.Outcome.FAILURE);
    }

    @Test
    void password_change_locks_per_user_and_is_separate_from_login_counters() {
        for (int i = 0; i < 3; i++) failPassword("u1");
        assertThat(limiter.tryBeginPasswordChange("u1")).contains(Duration.ofSeconds(10));
        assertThat(limiter.tryBeginPasswordChange("u2")).isEmpty();
        limiter.finishPasswordChange("u2", LoginRateLimiter.Outcome.ABORTED);
        // 登入計數不受影響，登入失敗也不計入改密碼
        assertThat(limiter.tryBegin("u1", IP)).isEmpty();
        limiter.finish("u1", IP, LoginRateLimiter.Outcome.FAILURE);
        for (int i = 0; i < 2; i++) failPassword("u3");
        fail("u3");
        assertThat(limiter.tryBeginPasswordChange("u3")).isEmpty();
    }

    @Test
    void password_change_lock_expires_success_resets_and_attempts_do_not_extend() {
        for (int i = 0; i < 3; i++) failPassword("u1");
        clock.advance(Duration.ofSeconds(5));
        assertThat(limiter.tryBeginPasswordChange("u1")).contains(Duration.ofSeconds(5));
        clock.advance(Duration.ofSeconds(5));
        assertThat(limiter.tryBeginPasswordChange("u1")).isEmpty();
        limiter.finishPasswordChange("u1", LoginRateLimiter.Outcome.SUCCESS);
        assertThat(limiter.passwordChangeEntries()).isZero();
    }

    @Test
    void retry_after_rounds_up_to_whole_seconds() {
        assertThat(LoginRateLimiter.retryAfterSeconds(Duration.ofMillis(3001))).isEqualTo(4);
        assertThat(LoginRateLimiter.retryAfterSeconds(Duration.ofMillis(4000))).isEqualTo(4);
        assertThat(LoginRateLimiter.retryAfterSeconds(Duration.ofNanos(1))).isEqualTo(1);
        assertThat(LoginRateLimiter.retryAfterSeconds(Duration.ofMillis(2400))).isEqualTo(3);
    }

    @Test
    void invalid_settings_fail_startup_with_property_name() {
        assertThatThrownBy(() -> new LoginRateLimiter(new LoginProperties(0, Duration.ofSeconds(1), 5), clock))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("cdp.login.max-failures");
        assertThatThrownBy(() -> new LoginRateLimiter(new LoginProperties(1, Duration.ZERO, 5), clock))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("cdp.login.lockout");
        assertThatThrownBy(() -> new LoginRateLimiter(new LoginProperties(1, null, 5), clock))
                .isInstanceOf(IllegalStateException.class);
    }
}
