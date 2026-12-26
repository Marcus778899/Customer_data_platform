package com.cdp.field;

import java.util.Optional;

import org.springframework.stereotype.Component;

/** 查字典的入口（docs/design/audience.md 介面）：旅程、受眾驗證欄位用。 */
@Component
public class FieldDictionary {

    private final FieldStore store;

    public FieldDictionary(FieldStore store) {
        this.store = store;
    }

    /** 任何狀態；PROFILE 的 eventName 傳 null。 */
    public Optional<FieldDefinition> find(FieldScope scope, String eventName, String key) {
        return store.findByKey(scope, eventName, key);
    }
}
