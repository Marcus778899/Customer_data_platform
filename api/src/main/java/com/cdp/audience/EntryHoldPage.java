package com.cdp.audience;

import java.util.List;

/** journeys.md §4.3：{@code Page<EntryHold>} 加上不受篩選影響的 open_count。 */
public record EntryHoldPage(List<EntryHold> items, String nextCursor, long openCount) {}
