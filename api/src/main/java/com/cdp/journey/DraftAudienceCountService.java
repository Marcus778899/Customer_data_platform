package com.cdp.journey;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.OptionalLong;

import org.springframework.stereotype.Service;

import com.cdp.audience.AudienceEntries;
import com.cdp.audience.AudienceVersions;
import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.journey.JourneyStore.JourneyRow;

/**
 * 送審前人數。刻意不開交易：人數查詢在自己的唯讀交易裡設逾時，逾時（503）不影響任何送審資料。
 */
@Service
public class DraftAudienceCountService {

    private final JourneyStore journeys;
    private final JourneyReviewStore reviews;
    private final AudienceVersions audiences;
    private final Clock clock;

    private final AudienceEntries entries;

    public DraftAudienceCountService(
            JourneyStore journeys,
            JourneyReviewStore reviews,
            AudienceVersions audiences,
            AudienceEntries entries,
            Clock clock) {
        this.entries = entries;
        this.journeys = journeys;
        this.reviews = reviews;
        this.audiences = audiences;
        this.clock = clock;
    }

    public DraftAudienceCounts counts(String journeyId) {
        JourneyRow row = journeys.find(journeyId).orElseThrow(JourneyDraftService::journeyNotFound);
        if (row.draft() == null) {
            throw new ApiException(ErrorCode.DRAFT_NOT_FOUND, "這個旅程目前沒有草稿。");
        }
        Map<String, Integer> submitted = reviews.findPending(journeyId)
                .map(r -> reviews.audienceVersions(r.reviewId()))
                .orElse(null);
        // PostgreSQL 只存到微秒
        Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
        List<DraftAudienceCounts.Item> items = new ArrayList<>();
        List<?> nodes = row.draft().get("nodes") instanceof List<?> l ? l : List.of();
        for (Object o : nodes) {
            if (!(o instanceof Map<?, ?> node)
                    || !"AudienceSourceNode".equals(node.get("type"))
                    || !(node.get("id") instanceof String nodeId)
                    || !(node.get("config") instanceof Map<?, ?> config)
                    || !(config.get("segment_id") instanceof String segmentId)
                    || segmentId.isBlank()) {
                continue;
            }
            Map<String, Integer> pins = submitted != null ? submitted : audiences.pin(List.of(segmentId));
            OptionalLong count = audiences.count(segmentId, pins, now, journeyId, nodeId);
            String name = count.isPresent() ? audiences.names(List.of(segmentId)).get(segmentId) : null;
            if (name != null) {
                items.add(new DraftAudienceCounts.Item(
                        nodeId, segmentId, name, pins.get(segmentId), count.getAsLong()));
            }
        }
        return new DraftAudienceCounts(items, entries.cancelledHolds(journeyId, row.draft(), submitted), now);
    }
}
