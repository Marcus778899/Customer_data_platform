package com.cdp.field;

import java.util.List;

/** fields.md §2 列表：{@code { "items": [...] }}。 */
public record ListResponse<T>(List<T> items) {}
