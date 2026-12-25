package com.cdp.field;

/**
 * 自動登記看到的一個鍵：eventName 為空字串 = 客戶屬性；key 為空字串 = 事件本身（dataType 為 null）。
 */
public record Observation(String eventName, String key, DataType dataType) {}
