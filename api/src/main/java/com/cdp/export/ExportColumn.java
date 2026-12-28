package com.cdp.export;

/** export.md §2；建立時固定。kind 為 IDENTIFIER 或 ATTRIBUTE，後三欄只有 ATTRIBUTE 有值。 */
public record ExportColumn(
        String kind, String key, String header, String fieldId, String dataType, String sensitivity) {

    static final String IDENTIFIER = "IDENTIFIER";
    static final String ATTRIBUTE = "ATTRIBUTE";
}
