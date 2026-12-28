package com.cdp.export;

import java.time.Instant;
import java.util.List;

import com.cdp.journey.UserRef;
import com.cdp.profile.IdentifierType;

/** export.md §2 的回應型別。 */
public final class ExportViews {

    private ExportViews() {}

    public record IdentifierCount(IdentifierType type, int people, int multiple) {}

    public record Counts(
            int members,
            int suppressed,
            int noIdentifier,
            int exported,
            int consentUnknown,
            List<IdentifierCount> identifiers) {}

    /** readers：出件區（export-outbound-api）之前一律是空的。 */
    public record Export(
            String exportId,
            String segmentId,
            String segmentName,
            int segmentVersion,
            ExportStatus status,
            ExportFailure failure,
            List<ExportColumn> columns,
            Counts counts,
            UserRef createdBy,
            Instant createdAt,
            Instant snapshotAt,
            Instant csvExpiresAt,
            Instant expiresAt,
            boolean csvAvailable,
            List<Object> readers,
            Instant purgedAt) {}

    public record Detail(Export export, Integer suppressedSince) {}

    public record Preview(int segmentVersion, Counts counts, Instant asOf) {}

    public record Event(String eventId, Instant at, UserRef actor, String action, String reader) {}
}
