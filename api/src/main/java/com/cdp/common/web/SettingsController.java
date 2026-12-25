package com.cdp.common.web;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** audience.md §2 {@code GET /settings}：只放前端需要的非機密設定。角色（VIEWER 以上）由 SecurityConfig 把關。 */
@RestController
@RequestMapping("/api/v1/settings")
public class SettingsController {

    public record Settings(String timeZone) {}

    private final PlatformProperties platform;

    public SettingsController(PlatformProperties platform) {
        this.platform = platform;
    }

    @GetMapping
    public Settings settings() {
        return new Settings(platform.timeZone());
    }
}
