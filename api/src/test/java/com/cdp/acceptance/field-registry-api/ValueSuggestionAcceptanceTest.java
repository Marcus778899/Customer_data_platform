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
        JsonNode f = field(k, "STRING", "PUBLIC");
        for (Object v : Arrays.asList("tainan", "keelung", "tainan", 42, true)) putProfile(obj(k, v));
        assertThat(values(f)).containsExactly("keelung", "tainan");
    }

    @Test
    void internalArray_returnsStringAndNumberElementsAsStrings() throws Exception {
        String k = "tags_" + uniq();
        JsonNode f = field(k, "ARRAY", "INTERNAL");
        putProfile(obj(k, Arrays.asList(5, 2.5, "a", true, null, obj("x", "y"))));
        putProfile(obj(k, List.of("a", 5)));
        assertThat(values(f)).containsExactly("2.5", "5", "a");
    }

    @Test
    void eventProperty_onlyLooksAtItsOwnEvent() throws Exception {
        String mine = "evt_" + uniq();
        String other = "evt_" + uniq();
        createEvent(mine, "事件" + uniq());
        createEvent(other, "事件" + uniq());
        JsonNode f = createField(mine, "channel", "管道", "STRING", "PUBLIC");
        ingest(mine, obj("channel", "web"));
        ingest(mine, obj("channel", "app"));
        ingest(other, obj("channel", "store"));
        assertThat(values(f)).containsExactly("app", "web");
    }

    @Test
    void atMostFiftyValues() throws Exception {
        String k = "many_" + uniq();
        List<String> all = IntStream.range(0, 60).mapToObj(i -> String.format("v%02d", i)).toList();
        JsonNode f = field(k, "STRING", "PUBLIC");
        for (String v : all) putProfile(obj(k, v));
        List<String> got = values(f);
        assertThat(got).hasSize(50).isSorted().doesNotHaveDuplicates().isSubsetOf(all);
    }

    @Test
    void sensitiveFields_neverLeakValues() throws Exception {
        for (String sensitivity : List.of("PII", "RESTRICTED")) {
            for (String type : List.of("STRING", "ARRAY")) {
                String k = "s_" + uniq();
                JsonNode f = field(k, type, sensitivity);
                putProfile(obj(k, "ARRAY".equals(type) ? List.of("secret@example.com") : "secret@example.com"));
                assertThat(values(f)).as("%s %s", sensitivity, type).isEmpty();
            }
        }
    }

    @Test
    void raisingSensitivity_takesEffectImmediately() throws Exception {
        String k = "r_" + uniq();
        // 啟用前就有的資料：先寫入、等自動登記，再由管理員啟用
        putProfile(obj(k, "open"));
        JsonNode f = awaitField(null, k);
        ok(patchField(f, obj("status", "ACTIVE", "display_name", "名" + uniq(), "data_type", "STRING",
                "sensitivity", "PUBLIC")), 200);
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
        JsonNode f = field(off, "STRING", "PUBLIC");
        putProfile(obj(off, "x"));
        ok(patchField(f, obj("status", "DISABLED")), 200);
        assertThat(values(f)).isEmpty();

        String num = "num_" + uniq();
        JsonNode n = field(num, "NUMBER", "PUBLIC");
        putProfile(obj(num, 7));
        assertThat(values(n)).isEmpty();

        assertThat(values(field("en_" + uniq(), "ENUM", "PII"))).containsExactly("GOLD", "SILVER");
    }
}
