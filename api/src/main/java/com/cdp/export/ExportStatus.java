package com.cdp.export;

/** export.md §2。EXPIRED 不存資料庫：READY 且到了 expires_at 就是。 */
public enum ExportStatus {
    PREPARING,
    READY,
    FAILED,
    EXPIRED
}
