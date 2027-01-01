package com.cdp.suppression;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.audience.AudienceProperties;
import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.field.DataType;
import com.cdp.field.DefinitionStatus;
import com.cdp.field.FieldDefinition;
import com.cdp.field.FieldScope;
import com.cdp.field.FieldStore;
import com.cdp.field.Sensitivity;

import tools.jackson.databind.json.JsonMapper;

class SuppressionRuleServiceTest {

    private static final JsonMapper JSON = new JsonMapper();

    private final SuppressionStore store = mock(SuppressionStore.class);
    private final FieldStore fields = mock(FieldStore.class);
    private final TransactionTemplate tx = mock(TransactionTemplate.class);
    private final SuppressionRuleService service = new SuppressionRuleService(
            store, fields, new AudienceProperties(null, null, null), tx, () -> "ID", Clock.systemUTC());

    SuppressionRuleServiceTest() {
        doAnswer(inv -> ((TransactionCallback<?>) inv.getArgument(0)).doInTransaction(null))
                .when(tx)
                .execute(any());
        when(store.preview(any(), any())).thenReturn(new SuppressionStore.PreviewCounts(0, 0, 0));
    }

    private void field(DataType type) {
        when(fields.findById("F")).thenReturn(Optional.of(new FieldDefinition(
                "F", FieldScope.PROFILE, null, "k", "k", type, Sensitivity.PUBLIC, List.of(), null,
                DefinitionStatus.ACTIVE, false, null, null, null, Instant.EPOCH)));
    }

    private void preview(String values) {
        service.preview(JSON.readTree("{\"field_id\":\"F\",\"values\":" + values + "}"));
    }

    @Test
    void valuesFollowTheFieldType() {
        record Case(DataType type, String values, boolean valid) {}
        for (Case c : List.of(
                new Case(DataType.BOOLEAN, "[\"false\"]", true),
                new Case(DataType.BOOLEAN, "[\"FALSE\"]", false),
                new Case(DataType.BOOLEAN, "null", false),
                new Case(DataType.DATE, "null", true),
                new Case(DataType.DATETIME, "[\"x\"]", false),
                new Case(DataType.STRING, "null", true),
                new Case(DataType.STRING, "[\"a\",\" a\"]", false),
                new Case(DataType.NUMBER, "[\"1\",\"1.0\"]", true),
                new Case(DataType.ARRAY, "null", false))) {
            field(c.type());
            if (c.valid()) {
                preview(c.values());
            } else {
                assertThatThrownBy(() -> preview(c.values())).as(c.toString()).isInstanceOf(ApiException.class);
            }
        }
    }

    @Test
    void canceledStatementBecomes503_otherErrorsPassThrough() {
        field(DataType.STRING);
        when(store.preview(any(), any()))
                .thenThrow(new QueryTimeoutException("x", new SQLException("x", "57014")));
        assertThatThrownBy(() -> preview("null"))
                .isInstanceOfSatisfying(
                        ApiException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.SERVICE_UNAVAILABLE));

        QueryTimeoutException other = new QueryTimeoutException("y", new SQLException("y", "08006"));
        org.mockito.Mockito.reset(store);
        when(store.preview(any(), any())).thenThrow(other);
        assertThatThrownBy(() -> preview("null")).isSameAs(other);
    }
}
