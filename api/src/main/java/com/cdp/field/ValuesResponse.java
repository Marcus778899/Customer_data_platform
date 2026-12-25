package com.cdp.field;

import java.time.Instant;
import java.util.List;

/** fields.md §2 {@code /values}。 */
public record ValuesResponse(List<String> items, Instant asOf) {}
