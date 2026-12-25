package com.cdp.common.web;

import java.time.ZoneId;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * cdp.platform.*：平台時區（CDP_TIME_ZONE，預設 Asia/Taipei）。只收 IANA 名稱（不收 +08:00 這類偏移），
 * 不符就啟動失敗。空字串視為未設定（Makefile 會把沒寫在 .env 的變數 export 成空字串）。
 */
@ConfigurationProperties("cdp.platform")
public record PlatformProperties(String timeZone) {

    private static final String DEFAULT_TIME_ZONE = "Asia/Taipei";

    public PlatformProperties {
        if (timeZone == null || timeZone.isBlank()) {
            timeZone = DEFAULT_TIME_ZONE;
        }
        timeZone = timeZone.trim();
        if (!ZoneId.getAvailableZoneIds().contains(timeZone)) {
            throw new IllegalArgumentException(
                    "cdp.platform.time-zone (CDP_TIME_ZONE) 不是有效的 IANA 時區名稱（例：Asia/Taipei）");
        }
    }

    public ZoneId zone() {
        return ZoneId.of(timeZone);
    }
}
