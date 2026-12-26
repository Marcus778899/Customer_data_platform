package com.cdp.journey;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/** 旅程定義某一版（03 §2；表 journey_definition）。 */
public record JourneyDefinition(
        String journeyId,
        int version,
        String name,
        String description,
        JourneyStatus status,
        Map<String, Object> settings,
        String entryNode,
        List<JourneyNodeDefinition> nodes,
        Instant createdAt,
        Instant publishedAt,
        Map<String, Integer> audienceVersions) {

    public JourneyDefinition {
        audienceVersions = audienceVersions == null ? Map.of() : audienceVersions;
    }

    /** 沒有用到受眾的版本。 */
    public JourneyDefinition(
            String journeyId,
            int version,
            String name,
            String description,
            JourneyStatus status,
            Map<String, Object> settings,
            String entryNode,
            List<JourneyNodeDefinition> nodes,
            Instant createdAt,
            Instant publishedAt) {
        this(journeyId, version, name, description, status, settings, entryNode, nodes, createdAt, publishedAt, Map.of());
    }

    public Optional<JourneyNodeDefinition> node(String nodeId) {
        if (nodes == null || nodeId == null) {
            return Optional.empty();
        }
        return nodes.stream().filter(n -> nodeId.equals(n.id())).findFirst();
    }
}
