package com.cdp.audience;

import java.util.Map;

/** 參數化 SQL（具名參數）。所有欄位名、事件名、條件值都在 params，sql 只含固定片段。 */
public record SqlFragment(String sql, Map<String, Object> params) {}
