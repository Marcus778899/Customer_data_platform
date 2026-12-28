package com.cdp.journey;

import java.time.Instant;
import java.util.List;

/** journeys.md §1 {@code Review}（表 journey_review）。管理金鑰建立的紀錄 revision、submittedBy、decidedBy 皆為 null。 */
public record JourneyReview(
        String reviewId,
        String journeyId,
        String action,
        ReviewStatus status,
        Integer revision,
        Integer baseVersion,
        String note,
        UserRef submittedBy,
        Instant submittedAt,
        UserRef decidedBy,
        Instant decidedAt,
        String reason,
        Integer version,
        List<TransactionalNode> transactionalNodes) {

    public static final String PUBLISH = "PUBLISH";

    public JourneyReview {
        transactionalNodes = transactionalNodes == null ? List.of() : transactionalNodes;
    }

    /** 沒有交易通知節點的紀錄。 */
    public JourneyReview(
            String reviewId,
            String journeyId,
            String action,
            ReviewStatus status,
            Integer revision,
            Integer baseVersion,
            String note,
            UserRef submittedBy,
            Instant submittedAt,
            UserRef decidedBy,
            Instant decidedAt,
            String reason,
            Integer version) {
        this(reviewId, journeyId, action, status, revision, baseVersion, note, submittedBy, submittedAt, decidedBy,
                decidedAt, reason, version, List.of());
    }

    public JourneyReview withTransactionalNodes(List<TransactionalNode> nodes) {
        return new JourneyReview(reviewId, journeyId, action, status, revision, baseVersion, note, submittedBy,
                submittedAt, decidedBy, decidedAt, reason, version, nodes);
    }

    public ReviewBrief brief() {
        return new ReviewBrief(reviewId, status, submittedBy, submittedAt, decidedBy, decidedAt, reason);
    }
}
