package com.cdp.profile;

/** 客戶屬性寫入後的同交易掛勾；由 {@link ProfileWriter#upsert} 呼叫（docs/design/suppression.md 做法 #2）。 */
public interface ProfileAttributeHook {

    /** before、after 是合併前後的 attributes JSON 文字（未遮罩）；屬性沒變就不呼叫。 */
    void afterAttributesChanged(String profileId, String before, String after);
}
