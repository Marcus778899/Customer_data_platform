package com.cdp.common;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ApiExceptionHandler;
import com.cdp.common.web.ErrorCode;
import com.cdp.common.web.FieldError;

/** errors 只出現在 400 與 409 AUDIENCE_CYCLE（audience.md §6）。 */
class ApiExceptionHandlerErrorsTest {

    private final ApiExceptionHandler handler = new ApiExceptionHandler();
    private final List<FieldError> errors = List.of(new FieldError("definition.tree.segment_id", "訊息"));

    private Object errorsOf(ErrorCode code) {
        return handler.handleApi(new ApiException(code, "detail", errors)).getBody().get("errors");
    }

    @Test
    void audienceCycleCarriesErrors() {
        assertThat(errorsOf(ErrorCode.AUDIENCE_CYCLE)).isEqualTo(errors);
        assertThat(errorsOf(ErrorCode.VALIDATION_FAILED)).isEqualTo(errors);
    }

    @Test
    void otherClientErrorsDoNot() {
        assertThat(errorsOf(ErrorCode.AUDIENCE_CONFLICT)).isNull();
        assertThat(errorsOf(ErrorCode.AUDIENCE_NOT_FOUND)).isNull();
    }
}
