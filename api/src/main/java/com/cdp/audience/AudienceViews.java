package com.cdp.audience;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import com.cdp.journey.UserRef;
import com.cdp.profile.IdentifierView;

import tools.jackson.databind.JsonNode;

/** audience.md §1、§2 的回應型別。 */
public final class AudienceViews {

    private AudienceViews() {}

    public record Ref(String segmentId, String name) {}

    public record UsedByCount(int audiences, int journeys) {}

    public record UsedBy(List<Ref> audiences, List<JourneyUse> journeys) {}

    /** version 為 null = 草稿；segmentVersion 為 null = 草稿且未送審。 */
    public record JourneyUse(String journeyId, String name, Integer version, Integer segmentVersion) {}

    public record Summary(
            String segmentId,
            String name,
            String description,
            int version,
            UserRef updatedBy,
            Instant updatedAt,
            JsonNode definition,
            UsedByCount usedByCount,
            List<Ref> references) {}

    public record Detail(
            String segmentId,
            String name,
            String description,
            int version,
            UserRef updatedBy,
            Instant updatedAt,
            JsonNode definition,
            UsedByCount usedByCount,
            List<Ref> references,
            UserRef createdBy,
            Instant createdAt,
            UsedBy usedBy) {}

    public record Version(
            String segmentId, String name, int version, JsonNode definition, UserRef createdBy, Instant createdAt) {}

    public record Estimate(long count, long matched, long excluded, long total, Instant asOf) {}

    public record Sample(List<Row> items, List<Column> columns, Instant asOf) {}

    public record Column(String key, String path, String kind, String label, String dataType) {}

    public record Row(
            String profileId, String profileName, IdentifierView profileIdentifier, Map<String, Cell> values) {}

    public record Cell(Object value, boolean masked) {}
}
