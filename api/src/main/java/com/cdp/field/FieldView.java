package com.cdp.field;

import java.time.Instant;
import java.util.List;

import com.cdp.journey.UserRef;

/** API 回應的 {@code FieldDefinition}（fields.md §1）。 */
public record FieldView(
        String fieldId,
        FieldScope scope,
        String eventName,
        String key,
        String ref,
        String displayName,
        DataType dataType,
        Sensitivity sensitivity,
        List<String> allowedValues,
        String description,
        DefinitionStatus status,
        boolean needsReview,
        List<String> operators,
        List<String> journeyOperators,
        UsedByCount usedByCount,
        Instant firstSeenAt,
        Instant lastSeenAt,
        UserRef updatedBy,
        Instant updatedAt) {

    static FieldView of(FieldDefinition f, UsedByCount usedBy) {
        return new FieldView(
                f.fieldId(), f.scope(), f.eventName(), f.key(), f.ref(), f.displayName(), f.dataType(),
                f.sensitivity(), f.allowedValues(), f.description(), f.status(), f.needsReview(),
                f.dataType().operators(), f.dataType().journeyOperators(), usedBy, f.firstSeenAt(),
                f.lastSeenAt(), f.updatedBy(), f.updatedAt());
    }
}
