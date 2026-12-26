package com.cdp.audience;

import java.time.Instant;

import com.cdp.journey.UserRef;

/** journeys.md §4.3 {@code EntryHold}。 */
public record EntryHold(
        String holdId,
        String journeyId,
        String journeyName,
        String nodeId,
        String nodeName,
        String segmentId,
        String segmentName,
        int segmentVersion,
        EntryHoldStatus status,
        int waitingCount,
        int threshold,
        Instant heldAt,
        Instant updatedAt,
        UserRef resolvedBy,
        Instant resolvedAt,
        String note) {}
