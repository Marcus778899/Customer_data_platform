package com.cdp.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.security.LoginProperties;
import com.cdp.security.LoginRateLimiter;

class UserServiceTest {

    private static final Instant T = Instant.parse("2026-10-22T00:00:00.123456789Z");

    private final AppUserStore store = mock(AppUserStore.class);
    private final PasswordHasher hasher = mock(PasswordHasher.class);
    private final UserAuditStore audit = mock(UserAuditStore.class);
    private final TransactionTemplate tx = mock(TransactionTemplate.class);
    private final Clock clock = Clock.fixed(T, ZoneOffset.UTC);
    private final LoginRateLimiter limiter =
            new LoginRateLimiter(new LoginProperties(3, Duration.ofSeconds(10), 5), clock);
    private final UserService service =
            new UserService(store, hasher, () -> "01JD0USER0000000000000009", clock, tx, limiter, audit);

    @SuppressWarnings("unchecked")
    UserServiceTest() {
        when(tx.execute(any())).thenAnswer(inv -> ((TransactionCallback<Object>) inv.getArgument(0)).doInTransaction(null));
        when(hasher.hash(any())).thenReturn("$2a$hashed");
    }

    private static AppUser user(String id, UserRole role, UserStatus status) {
        return new AppUser(id, id + "@example.com", "n", "$2a$old", role, status, T, T, 0);
    }

    private static UpdateUserRequest patch(String role, String status) {
        return new UpdateUserRequest(null, role, status, null);
    }

    @Test
    void create_lowercases_email_truncates_time_to_micros_and_hashes_password() {
        UserResponse r = service.create(new CreateUserRequest(" Ops@Example.COM ", "Ops", "EDITOR", "correct-horse-battery"), null);
        assertThat(r.email()).isEqualTo("ops@example.com");
        assertThat(r.status()).isEqualTo(UserStatus.ACTIVE);
        assertThat(r.createdAt()).isEqualTo(Instant.parse("2026-10-22T00:00:00.123456Z"));
        verify(store).insert(any());
    }

