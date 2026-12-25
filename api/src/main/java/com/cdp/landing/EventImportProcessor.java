package com.cdp.landing;

import java.time.Instant;

import com.cdp.landing.LandingStore.EventImportRow;

/**
 * 事件列的吸收（landing.md §4 #4～#8）。實作在 landing-event-import；沒有實作的 bean 時 {@link LandingImporter}
 * 不取事件列。回傳 {@link LandingStatus#PENDING} 表示認不到客戶、繼續等（importer 會延後再認，不寫終態）；
 * 丟例外表示非預期錯誤（交易回滾，importer 記一次失敗）。
 */
public interface EventImportProcessor {

    LandingOutcome process(EventImportRow row, Instant now);

    /** 結果是否為「繼續等」。 */
    default boolean isWaiting(LandingOutcome outcome) {
        return outcome.status() == LandingStatus.PENDING;
    }
}
