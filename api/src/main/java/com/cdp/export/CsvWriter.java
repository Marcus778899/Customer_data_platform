package com.cdp.export;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.regex.Pattern;

/** export.md §4 的檔案格式：值的寫法、公式防護、檔名。 */
final class CsvWriter {

    static final String BOM = "\uFEFF";

    private static final Pattern NUMBER = Pattern.compile("[+-]?[0-9]+(\\.[0-9]+)?");
    private static final String FORMULA_STARTS = "=+-@＝＋－＠";
    private static final String ATTR_CHARS = "!#$&+-.^_`|~";

    private CsvWriter() {}

    /** 一列（含結尾 CRLF）；null = 沒有值，什麼都不寫。 */
    static String line(List<String> cells) {
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < cells.size(); i++) {
            if (i > 0) {
                out.append(',');
            }
            String cell = cells.get(i);
            if (cell != null) {
                out.append('"').append(guard(cell).replace("\"", "\"\"")).append('"');
            }
        }
        return out.append("\r\n").toString();
    }

    /** 試算表可能當公式的值，最前面加 {@code '}。 */
    static String guard(String value) {
        if (value.isEmpty() || NUMBER.matcher(value).matches()) {
            return value;
        }
        char first = value.charAt(0);
        boolean risky = first == '\t' || first == '\r' || first == '\n';
        int i = 0;
        while (!risky && i < value.length() && invisible(value.codePointAt(i))) {
            i += Character.charCount(value.codePointAt(i));
        }
        risky = risky || (i < value.length() && FORMULA_STARTS.indexOf(value.charAt(i)) >= 0);
        return risky ? "'" + value : value;
    }

    private static boolean invisible(int codePoint) {
        return switch (Character.getType(codePoint)) {
            case Character.CONTROL,
                    Character.FORMAT,
                    Character.SPACE_SEPARATOR,
                    Character.LINE_SEPARATOR,
                    Character.PARAGRAPH_SEPARATOR -> true;
            default -> false;
        };
    }

    /** jsonb 的文字（陣列、物件）拿掉字串以外的空白；不重新解析，數字維持原樣。 */
    static String compact(String jsonb) {
        StringBuilder out = new StringBuilder(jsonb.length());
        boolean inString = false;
        for (int i = 0; i < jsonb.length(); i++) {
            char c = jsonb.charAt(i);
            if (inString) {
                out.append(c);
                if (c == '\\' && i + 1 < jsonb.length()) {
                    out.append(jsonb.charAt(++i));
                } else if (c == '"') {
                    inString = false;
                }
            } else if (c != ' ') {
                out.append(c);
                inString = c == '"';
            }
        }
        return out.toString();
    }

    /** {@code attachment}：UTF-8 的受眾名稱與日期，另給 ASCII 備用檔名。 */
    static String contentDisposition(String exportId, String segmentName, LocalDate snapshotDate) {
        StringBuilder name = new StringBuilder();
        segmentName.codePoints()
                .forEach(c -> name.appendCodePoint(
                        Character.isISOControl(c) || "\\/:*?\"<>|".indexOf(c) >= 0 ? '_' : c));
        name.append('-').append(DateTimeFormatter.BASIC_ISO_DATE.format(snapshotDate)).append(".csv");
        StringBuilder encoded = new StringBuilder();
        for (byte b : name.toString().getBytes(StandardCharsets.UTF_8)) {
            char c = (char) (b & 0xff);
            if (c < 128 && (Character.isLetterOrDigit(c) || ATTR_CHARS.indexOf(c) >= 0)) {
                encoded.append(c);
            } else {
                encoded.append('%').append(String.format("%02X", b & 0xff));
            }
        }
        return "attachment; filename=\"export-" + exportId + ".csv\"; filename*=UTF-8''" + encoded;
    }
}
