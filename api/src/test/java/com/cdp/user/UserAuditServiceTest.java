package com.cdp.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.query.Page;

class UserAuditServiceTest {

    private final UserAuditStore store = mock(UserAuditStore.class);
    private final UserAuditService service = new UserAuditService(store);

    private static UserAuditEntry entry(int i) {
        return new UserAuditEntry("id" + i, Instant.parse("2026-12-17T00:00:00Z"), UserAuditAction.PASSWORD_RESET,
                null, null, null, null);
    }

    @Test
    void default_limit_and_next_cursor_when_more_rows() {
        List<UserAuditEntry> rows = new ArrayList<>();
        for (int i = 0; i < 21; i++) {
            rows.add(entry(i));
        }
        when(store.list(any(), any(), any(), eq(21))).thenReturn(rows);
        Page<UserAuditEntry> p = service.list(null, null, null, null);
        assertThat(p.items()).hasSize(20);
        assertThat(p.nextCursor()).isNotNull();
    }

    @Test
    void no_cursor_on_last_page() {
        when(store.list(any(), any(), any(), eq(3))).thenReturn(List.of(entry(1)));
        assertThat(service.list("abc", "def", null, 2).nextCursor()).isNull();
    }

    @Test
    void rejects_bad_filters_limit_and_cursor() {
        for (Object[] a : new Object[][] {{"", null, null, null}, {null, "a-b", null, null}, {"a".repeat(65), null, null, null},
                {null, null, null, 0}, {null, null, null, 101}, {null, null, "garbage", null}}) {
            assertThatThrownBy(() -> service.list((String) a[0], (String) a[1], (String) a[2], (Integer) a[3]))
                    .isInstanceOfSatisfying(ApiException.class,
                            e -> assertThat(e.code()).isEqualTo(ErrorCode.VALIDATION_FAILED));
        }
    }
}
