package com.cdp.field;

import java.time.Instant;

import com.cdp.journey.UserRef;

/** API 回應的 {@code EventDefinition}（fields.md §1）。 */
public record EventView(
        String eventName,
        String displayName,
        String description,
        DefinitionStatus status,
        boolean needsReview,
        UsedByCount usedByCount,
        int propertyCount,
        int recentCount,
        Instant firstSeenAt,
        Instant lastSeenAt,
        UserRef updatedBy,
        Instant updatedAt) {

    static EventView of(EventDefinition e, UsedByCount usedBy, int propertyCount, int recentCount) {
        return new EventView(
                e.eventName(), e.displayName(), e.description(), e.status(), e.needsReview(), usedBy,
                propertyCount, recentCount, e.firstSeenAt(), e.lastSeenAt(), e.updatedBy(), e.updatedAt());
    }
}
