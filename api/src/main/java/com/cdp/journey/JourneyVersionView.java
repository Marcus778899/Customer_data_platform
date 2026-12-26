package com.cdp.journey;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/** journeys.md §1 {@code JourneyVersion}；v0.1.0 建立的版本 {@code layout} 為 null。 */
public record JourneyVersionView(
        String journeyId,
        String name,
        int version,
        String description,
        Map<String, Object> settings,
        String entryNode,
        List<JourneyNodeDefinition> nodes,
        Object layout,
        Instant publishedAt,
        List<AudienceUse> audiences) {

    /** 這個版本固定的受眾版本（journeys.md §4.2）；name 為目前名稱。 */
    public record AudienceUse(String segmentId, String name, int version) {}
}
