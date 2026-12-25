package com.cdp.field;

import java.time.Instant;

import com.cdp.journey.UserRef;

/** 字典裡的一個事件（fields.md §1）。 */
public record EventDefinition(
        String eventName,
        String displayName,
        String description,
        DefinitionStatus status,
        boolean needsReview,
        Instant firstSeenAt,
        Instant lastSeenAt,
        UserRef updatedBy,
        Instant updatedAt) {}
