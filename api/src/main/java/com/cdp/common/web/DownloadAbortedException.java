package com.cdp.common.web;

/**
 * 檔案已經開始送出後出錯：往外丟讓容器中斷連線。不帶 cause，容器印出的堆疊不會帶資料庫訊息裡的值。
 */
public class DownloadAbortedException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    public DownloadAbortedException(String exportId, String reason) {
        super("export download aborted export_id=" + exportId + " reason=" + reason);
    }
}
