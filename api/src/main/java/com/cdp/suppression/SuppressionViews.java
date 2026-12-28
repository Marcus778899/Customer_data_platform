package com.cdp.suppression;

import java.time.Instant;
import java.util.List;

import com.cdp.journey.UserRef;
import com.cdp.profile.IdentifierType;
import com.cdp.profile.IdentifierView;
import com.fasterxml.jackson.annotation.JsonProperty;

/** suppression.md §2～§6 的回應型別（JSON 欄名由全域 SNAKE_CASE 產生）。 */
public final class SuppressionViews {

    private SuppressionViews() {}

    public record Target(String type, String value, boolean masked) {}

    public record Suppression(
            String suppressionId,
            Target target,
            String profileId,
            String profileName,
            IdentifierView profileIdentifier,
            SuppressionSource source,
            String importId,
            String ruleId,
            String sourceName,
            String note,
            SuppressionStatus status,
            UserRef createdBy,
            Instant createdAt,
            UserRef liftedBy,
            Instant liftedAt,
            String liftReason) {}

    public record ProfileSuppression(
            boolean suppressed,
            int activeCount,
            List<Suppression> active,
            List<Suppression> lifted,
            Instant asOf) {}

    public record Detail(Suppression suppression, List<Suppression> samePerson, int activeCount, Instant asOf) {}

    public record SuppressionPage(
            List<Suppression> items, String nextCursor, int suppressedCustomers, int unmatchedIdentifiers) {}

    public record Lifted(int liftedCount) {}

    public record InvalidRow(int row, String message) {}

    public record ImportResult(
            int total,
            int added,
            int duplicated,
            int invalid,
            int matched,
            int unmatched,
            int alreadySuppressed,
            List<InvalidRow> invalidRows) {}

    public record Import(
            String importId,
            IdentifierType type,
            String fileName,
            String note,
            int total,
            int added,
            int duplicated,
            int invalid,
            int activeCount,
            UserRef createdBy,
            Instant createdAt) {}

    /** JSON 欄名是 import（Java 保留字）。 */
    public record Imported(@JsonProperty("import") Import batch, ImportResult result) {}

    public record ImportLifted(int liftedCount, @JsonProperty("import") Import batch) {}

    public record Rule(
            String ruleId,
            String fieldId,
            String key,
            String displayName,
            List<String> values,
            RuleStatus status,
            int activeCount,
            UserRef createdBy,
            Instant createdAt,
            UserRef removedBy,
            Instant removedAt) {}

    public record RuleList(List<Rule> items) {}

    public record RuleLifted(int liftedCount, Rule rule) {}

    public record RulePreview(int matched, int alreadySuppressed, int withValue, Instant asOf) {}
}
