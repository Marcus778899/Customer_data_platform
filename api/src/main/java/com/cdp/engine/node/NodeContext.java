package com.cdp.engine.node;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import com.cdp.engine.model.DeliveryRecord;
import com.cdp.engine.model.TriggerSnapshot;
import com.cdp.engine.model.WakeSignal;

/** 節點輸入，純資料（04 §3）。now 來自注入的 Clock。 */
public record NodeContext(
        String enrollmentId,
        String profileId,
        String nodeId,
        NodeConfig config,
        Map<String, Object> profileFields,
        Map<String, Boolean> segmentMemberships,
        Map<String, Object> behaviorResults,
        List<DeliveryRecord> deliveryHistory,
        TriggerSnapshot trigger,
        Map<String, Object> variables,
        Instant enrolledAt,
        WakeSignal wakeSignal,
        Instant now,
        String journeyId,
        Map<String, Integer> audienceVersions,
        boolean suppressed) {

    public NodeContext {
        audienceVersions = audienceVersions == null ? Map.of() : audienceVersions;
    }

    /** 不需要封鎖判斷的 15 欄建構式。 */
    public NodeContext(
            String enrollmentId,
            String profileId,
            String nodeId,
            NodeConfig config,
            Map<String, Object> profileFields,
            Map<String, Boolean> segmentMemberships,
            Map<String, Object> behaviorResults,
            List<DeliveryRecord> deliveryHistory,
            TriggerSnapshot trigger,
            Map<String, Object> variables,
            Instant enrolledAt,
            WakeSignal wakeSignal,
            Instant now,
            String journeyId,
            Map<String, Integer> audienceVersions) {
        this(
                enrollmentId,
                profileId,
                nodeId,
                config,
                profileFields,
                segmentMemberships,
                behaviorResults,
                deliveryHistory,
                trigger,
                variables,
                enrolledAt,
                wakeSignal,
                now,
                journeyId,
                audienceVersions,
                false);
    }

    /** 沒有固定受眾版本的 14 欄建構式。 */
    public NodeContext(
            String enrollmentId,
            String profileId,
            String nodeId,
            NodeConfig config,
            Map<String, Object> profileFields,
            Map<String, Boolean> segmentMemberships,
            Map<String, Object> behaviorResults,
            List<DeliveryRecord> deliveryHistory,
            TriggerSnapshot trigger,
            Map<String, Object> variables,
            Instant enrolledAt,
            WakeSignal wakeSignal,
            Instant now,
            String journeyId) {
        this(
                enrollmentId,
                profileId,
                nodeId,
                config,
                profileFields,
                segmentMemberships,
                behaviorResults,
                deliveryHistory,
                trigger,
                variables,
                enrolledAt,
                wakeSignal,
                now,
                journeyId,
                Map.of());
    }

    /** 沿用的 13 欄建構式（journeyId 為 null）。 */
    public NodeContext(
            String enrollmentId,
            String profileId,
            String nodeId,
            NodeConfig config,
            Map<String, Object> profileFields,
            Map<String, Boolean> segmentMemberships,
            Map<String, Object> behaviorResults,
            List<DeliveryRecord> deliveryHistory,
            TriggerSnapshot trigger,
            Map<String, Object> variables,
            Instant enrolledAt,
            WakeSignal wakeSignal,
            Instant now) {
        this(
                enrollmentId,
                profileId,
                nodeId,
                config,
                profileFields,
                segmentMemberships,
                behaviorResults,
                deliveryHistory,
                trigger,
                variables,
                enrolledAt,
                wakeSignal,
                now,
                null);
    }
}
