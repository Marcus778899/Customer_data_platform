package com.cdp.export;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.Arrays;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class CsvWriterTest {

    @ParameterizedTest
    @ValueSource(strings = {
        "=1+1", "@SUM(A1)", " =1+1", "＝1+1", "＋886", "－5", "＠x", "-", "+1.", "-1e5", "\u3000=1", "\u00A0+a",
        "\u200B@a", "\u2028=1", "\u2029=1", "\u0001=1", "\tabc", "\rabc", "\nabc", " +886912345678"
    })
    void formulaLikeValuesGetAQuote(String value) {
        assertThat(CsvWriter.guard(value)).isEqualTo("'" + value);
    }

    @ParameterizedTest
    @ValueSource(strings = {"+886912345678", "-5", "-12.50", "+1", "a=1", "  abc", "", "   ", "王小明"})
    void plainValuesAreUntouched(String value) {
        assertThat(CsvWriter.guard(value)).isEqualTo(value);
    }

    @Test
    void lineQuotesValuesAndLeavesMissingOnesEmpty() {
        assertThat(CsvWriter.line(Arrays.asList("王\"小\"明, A", null, "", null)))
                .isEqualTo("\"王\"\"小\"\"明, A\",,\"\",\r\n");
    }

    @Test
    void compactOnlyRemovesSpacesOutsideStrings() {
        assertThat(CsvWriter.compact("{\"a b\": [1, 0.10, \"x, y\", \"q\\\" r: s\", \"back\\\\\"], \"c\": null}"))
                .isEqualTo("{\"a b\":[1,0.10,\"x, y\",\"q\\\" r: s\",\"back\\\\\"],\"c\":null}");
    }

    @Test
    void fileNameHasUtf8AndAsciiForms() {
        String header = CsvWriter.contentDisposition("01X", "\u0001a\\/:*?\"<>|中 +%", LocalDate.of(2026, 6, 16));
        assertThat(header)
                .isEqualTo("attachment; filename=\"export-01X.csv\"; filename*=UTF-8''"
                        + "_a_________%E4%B8%AD%20+%25-20260616.csv");
    }
}