    @Test
    void create_rejects_bad_input_collecting_all_fields_and_does_not_insert() {
        assertThatThrownBy(() -> service.create(new CreateUserRequest("nope", "", "ROOT", "short"), null))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.code()).isEqualTo(ErrorCode.VALIDATION_FAILED);
                    assertThat(e.errors()).extracting("field")
                            .containsExactly("email", "display_name", "role", "password");
                });
        verify(store, never()).insert(any());
    }

    @Test
    void duplicate_email_is_email_taken() {
        org.mockito.Mockito.doThrow(new DuplicateKeyException("dup")).when(store).insert(any());
        assertThatThrownBy(() -> service.create(new CreateUserRequest("a@example.com", "A", "VIEWER", "correct-horse-battery"), null))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.EMAIL_TAKEN));
    }

    @Test
    void sole_active_admin_cannot_be_demoted_or_disabled_and_nothing_is_written() {
        when(store.lockActiveAdminIds()).thenReturn(List.of("a"));
        when(store.lockById("a")).thenReturn(Optional.of(user("a", UserRole.ADMIN, UserStatus.ACTIVE)));
        for (UpdateUserRequest req : List.of(patch("VIEWER", null), patch(null, "DISABLED"), patch("EDITOR", "DISABLED"))) {
            assertThatThrownBy(() -> service.update("a", req, null))
                    .isInstanceOfSatisfying(ApiException.class, e -> {
                        assertThat(e.code()).isEqualTo(ErrorCode.LAST_ADMIN);
                        assertThat(e.getMessage()).isEqualTo("至少要保留一位啟用中的管理員。");
                    });
        }
        verify(store, never()).update(any(), any(), any(), any(), any(), anyBoolean(), any());
    }

    @Test
    void admin_may_change_when_another_admin_remains_or_when_not_losing_admin() {
        when(store.lockActiveAdminIds()).thenReturn(List.of("a", "b"));
        when(store.lockById("a")).thenReturn(Optional.of(user("a", UserRole.ADMIN, UserStatus.ACTIVE)));
        when(store.findById("a")).thenReturn(Optional.of(user("a", UserRole.VIEWER, UserStatus.ACTIVE)));
        assertThat(service.update("a", patch("VIEWER", null), null).role()).isEqualTo(UserRole.VIEWER);

        when(store.lockActiveAdminIds()).thenReturn(List.of("a"));
        when(store.findById("a")).thenReturn(Optional.of(user("a", UserRole.ADMIN, UserStatus.ACTIVE)));
        assertThat(service.update("a", new UpdateUserRequest("renamed", "ADMIN", "ACTIVE", null), null).userId()).isEqualTo("a");
    }

    @Test
    void missing_user_is_404_and_bad_values_are_400_before_touching_the_database() {
        when(store.lockActiveAdminIds()).thenReturn(List.of());
        when(store.lockById("x")).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.update("x", patch(null, null), null))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.USER_NOT_FOUND));
        assertThatThrownBy(() -> service.update("x", patch("ROOT", "DELETED"), null))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.errors()).extracting("field")
                        .containsExactly("role", "status"));
    }

    @Test
    void password_change_checks_current_password_and_rules() {
        AppUser u = user("a", UserRole.EDITOR, UserStatus.ACTIVE);
        when(store.findById("a")).thenReturn(Optional.of(u));
        when(hasher.matches("old-password-123", "$2a$old")).thenReturn(false);
        assertThatThrownBy(() -> service.changePassword("a", "old-password-123", "brand-new-password"))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.INVALID_CREDENTIALS));
        assertThatThrownBy(() -> service.changePassword("a", "old-password-123", "short"))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.VALIDATION_FAILED));
        verify(store, never()).update(any(), any(), any(), any(), any(), anyBoolean(), any());
    }

    private void stubPasswordUser() {
        when(store.findById("a")).thenReturn(Optional.of(user("a", UserRole.EDITOR, UserStatus.ACTIVE)));
        when(hasher.matches("old-password-123", "$2a$old")).thenReturn(true);
        when(hasher.matches("wrong-password-123", "$2a$old")).thenReturn(false);
    }

    private void assertCode(Runnable call, ErrorCode code) {
        assertThatThrownBy(call::run)
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(code));
    }

    @Test
    void password_change_locks_after_max_wrong_current_passwords_without_running_bcrypt() {
        stubPasswordUser();
        for (int i = 0; i < 3; i++) {
            assertCode(() -> service.changePassword("a", "wrong-password-123", "brand-new-password"),
                    ErrorCode.INVALID_CREDENTIALS);
        }
        org.mockito.Mockito.clearInvocations(hasher);
        // 鎖定中連正確的舊密碼也擋下，且不跑 BCrypt、不改密碼
        assertCode(() -> service.changePassword("a", "old-password-123", "brand-new-password"),
                ErrorCode.LOGIN_RATE_LIMITED);
        verify(hasher, never()).matches(any(), any());
        verify(store, never()).update(any(), any(), any(), any(), any(), anyBoolean(), any());
    }

    @Test
    void password_change_counts_per_user_and_validation_errors_do_not_count() {
        stubPasswordUser();
        when(store.findById("b")).thenReturn(Optional.of(user("b", UserRole.EDITOR, UserStatus.ACTIVE)));
        for (int i = 0; i < 5; i++) {
            assertCode(() -> service.changePassword("a", "old-password-123", "short"), ErrorCode.VALIDATION_FAILED);
        }
        for (int i = 0; i < 3; i++) {
            assertCode(() -> service.changePassword("a", "wrong-password-123", "brand-new-password"),
                    ErrorCode.INVALID_CREDENTIALS);
        }
        assertCode(() -> service.changePassword("a", "old-password-123", "brand-new-password"),
                ErrorCode.LOGIN_RATE_LIMITED);
        when(hasher.matches("old-password-123", "$2a$old")).thenReturn(false);
        assertCode(() -> service.changePassword("b", "old-password-123", "brand-new-password"),
                ErrorCode.INVALID_CREDENTIALS); // b 不受 a 的鎖影響
    }

    @Test
    void password_change_success_resets_the_counter_and_login_counter_is_separate() {
        stubPasswordUser();
        for (int i = 0; i < 2; i++) {
            assertCode(() -> service.changePassword("a", "wrong-password-123", "brand-new-password"),
                    ErrorCode.INVALID_CREDENTIALS);
        }
        service.changePassword("a", "old-password-123", "brand-new-password");
        for (int i = 0; i < 2; i++) {
            assertCode(() -> service.changePassword("a", "wrong-password-123", "brand-new-password"),
                    ErrorCode.INVALID_CREDENTIALS);
        }
        // 登入計數（以 email 為鍵）不受改密碼影響
        assertThat(limiter.tryBegin("a@example.com", "203.0.113.1")).isEmpty();
    }

    @Test
    void update_bumps_session_epoch_only_when_password_is_given() {
        when(store.lockActiveAdminIds()).thenReturn(List.of("a", "b"));
        when(store.lockById("a")).thenReturn(Optional.of(user("a", UserRole.EDITOR, UserStatus.ACTIVE)));
        when(store.findById("a")).thenReturn(Optional.of(user("a", UserRole.EDITOR, UserStatus.ACTIVE)));
        service.update("a", new UpdateUserRequest("renamed", null, null, null), null);
        verify(store).update(eq("a"), any(), any(), any(), any(), eq(false), any());
        service.update("a", new UpdateUserRequest(null, null, null, "brand-new-password"), null);
        verify(store).update(eq("a"), any(), any(), any(), any(), eq(true), any());
    }

    @Test
    void create_writes_one_audit_record_with_actor() {
        service.create(new CreateUserRequest("a@example.com", "A", "EDITOR", "correct-horse-battery"), "actor1");
        ArgumentCaptor<UserAuditRecord> c = ArgumentCaptor.forClass(UserAuditRecord.class);
        verify(audit).insert(c.capture());
        assertThat(c.getValue().action()).isEqualTo(UserAuditAction.USER_CREATED);
        assertThat(c.getValue().actorId()).isEqualTo("actor1");
        assertThat(c.getValue().oldValue()).isNull();
        assertThat(c.getValue().newValue()).isEqualTo("EDITOR");
    }

    @Test
    void update_records_only_real_changes_in_fixed_order() {
        when(store.lockActiveAdminIds()).thenReturn(List.of("a", "b"));
        when(store.lockById("a")).thenReturn(Optional.of(user("a", UserRole.EDITOR, UserStatus.ACTIVE)));
        when(store.findById("a")).thenReturn(Optional.of(user("a", UserRole.ADMIN, UserStatus.DISABLED)));
        service.update("a", new UpdateUserRequest("n", "ADMIN", "DISABLED", "brand-new-password"), null);
        ArgumentCaptor<UserAuditRecord> c = ArgumentCaptor.forClass(UserAuditRecord.class);
        verify(audit, org.mockito.Mockito.times(3)).insert(c.capture());
        assertThat(c.getAllValues()).extracting(UserAuditRecord::action)
                .containsExactly(UserAuditAction.ROLE_CHANGED, UserAuditAction.STATUS_CHANGED, UserAuditAction.PASSWORD_RESET);
        assertThat(c.getAllValues().get(0).oldValue()).isEqualTo("EDITOR");
        assertThat(c.getAllValues().get(1).newValue()).isEqualTo("DISABLED");
        assertThat(c.getAllValues()).allMatch(r -> r.actorId() == null);
    }

    @Test
    void update_without_changes_or_name_only_writes_no_audit() {
        when(store.lockActiveAdminIds()).thenReturn(List.of("a", "b"));
        when(store.lockById("a")).thenReturn(Optional.of(user("a", UserRole.EDITOR, UserStatus.ACTIVE)));
        when(store.findById("a")).thenReturn(Optional.of(user("a", UserRole.EDITOR, UserStatus.ACTIVE)));
        service.update("a", new UpdateUserRequest("renamed", "EDITOR", "ACTIVE", null), "x");
        verify(audit, never()).insert(any());
    }
}
