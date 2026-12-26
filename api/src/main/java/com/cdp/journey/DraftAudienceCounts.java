package com.cdp.journey;

import java.time.Instant;
import java.util.List;

/** journeys.md §4.2「送審前人數」。cancelled_holds（§4.3）由進入觸發的引擎產生，目前沒有暫停，恆為空。 */
public record DraftAudienceCounts(List<Item> items, List<CancelledHold> cancelledHolds, Instant asOf) {

    public record Item(String nodeId, String segmentId, String name, int version, long count) {}

    public record CancelledHold(String nodeId, int waitingCount) {}
}
