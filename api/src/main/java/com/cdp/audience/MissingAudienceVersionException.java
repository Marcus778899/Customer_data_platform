package com.cdp.audience;

/** 旅程沒有固定到某個用到的受眾版本（含間接引用）：不可改用最新版本（journeys.md §4.2、D-056）。 */
public class MissingAudienceVersionException extends RuntimeException {

    public MissingAudienceVersionException(String segmentId) {
        super("no pinned version for audience " + segmentId);
    }
}
