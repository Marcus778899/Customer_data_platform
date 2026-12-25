package com.cdp.acceptance.fieldregistryapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Arrays;
import java.util.List;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

/** fields.md §2「/values」：ENUM 回允許值；只有 ACTIVE 且 PUBLIC／INTERNAL 的 STRING／ARRAY 取資料；其他一律空。 */
class ValueSuggestionAcceptanceTest extends FieldBase {

    private JsonNode field(String key, String type, String sensitivity) throws Exception {
        return createField(null, key, "名" + uniq(), type, sensitivity);
    }

    @Test
    void publicString_returnsDistinctSortedStringValuesOnly() throws Exception {
        String k = "city_" + uniq();
        for (Object v : Arrays.asList("tainan", "keelung", "tainan", 42, true)) putProfile(obj(k, v));
        assertThat(values(field(k, "STRING", "PUBLIC"))).containsExactly("keelung", "tainan");
    }

    @Test
    void internalArray_returnsStringAndNumberElementsAsStrings() throws Exception {
        String k = "tags_" + uniq();
        putProfile(obj(k, Arrays.asList(5, 2.5, "a", true, null, obj("x", "y"))));
        putProfile(obj(k, List.of("a", 5)));
        assertThat(values(field(k, "ARRAY", "INTERNAL"))).containsExactly("2.5", "5", "a");
    }

    @Test
    void eventProperty_onlyLooksAtItsOwnEvent() throws Exception {
        String mine = "evt_" + uniq();
        String other = "evt_" + uniq();
        createEvent(mine, "事件" + uniq());
        createEvent(other, "事件" + uniq());
        ingest(mine, obj("channel", "web"));
        ingest(mine, obj("channel", "app"));
        ingest(other, obj("channel", "store"));
        JsonNode f = createField(mine, "channel", "管道", "STRING", "PUBLIC");
        assertThat(values(f)).containsExactly("app", "web");
    }

    @Test
    void atMostFiftyValues() throws Exception {
        String k = "many_" + uniq();
        List<String> all = IntStream.range(0, 60).mapToObj(i -> String.format("v%02d", i)).toList();
        for (String v : all) putProfile(obj(k, v));
        List<String> got = values(field(k, "STRING", "PUBLIC"));
        assertThat(got).hasSize(50).isSorted().doesNotHaveDuplicates().isSubsetOf(all);
    }

    @Test
    void sensitiveFields_neverLeakValues() throws Exception {
        for (String sensitivity : List.of("PII", "RESTRICTED")) {
            for (String type : List.of("STRING", "ARRAY")) {
                String k = "s_" + uniq();
                putProfile(obj(k, "ARRAY".equals(type) ? List.of("secret@example.com") : "secret@example.com"));
                JsonNode f = field(k, type, sensitivity);
                assertThat(values(f)).as("%s %s", sensitivity, type).isEmpty();
            }
        }
    }

    @Test
    void raisingSensitivity_takesEffectImmediately() throws Exception {
        String k = "r_" + uniq();
        putProfile(obj(k, "open"));
        JsonNode f = field(k, "STRING", "PUBLIC");
        assertThat(values(f)).containsExactly("open");
        ok(patchField(f, obj("sensitivity", "PII")), 200);
        assertThat(values(f)).isEmpty();
    }

    @Test
    void pendingDisabledAndNonStringTypes_areEmpty_enumReturnsAllowedValues() throws Exception {
        String pending = "pe_" + uniq();
        putProfile(obj(pending, "somebody"));
        assertThat(values(awaitField(null, pending))).isEmpty();

        String off = "off_" + uniq();
        putProfile(obj(off, "x"));
        JsonNode f = field(off, "STRING", "PUBLIC");
        ok(patchField(f, obj("status", "DISABLED")), 200);
        assertThat(values(f)).isEmpty();

        String num = "num_" + uniq();
        putProfile(obj(num, 7));
        assertThat(values(field(num, "NUMBER", "PUBLIC"))).isEmpty();

        assertThat(values(field("en_" + uniq(), "ENUM", "PII"))).containsExactly("GOLD", "SILVER");
    }
}
