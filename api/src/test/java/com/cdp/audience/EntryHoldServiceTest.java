package com.cdp.audience;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

import java.time.Clock;

import org.junit.jupiter.api.Test;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;

import tools.jackson.databind.json.JsonMapper;

/** 只測不必碰資料庫的輸入驗證；放行、略過的行為在驗收測試。 */
class EntryHoldServiceTest {

    private final AudienceWatchStore watches = mock(AudienceWatchStore.class);
    private final EntryHoldService service = new EntryHoldService(watches, Clock.systemUTC());

    private static void assertCode(org.assertj.core.api.ThrowableAssert.ThrowingCallable call, ErrorCode code) {
        assertThatThrownBy(call)
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(code));
    }

    @Test
    void bodyIsValidatedBeforeAnythingIsRead() {
        for (String body : new String[] {
            "{}",
            "{\"waiting_count\":-1}",
            "{\"waiting_count\":1.5}",
            "{\"waiting_count\":\"4\"}",
            "{\"waiting_count\":99999999999999999999}",
            "{\"waiting_count\":4,\"note\":5}",
            "{\"waiting_count\":4,\"note\":\"a\\u0000\"}"
        }) {
            assertCode(() -> service.release("h1", new JsonMapper().readTree(body), null), ErrorCode.VALIDATION_FAILED);
        }
        assertCode(() -> service.skip("h1", null, null), ErrorCode.VALIDATION_FAILED);
        verifyNoInteractions(watches);
    }

    @Test
    void listParametersAreValidated() {
        assertCode(() -> service.list("OPEN,", null, null, null), ErrorCode.VALIDATION_FAILED);
        assertCode(() -> service.list(null, "a\u0000", null, null), ErrorCode.VALIDATION_FAILED);
        assertCode(() -> service.list(null, null, null, 101), ErrorCode.VALIDATION_FAILED);
        assertCode(() -> service.get("a\u0000"), ErrorCode.ENTRY_HOLD_NOT_FOUND);
    }
}
