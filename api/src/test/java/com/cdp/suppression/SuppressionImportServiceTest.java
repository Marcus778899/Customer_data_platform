package com.cdp.suppression;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import java.time.Clock;
import java.util.List;

import org.junit.jupiter.api.Test;

import com.cdp.common.web.ApiException;
import com.cdp.profile.IdentifierNormalizer;
import com.cdp.profile.PhoneProperties;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class SuppressionImportServiceTest {

    private static final JsonMapper JSON = new JsonMapper();

    private final SuppressionStore store = mock(SuppressionStore.class);
    private final SuppressionImportService service = new SuppressionImportService(
            store, new IdentifierNormalizer(new PhoneProperties("886")), () -> "ID", Clock.systemUTC());

    private static JsonNode body(String type, List<String> values) {
        return JSON.valueToTree(java.util.Map.of("type", type, "values", values));
    }

    @Test
    void preview_countsDuplicatesAndBadRowsWithoutWriting() {
        SuppressionViews.ImportResult r = service.preview(
                body("EMAIL", List.of("A@example.com", "a@example.com", "nope", "x".repeat(320) + "@example.com")));

        assertThat(r.total()).isEqualTo(4);
        assertThat(r.added()).isEqualTo(1);
        assertThat(r.duplicated()).isEqualTo(1);
        assertThat(r.invalid()).isEqualTo(2);
        assertThat(r.invalidRows()).extracting(SuppressionViews.InvalidRow::row).containsExactly(3, 4);
        verify(store, never()).insertImport(any());
    }

    @Test
    void rejectsBadShapes() {
        for (String json : List.of(
                "[]",
                "{}",
                "{\"type\":1,\"values\":[\"a\"]}",
                "{\"type\":\"MEMBER_ID\",\"values\":\"a\"}",
                "{\"type\":\"MEMBER_ID\",\"values\":[1]}",
                "{\"type\":\"MEMBER_ID\",\"values\":[]}")) {
            assertThatThrownBy(() -> service.preview(JSON.readTree(json))).isInstanceOf(ApiException.class);
        }
    }

    @Test
    void create_withNothingUsableWritesNothing() {
        assertThatThrownBy(() -> service.create(body("EMAIL", List.of("nope")), null))
                .isInstanceOf(ApiException.class);
        verify(store, never()).insertImport(any());
    }
}
