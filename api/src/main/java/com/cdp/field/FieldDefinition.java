package com.cdp.field;

import java.time.Instant;
import java.util.List;

import com.cdp.journey.UserRef;

/** 字典裡的一個欄位（fields.md §1）。eventName 只有 EVENT 有值，PROFILE 為 null。 */
public record FieldDefinition(
        String fieldId,
        FieldScope scope,
        String eventName,
        String key,
        String displayName,
        DataType dataType,
        Sensitivity sensitivity,
        List<String> allowedValues,
        String description,
        DefinitionStatus status,
        boolean needsReview,
        Instant firstSeenAt,
        Instant lastSeenAt,
        UserRef updatedBy,
        Instant updatedAt) {

    /** 條件裡的寫法（fields.md §1）。 */
    public String ref() {
        return scope == FieldScope.PROFILE ? key : "properties." + key;
    }
}
