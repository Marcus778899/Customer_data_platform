package com.cdp.field;

import java.util.List;

/** POST /api/v1/fields；型別與範圍在 {@link FieldService} 驗證。 */
public record CreateFieldRequest(
        String scope,
        String eventName,
        String key,
        String displayName,
        String dataType,
        String sensitivity,
        List<String> allowedValues,
        String description) {}
