package com.cdp.audience;

import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import com.cdp.field.DataType;
import com.cdp.field.DefinitionStatus;
import com.cdp.field.EventDefinition;
import com.cdp.field.FieldDefinition;
import com.cdp.field.FieldScope;
import com.cdp.field.FieldStore;
import com.cdp.field.Sensitivity;

import tools.jackson.databind.json.JsonMapper;

/** 受眾單元測試共用的字典與條件；JSON 以單引號書寫。 */
final class AudienceFixtures {

    static final JsonMapper JSON = new JsonMapper();
    static final Instant NOW = Instant.parse("2026-06-15T17:30:00Z");

    private AudienceFixtures() {}

    static FieldDefinition field(
            String event, String key, DataType type, Sensitivity sensitivity, DefinitionStatus status) {
        return new FieldDefinition(
                "F_" + key, event == null ? FieldScope.PROFILE : FieldScope.EVENT, event, key, "顯示" + key.length(),
                type, sensitivity, type == DataType.ENUM ? List.of("GOLD", "SILVER") : List.of(), null, status,
                false, null, null, null, NOW);
    }

    static void given(FieldStore store, FieldDefinition f) {
        when(store.findByKey(f.scope(), f.eventName(), f.key())).thenReturn(Optional.of(f));
    }

    static void givenField(FieldStore store, String key, DataType type) {
        given(store, field(null, key, type, Sensitivity.PUBLIC, DefinitionStatus.ACTIVE));
    }

    static void givenEvent(FieldStore store, String name, DefinitionStatus status) {
        when(store.findEvent(name))
                .thenReturn(Optional.of(
                        new EventDefinition(name, "事件名", null, status, false, null, null, null, NOW)));
    }

    static String quoted(String json) {
        return json.replace('\'', '"');
    }

    static DefinitionParser.Parsed parse(String json) {
        return DefinitionParser.parse(JSON.readTree(quoted(json)));
    }

    static String definitionJson(String tree, String... exclusions) {
        StringBuilder ex = new StringBuilder();
        for (String id : exclusions) {
            ex.append(ex.isEmpty() ? "" : ",").append("{'type':'segment','segment_id':'").append(id).append("'}");
        }
        return quoted("{'tree':" + tree + ",'exclusions':[" + ex + "]}");
    }

    static Definition definition(String tree, String... exclusions) {
        DefinitionParser.Parsed parsed = parse(definitionJson(tree, exclusions));
        if (parsed.definition() == null) {
            throw new AssertionError(parsed.errors().toString());
        }
        return parsed.definition();
    }

    static String attr(String field, String operator, String value) {
        return "{'type':'attribute','field':'" + field + "','operator':'" + operator + "'"
                + (value == null ? "" : ",'value':" + value) + "}";
    }

    static String segment(String id, boolean member) {
        return "{'type':'segment','segment_id':'" + id + "','is_member':" + member + "}";
    }
}
