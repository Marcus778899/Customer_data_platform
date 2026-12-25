package com.cdp.acceptance.authpasswordlimitapi;

import static com.cdp.acceptance.security.AuthHttp.PASSWORD;
import static com.cdp.acceptance.security.AuthHttp.credentials;
import static com.cdp.acceptance.security.AuthHttp.uniqueEmail;
import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;

import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;
import com.cdp.acceptance.security.SecurityTestSupport;

/** auth-password-limit-api 驗收：auth.md 第 3 節「改密碼限速」。門檻 3 次、鎖定 4 秒。 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "spring.rabbitmq.listener.simple.auto-startup=false",
            "cdp.login.max-failures=3",
            "cdp.login.lockout=PT4S",
            "cdp.login.ip-max-failures=1000"
        })
@ActiveProfiles("test")
@Import(SecurityTestSupport.class)
class PasswordRateLimitAcceptanceTest {

    private static final String WRONG = "definitely-wrong-password";
    private static final String NEXT = "another-long-password-9";
    private static final String THIRD = "third-long-password-42";

    @LocalServerPort int port;

    private Resp change(String cookie, String current, String next) throws Exception {
        return AuthHttp.session(
                port,
                "POST",
                "/api/v1/auth/password",
                cookie,
                "{\"current_password\":\"" + current + "\",\"new_password\":\"" + next + "\"}");
    }

    private Resp login(String email, String password) throws Exception {
        return AuthHttp.sendRaw(port, "POST", "/api/v1/auth/login", null, credentials(email, password));
    }

    private void assertWrong(Resp r) {
        assertThat(r.status()).as(r.body()).isEqualTo(401);
        assertThat(r.code()).isEqualTo("INVALID_CREDENTIALS");
    }

    private void assertLocked(Resp r) {
        assertThat(r.status()).as(r.body()).isEqualTo(429);
        assertThat(r.headers().firstValue("Content-Type").orElse("")).startsWith("application/problem+json");
        assertThat(r.code()).isEqualTo("LOGIN_RATE_LIMITED");
        assertThat(r.headers().firstValue("Retry-After")).isPresent();
    }

    private int retryAfter(Resp r) {
        return Integer.parseInt(r.headers().firstValue("Retry-After").orElseThrow());
    }

    private void lock(String cookie) throws Exception {
        for (int i = 0; i < 3; i++) assertWrong(change(cookie, WRONG, NEXT));
    }

    private void assertAlive(String cookie) throws Exception {
        Resp r = AuthHttp.session(port, "GET", "/api/v1/auth/me", cookie, null);
        assertThat(r.status()).as(r.body()).isEqualTo(200);
    }

    private String newUserSession(String email) throws Exception {
        AuthHttp.createUserId(port, email, "VIEWER");
        return AuthHttp.login(port, email, PASSWORD);
    }

    @Test
    void locks_after_max_failures_even_with_correct_current_password_and_does_not_change_password()
            throws Exception {
        String email = uniqueEmail();
        String cookie = newUserSession(email);
        lock(cookie);
        Resp locked = change(cookie, PASSWORD, NEXT);
        assertLocked(locked);
        assertThat(retryAfter(locked)).isEqualTo(4);
        assertLocked(change(cookie, WRONG, NEXT));
        assertThat(login(email, PASSWORD).status()).isEqualTo(204);
        assertThat(login(email, NEXT).status()).isEqualTo(401);
    }

    @Test
    void retry_after_is_remaining_seconds_rounded_up() throws Exception {
        String cookie = newUserSession(uniqueEmail());
        lock(cookie);
        Thread.sleep(1500);
        Resp r = change(cookie, PASSWORD, NEXT);
        assertLocked(r);
        assertThat(retryAfter(r)).isEqualTo(3);
    }

    @Test
    void lock_expires_after_the_lockout_period() throws Exception {
        String cookie = newUserSession(uniqueEmail());
        lock(cookie);
        assertLocked(change(cookie, PASSWORD, NEXT));
        Thread.sleep(4500);
        assertThat(change(cookie, PASSWORD, NEXT).status()).isEqualTo(204);
    }

    @Test
    void attempts_while_locked_do_not_extend_the_lock() throws Exception {
        String cookie = newUserSession(uniqueEmail());
        lock(cookie);
        Thread.sleep(2000);
        assertLocked(change(cookie, WRONG, NEXT));
        Thread.sleep(2600); // 距最後一次失敗約 4.6 秒
        assertThat(change(cookie, PASSWORD, NEXT).status()).isEqualTo(204);
    }

    @Test
    void counter_restarts_when_last_failure_is_older_than_lockout() throws Exception {
        String cookie = newUserSession(uniqueEmail());
        assertWrong(change(cookie, WRONG, NEXT));
        assertWrong(change(cookie, WRONG, NEXT));
        Thread.sleep(4500);
        assertWrong(change(cookie, WRONG, NEXT));
        assertWrong(change(cookie, WRONG, NEXT));
        assertThat(change(cookie, PASSWORD, NEXT).status()).isEqualTo(204);
    }

    @Test
    void success_resets_the_counter() throws Exception {
        String cookie = newUserSession(uniqueEmail());
        assertWrong(change(cookie, WRONG, NEXT));
        assertWrong(change(cookie, WRONG, NEXT));
        assertThat(change(cookie, PASSWORD, NEXT).status()).isEqualTo(204);
        assertWrong(change(cookie, WRONG, THIRD));
        assertWrong(change(cookie, WRONG, THIRD));
        // 若沒歸零，這次會是 429
        assertThat(change(cookie, NEXT, THIRD).status()).isEqualTo(204);
    }

    @Test
    void validation_errors_do_not_count() throws Exception {
        String cookie = newUserSession(uniqueEmail());
        for (int i = 0; i < 5; i++) {
            Resp r = change(cookie, PASSWORD, "short");
            assertThat(r.status()).as(r.body()).isEqualTo(400);
            assertThat(r.code()).isEqualTo("VALIDATION_FAILED");
        }
        assertThat(change(cookie, PASSWORD, NEXT).status()).isEqualTo(204);
    }

    @Test
    void password_failures_do_not_affect_login_counter() throws Exception {
        String email = uniqueEmail();
        String cookie = newUserSession(email);
        lock(cookie);
        assertLocked(change(cookie, PASSWORD, NEXT));
        // 登入計數仍是 0：可再錯 2 次不鎖，成功登入照常
        assertWrong(login(email, WRONG));
        assertWrong(login(email, WRONG));
        assertThat(login(email, PASSWORD).status()).isEqualTo(204);
    }

    @Test
    void login_lock_does_not_affect_password_change() throws Exception {
        String email = uniqueEmail();
        String cookie = newUserSession(email);
        for (int i = 0; i < 3; i++) assertWrong(login(email, WRONG));
        assertThat(login(email, PASSWORD).status()).isEqualTo(429); // 登入已鎖
        assertThat(change(cookie, PASSWORD, NEXT).status()).isEqualTo(204);
    }

    @Test
    void login_failures_do_not_count_toward_password_lock() throws Exception {
        String email = uniqueEmail();
        String cookie = newUserSession(email);
        assertWrong(login(email, WRONG));
        assertWrong(login(email, WRONG));
        assertWrong(change(cookie, WRONG, NEXT));
        assertWrong(change(cookie, WRONG, NEXT));
        assertWrong(change(cookie, WRONG, NEXT)); // 改密碼才第 3 次；若混計早已 429
    }

    @Test
    void successful_login_does_not_reset_password_counter() throws Exception {
        String email = uniqueEmail();
        String cookie = newUserSession(email);
        assertWrong(change(cookie, WRONG, NEXT));
        assertWrong(change(cookie, WRONG, NEXT));
        assertThat(login(email, PASSWORD).status()).isEqualTo(204);
        assertWrong(change(cookie, WRONG, NEXT)); // 第 3 次
        assertLocked(change(cookie, PASSWORD, NEXT));
    }

    @Test
    void lock_does_not_log_out_existing_sessions() throws Exception {
        String email = uniqueEmail();
        String cookie = newUserSession(email);
        String other = AuthHttp.login(port, email, PASSWORD);
        lock(cookie);
        assertLocked(change(cookie, PASSWORD, NEXT));
        assertAlive(cookie);
        assertAlive(other);
    }

    @Test
    void other_users_are_not_affected() throws Exception {
        String cookieA = newUserSession(uniqueEmail());
        String cookieB = newUserSession(uniqueEmail());
        lock(cookieA);
        assertLocked(change(cookieA, PASSWORD, NEXT));
        assertThat(change(cookieB, PASSWORD, NEXT).status()).isEqualTo(204);
    }
}
