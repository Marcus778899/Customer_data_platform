package com.cdp.field;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Consumer;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class FieldServiceTest {

    private static final JsonMapper JSON = new JsonMapper();
    private static final Instant NOW = Instant.parse("2026-12-25T00:00:00Z");

    private final FieldStore store = mock(FieldStore.class);
    private final TransactionTemplate tx = mock(TransactionTemplate.class);
    private final FieldService service =
            new FieldService(store, () -> "NEWID", Clock.fixed(NOW, ZoneOffset.UTC), tx, JSON);

    FieldServiceTest() {
        doAnswer(inv -> {
                    Consumer<TransactionStatus> action = inv.getArgument(0);
                    action.accept(null);
                    return null;
                })
                .when(tx)
                .executeWithoutResult(any());
    }

    private static FieldDefinition field(
            DefinitionStatus status, DataType type, Sensitivity sensitivity, String displayName) {
        return new FieldDefinition(
                "F1", FieldScope.PROFILE, null, "tier", displayName, type, sensitivity,
                type == DataType.ENUM ? List.of("A") : List.of(), "d", status, true, null, null, null, NOW);
    }

    private void given(FieldDefinition f) {
        when(store.lockById("F1")).thenReturn(Optional.of(f));
        when(store.findById("F1")).thenReturn(Optional.of(f));
    }

    private static JsonNode body(String json) {
        return JSON.readTree(json);
    }

    private static void assertCode(Runnable call, ErrorCode code) {
        assertThatThrownBy(call::run)
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(code));
    }

    private FieldDefinition saved() {
        ArgumentCaptor<FieldDefinition> captor = ArgumentCaptor.forClass(FieldDefinition.class);
        verify(store).update(captor.capture(), eq("U1"));
        return captor.getValue();
    }

    @Test
    void changingTheTypeOfAFieldUsedByAudiences_isRejectedWithTheirNames() {
        given(field(DefinitionStatus.ACTIVE, DataType.STRING, Sensitivity.PUBLIC, "n"));
        when(store.audienceNamesUsingField("F1")).thenReturn(List.of("a1", "a2", "a3", "a4", "a5", "a6"));

        assertThatThrownBy(() -> service.updateField("F1", body("{\"data_type\":\"NUMBER\"}"), "U1"))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.code()).isEqualTo(ErrorCode.FIELD_IN_USE);
                    assertThat(e.getMessage()).contains("a1", "a5").doesNotContain("a6");
                });
        // 型別沒變就可以改其他欄位
        service.updateField("F1", body("{\"data_type\":\"STRING\",\"description\":null}"), "U1");
        assertThat(saved().description()).isNull();
        assertThat(saved().needsReview()).isFalse();
    }

    @Test
    void changingTheTypeOfAFieldPinnedByJourneys_isRejectedWithOneSentence() {
        given(field(DefinitionStatus.ACTIVE, DataType.STRING, Sensitivity.PUBLIC, "n"));
        when(store.journeyPinsUsingField("F1", 5))
                .thenReturn(List.of(
                        new FieldStore.JourneyPin("j1", FieldStore.PinKind.LATEST, "a1", 2),
                        new FieldStore.JourneyPin("j2", FieldStore.PinKind.IN_REVIEW, "a2", 1),
                        new FieldStore.JourneyPin("j3", FieldStore.PinKind.OLD_VERSION, "a3", 3)));
        String journeys = "j1（固定用受眾「a1」第 2 版）、j2（送審中，固定用受眾「a2」第 1 版）、"
                + "j3（舊版本還有客戶在進行，固定用受眾「a3」第 3 版）";

        assertThatThrownBy(() -> service.updateField("F1", body("{\"data_type\":\"NUMBER\"}"), "U1"))
                .hasMessage("旅程正在使用這個欄位，不能改型別：" + journeys);

        when(store.audienceNamesUsingField("F1")).thenReturn(List.of("x", "y"));
        assertThatThrownBy(() -> service.updateField("F1", body("{\"data_type\":\"NUMBER\"}"), "U1"))
                .hasMessage("受眾和旅程正在使用這個欄位，不能改型別。受眾：x、y。旅程：" + journeys);
    }

    @Test
    void changingTheTypeOfAnUnusedField_isSaved() {
        given(field(DefinitionStatus.ACTIVE, DataType.STRING, Sensitivity.PUBLIC, "n"));

        service.updateField("F1", body("{\"data_type\":\"NUMBER\"}"), "U1");

        assertThat(saved().dataType()).isEqualTo(DataType.NUMBER);
    }

    @Test
    void activatingAnUnconfirmedField_needsNameTypeAndSensitivity() {
        given(field(DefinitionStatus.PENDING, DataType.STRING, Sensitivity.PII, null));
        for (String json : List.of(
                "{\"status\":\"ACTIVE\",\"data_type\":\"STRING\",\"sensitivity\":\"PII\"}",
                "{\"status\":\"ACTIVE\",\"display_name\":\"n\",\"sensitivity\":\"PII\"}",
                "{\"status\":\"ACTIVE\",\"display_name\":\"n\",\"data_type\":\"STRING\"}",
                "{\"sensitivity\":\"PUBLIC\"}",
                "{\"status\":\"PENDING\"}",
                "{\"status\":1}",
                "{\"display_name\":\"  \"}",
                "{\"allowed_values\":[1]}",
                "{\"allowed_values\":\"x\"}",
                "[]")) {
            assertCode(() -> service.updateField("F1", body(json), "U1"), ErrorCode.VALIDATION_FAILED);
        }
        service.updateField(
                "F1",
                body("{\"status\":\"ACTIVE\",\"display_name\":\"n\",\"data_type\":\"ENUM\","
                        + "\"sensitivity\":\"PUBLIC\",\"allowed_values\":[\"x\"]}"),
                "U1");
        assertThat(saved().allowedValues()).containsExactly("x");
        assertThat(saved().status()).isEqualTo(DefinitionStatus.ACTIVE);
    }

    @Test
    void enumKeepsItsValues_andLeavingEnumClearsThem() {
        given(field(DefinitionStatus.ACTIVE, DataType.ENUM, Sensitivity.PUBLIC, "n"));
        service.updateField("F1", body("{\"data_type\":\"STRING\"}"), "U1");
        assertThat(saved().allowedValues()).isEmpty();
    }

    @Test
    void duplicateDisplayNameAndKey_mapToTheirCodes() {
        CreateFieldRequest request =
                new CreateFieldRequest("PROFILE", null, "tier", "n", "STRING", "PUBLIC", null, null);
        doThrow(new DuplicateKeyException("violates \"uq_field_definition_display_name\""))
                .when(store).insert(any(FieldDefinition.class), any());
        assertCode(() -> service.createField(request, null), ErrorCode.DISPLAY_NAME_TAKEN);

        doThrow(new DuplicateKeyException("violates \"uq_field_definition_key\""))
                .when(store).insert(any(FieldDefinition.class), any());
        assertCode(() -> service.createField(request, null), ErrorCode.DEFINITION_EXISTS);

        when(store.findByKey(FieldScope.PROFILE, null, "tier"))
                .thenReturn(Optional.of(field(DefinitionStatus.PENDING, DataType.STRING, Sensitivity.PII, null)));
        assertCode(() -> service.createField(request, null), ErrorCode.DEFINITION_EXISTS);
    }

    @Test
    void eventProperty_needsAnExistingEvent() {
        CreateFieldRequest request =
                new CreateFieldRequest("EVENT", "paid", "amount", "n", "NUMBER", "PUBLIC", null, null);
        assertCode(() -> service.createField(request, null), ErrorCode.EVENT_DEFINITION_NOT_FOUND);
    }

    @Test
    void unknownOrMalformedIds_are404() {
        assertCode(() -> service.values("no such"), ErrorCode.FIELD_NOT_FOUND);
        assertCode(() -> service.values("F9"), ErrorCode.FIELD_NOT_FOUND);
        assertCode(() -> service.updateField("F9", body("{}"), null), ErrorCode.FIELD_NOT_FOUND);
        assertCode(() -> service.updateEvent("Bad Name", body("{}"), null), ErrorCode.EVENT_DEFINITION_NOT_FOUND);
        assertCode(() -> service.updateEvent("nope", body("{}"), null), ErrorCode.EVENT_DEFINITION_NOT_FOUND);
    }

    @Test
    void pendingIsForAdminsOnly_andNeverNamedDisabledItemsAreHidden() {
        assertCode(() -> service.fields(null, null, "ACTIVE,PENDING", false), ErrorCode.FORBIDDEN);
        assertCode(() -> service.events("PENDING", false), ErrorCode.FORBIDDEN);
        assertCode(() -> service.fields("NOPE", "Bad Name", "", true), ErrorCode.VALIDATION_FAILED);

        when(store.fields(isNull(), isNull(), eq(Set.of(DefinitionStatus.DISABLED))))
                .thenReturn(List.of(field(DefinitionStatus.DISABLED, DataType.STRING, Sensitivity.PII, null)));
        assertThat(service.fields(null, null, "DISABLED", false)).isEmpty();
        assertThat(service.fields(null, null, "DISABLED", true)).hasSize(1);
        assertThat(service.events(null, false)).isEmpty();
    }

    @Test
    void usageCountsActiveJourneys() {
        when(store.fields(any(), any(), any()))
                .thenReturn(List.of(field(DefinitionStatus.ACTIVE, DataType.STRING, Sensitivity.PUBLIC, "n")));
        when(store.activeJourneys())
                .thenReturn(List.of(new FieldStore.JourneyDoc(
                        Map.of(),
                        List.of(Map.of(
                                "type", "ConditionNode",
                                "config", Map.of("condition", Map.of("field", "tier")))))));

        FieldView view = service.fields(null, null, null, true).get(0);

        assertThat(view.usedByCount()).isEqualTo(new UsedByCount(0, 1));
        assertThat(view.ref()).isEqualTo("tier");
    }

    @Test
    void values_onlyForOpenTextFields_sortedDistinctAndCapped() {
        given(field(DefinitionStatus.ACTIVE, DataType.ARRAY, Sensitivity.INTERNAL, "n"));
        when(store.recentValues(isNull(), eq("tier"), anyInt()))
                .thenReturn(List.of("[5.0,2.5,\"a\",true,null,{},1e999]", "[\"a\",5]", "\"not an array\""));
        assertThat(service.values("F1").items()).containsExactly("2.5", "5", "a");

        given(field(DefinitionStatus.ACTIVE, DataType.STRING, Sensitivity.PII, "n"));
        assertThat(service.values("F1").items()).isEmpty();
        given(field(DefinitionStatus.DISABLED, DataType.STRING, Sensitivity.PUBLIC, "n"));
        assertThat(service.values("F1").items()).isEmpty();
        given(field(DefinitionStatus.PENDING, DataType.ENUM, Sensitivity.PII, null));
        assertThat(service.values("F1").items()).containsExactly("A");
    }

    @Test
    void eventPatch_needsANameToActivate_andReportsCounts() {
        EventDefinition pending = new EventDefinition(
                "paid", null, null, DefinitionStatus.PENDING, false, null, null, null, NOW);
        when(store.lockEvent("paid")).thenReturn(Optional.of(pending));
        when(store.findEvent("paid")).thenReturn(Optional.of(pending));
        assertCode(
                () -> service.updateEvent("paid", body("{\"status\":\"ACTIVE\"}"), null),
                ErrorCode.VALIDATION_FAILED);

        when(store.activePropertyCounts()).thenReturn(Map.of("paid", 2));
        when(store.eventCounts(any(), eq(NOW.minusSeconds(30 * 86400)))).thenReturn(Map.of("paid", 7));
        EventView view = service.updateEvent(
                "paid", body("{\"status\":\"ACTIVE\",\"display_name\":\"n\",\"description\":\"d\"}"), null);
        assertThat(view.propertyCount()).isEqualTo(2);
        assertThat(view.recentCount()).isEqualTo(7);

        doThrow(new DuplicateKeyException("uq_event_definition_display_name"))
                .when(store).update(any(EventDefinition.class), any());
        assertCode(
                () -> service.updateEvent("paid", body("{\"display_name\":\"x\"}"), null),
                ErrorCode.DISPLAY_NAME_TAKEN);
    }

    @Test
    void createEvent_validatesAndRejectsDuplicates() {
        assertCode(
                () -> service.createEvent(new CreateEventRequest("Bad", null, null), null),
                ErrorCode.VALIDATION_FAILED);
        EventDefinition e = new EventDefinition(
                "paid", "n", null, DefinitionStatus.ACTIVE, false, null, null, null, NOW);
        when(store.findEvent(anyString())).thenReturn(Optional.empty(), Optional.of(e));
        assertThat(service.createEvent(new CreateEventRequest("paid", "n", null), null).eventName())
                .isEqualTo("paid");
        assertCode(
                () -> service.createEvent(new CreateEventRequest("paid", "n", null), null),
                ErrorCode.DEFINITION_EXISTS);
    }

    @Test
    void displayNames_areStrippedOfFullWidthSpacesAndTabs_beforeSaving() {
        String padded = "\u3000\t會員等級 \u3000\n";
        given(field(DefinitionStatus.ACTIVE, DataType.STRING, Sensitivity.PUBLIC, "n"));
        service.updateField("F1", body("{\"display_name\":\"\\u3000會員等級\\t\"}"), "U1");
        assertThat(saved().displayName()).isEqualTo("會員等級");

        when(store.findById("NEWID"))
                .thenReturn(Optional.of(field(DefinitionStatus.ACTIVE, DataType.STRING, Sensitivity.PUBLIC, "n")));
        service.createField(
                new CreateFieldRequest("PROFILE", null, "level", padded, "STRING", "PUBLIC", null, null), null);
        ArgumentCaptor<FieldDefinition> created = ArgumentCaptor.forClass(FieldDefinition.class);
        verify(store).insert(created.capture(), any());
        assertThat(created.getValue().displayName()).isEqualTo("會員等級");

        EventDefinition paid = new EventDefinition(
                "paid", "n", null, DefinitionStatus.ACTIVE, false, null, null, null, NOW);
        when(store.findEvent("paid")).thenReturn(Optional.empty(), Optional.of(paid));
        when(store.lockEvent("paid")).thenReturn(Optional.of(paid));
        service.createEvent(new CreateEventRequest("paid", padded, null), null);
        ArgumentCaptor<EventDefinition> inserted = ArgumentCaptor.forClass(EventDefinition.class);
        verify(store).insert(inserted.capture(), any());
        assertThat(inserted.getValue().displayName()).isEqualTo("會員等級");

        service.updateEvent("paid", body("{\"display_name\":\"付款\\u3000\"}"), "U2");
        ArgumentCaptor<EventDefinition> patched = ArgumentCaptor.forClass(EventDefinition.class);
        verify(store).update(patched.capture(), eq("U2"));
        assertThat(patched.getValue().displayName()).isEqualTo("付款");

        // 只有全形空白與 tab = 空字串
        assertCode(
                () -> service.updateField("F1", body("{\"display_name\":\"\\u3000\\t\"}"), "U1"),
                ErrorCode.VALIDATION_FAILED);
    }
}
