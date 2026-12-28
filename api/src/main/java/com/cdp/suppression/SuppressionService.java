package com.cdp.suppression;

import java.time.Clock;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.cdp.common.IdGenerator;
import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.profile.IdentifierNormalizer;
import com.cdp.profile.IdentifierType;
import com.cdp.profile.IdentifierView;
import com.cdp.profile.ProfileReadStore;
import com.cdp.profile.ProfileWriter;
import com.cdp.query.PageCursor;
import com.cdp.query.PiiMasker;

import tools.jackson.databind.JsonNode;

/** suppression.md §1～§3：查詢、標記與解除。角色由 SecurityConfig 把關。 */
@Service
public class SuppressionService {

    static final int MAX_ACTIVE_LISTED = 100;
    static final int MAX_LIFTED_LISTED = 20;

    private final SuppressionStore store;
    private final ProfileReadStore profiles;
    private final IdentifierNormalizer normalizer;
    private final PiiMasker masker;
    private final IdGenerator ids;
    private final Clock clock;

    public SuppressionService(
            SuppressionStore store,
            ProfileReadStore profiles,
            IdentifierNormalizer normalizer,
            PiiMasker masker,
            IdGenerator ids,
            Clock clock) {
        this.store = store;
        this.profiles = profiles;
        this.normalizer = normalizer;
        this.masker = masker;
        this.ids = ids;
        this.clock = clock;
    }

    /** 標記的結果：created = false 代表回的是原來那筆。 */
    public record Marked(SuppressionViews.Suppression suppression, boolean created) {}

    public SuppressionViews.ProfileSuppression ofProfile(String profileId) {
        requireProfile(profileId);
        // 時間取在查詢之前：查詢期間才加的封鎖，解除時一定看得出來
        Instant asOf = now();
        SuppressionStore.Targets person = person(profileId);
        int count = store.countActive(person);
        return new SuppressionViews.ProfileSuppression(
                count > 0,
                count,
                views(store.active(person, MAX_ACTIVE_LISTED)),
                views(store.lifted(person, MAX_LIFTED_LISTED)),
                asOf);
    }

    public SuppressionViews.SuppressionPage list(
            String status,
            String source,
            String matched,
            String importId,
            String ruleId,
            String q,
            String cursor,
            Integer limit) {
        SuppressionStore.Filter filter = new SuppressionStore.Filter(
                status == null
                        ? SuppressionStatus.ACTIVE
                        : SuppressionInputs.parseEnum(SuppressionStatus.class, status, "status"),
                source == null ? null : SuppressionInputs.parseEnum(SuppressionSource.class, source, "source"),
                parseBoolean(matched),
                id(importId, "import_id"),
                id(ruleId, "rule_id"),
                q == null ? null : search(q));
        int size = SuppressionInputs.limit(limit);
        List<SuppressionStore.Row> rows =
                store.list(filter, cursor == null ? null : PageCursor.decode(cursor), size + 1);
        String next = null;
        if (rows.size() > size) {
            rows = rows.subList(0, size);
            SuppressionStore.Row last = rows.get(size - 1);
            next = new PageCursor(last.createdAt(), last.suppressionId()).encode();
        }
        return new SuppressionViews.SuppressionPage(
                views(rows), next, store.countSuppressedCustomers(), store.countUnmatchedIdentifiers());
    }

    public SuppressionViews.Detail get(String suppressionId) {
        SuppressionStore.Row row = find(suppressionId);
        Instant asOf = now();
        SuppressionStore.Targets person = samePerson(row);
        return new SuppressionViews.Detail(
                view(row), views(store.active(person, MAX_ACTIVE_LISTED)), store.countActive(person), asOf);
    }

    @Transactional
    public Marked mark(JsonNode body, String actorId) {
        SuppressionInputs.requireObject(body);
        JsonNode profile = body.get("profile_id");
        if (profile == null || !profile.isString() || SuppressionInputs.hasNul(profile.asString())) {
            throw SuppressionInputs.invalid("profile_id", "必填");
        }
        String note = SuppressionInputs.optionalText(body, "note");
        String profileId = profile.asString();
        requireProfile(profileId);
        boolean created = store.insertManual(ids.newId(), profileId, note, actorId, now());
        Optional<SuppressionStore.Row> row = store.findActiveManual(profileId);
        if (row.isEmpty()) {
            // 撞到的那一筆在讀回之前被解除了：再加一次
            created = store.insertManual(ids.newId(), profileId, note, actorId, now());
            row = store.findActiveManual(profileId);
        }
        return new Marked(view(row.orElseThrow()), created);
    }

    /** 解除以人為單位、一個交易；跟管理員看到的不同就一筆都不動。 */
    @Transactional
    public SuppressionViews.Lifted lift(String suppressionId, JsonNode body, String actorId) {
        String reason = SuppressionInputs.reason(body);
        JsonNode count = body.get("active_count");
        if (count == null || !count.isIntegralNumber() || !count.canConvertToInt()) {
            throw SuppressionInputs.invalid("active_count", "必填，須為整數");
        }
        Instant asOf = asOf(body.get("as_of"));
        SuppressionStore.Row row = find(suppressionId);
        if (row.liftedAt() != null) {
            throw alreadyLifted();
        }
        List<SuppressionStore.Active> active = store.lockActive(samePerson(row));
        List<String> targets = active.stream().map(SuppressionStore.Active::suppressionId).toList();
        // 等鎖的期間被別人解除
        if (!targets.contains(suppressionId)) {
            throw alreadyLifted();
        }
        if (active.size() != count.asInt() || active.stream().anyMatch(a -> a.createdAt().isAfter(asOf))) {
            throw new ApiException(ErrorCode.SUPPRESSION_CHANGED, "封鎖內容已經變動，請重新載入後再解除。");
        }
        return new SuppressionViews.Lifted(store.lift(targets, actorId, now(), reason));
    }

    private static ApiException alreadyLifted() {
        return new ApiException(ErrorCode.SUPPRESSION_LIFTED, "這筆封鎖已經解除。");
    }

    private static Instant asOf(JsonNode node) {
        if (node != null && node.isString()) {
            try {
                return Instant.parse(node.asString());
            } catch (DateTimeParseException e) {
                // 落到下面的錯誤
            }
        }
        throw SuppressionInputs.invalid("as_of", "必填，須為時間");
    }

    private SuppressionStore.Row find(String suppressionId) {
        Optional<SuppressionStore.Row> row =
                SuppressionInputs.hasNul(suppressionId) ? Optional.empty() : store.find(suppressionId);
        return row.orElseThrow(() -> new ApiException(ErrorCode.SUPPRESSION_NOT_FOUND, "找不到這筆封鎖。"));
    }

    private void requireProfile(String profileId) {
        if (!profiles.exists(profileId)) {
            throw new ApiException(ErrorCode.PROFILE_NOT_FOUND, "找不到這位客戶。");
        }
    }

    private static SuppressionStore.Targets person(String profileId) {
        return new SuppressionStore.Targets(List.of(profileId), List.of());
    }

    private static SuppressionStore.Targets samePerson(SuppressionStore.Row row) {
        return row.profileId() != null
                ? person(row.profileId())
                : new SuppressionStore.Targets(
                        List.of(), List.of(new SuppressionStore.TargetKey(row.targetType(), row.targetValue())));
    }

    /** 「用 q 查人」：profiles.md §3 的比對換成候選的客戶與識別碼。 */
    private SuppressionStore.Targets search(String q) {
        if (q.isBlank() || SuppressionInputs.length(q) > SuppressionInputs.MAX_TEXT || SuppressionInputs.hasNul(q)) {
            throw SuppressionInputs.invalid("q", "須為 1 到 200 字");
        }
        String trimmed = q.strip();
        List<String> people = new ArrayList<>();
        List<SuppressionStore.TargetKey> keys = new ArrayList<>();
        String upper = trimmed.toUpperCase(Locale.ROOT);
        if (ProfileWriter.ULID.matcher(upper).matches() && profiles.exists(upper)) {
            people.add(upper);
        }
        for (IdentifierType type : IdentifierType.values()) {
            if (type == IdentifierType.EMAIL && trimmed.indexOf('@') < 0) {
                continue;
            }
            normalizer.normalize(type, trimmed).ifPresent(value -> {
                keys.add(new SuppressionStore.TargetKey(type.name(), value));
                profiles.findByIdentifier(type, value).ifPresent(people::add);
            });
        }
        return new SuppressionStore.Targets(people, keys);
    }

    private static Boolean parseBoolean(String matched) {
        if (matched == null) {
            return null;
        }
        if (!matched.equals("true") && !matched.equals("false")) {
            throw SuppressionInputs.invalid("matched", "須為 true 或 false");
        }
        return Boolean.valueOf(matched);
    }

    private static String id(String value, String field) {
        if (value != null && SuppressionInputs.hasNul(value)) {
            throw SuppressionInputs.invalid(field, "格式不正確");
        }
        return value;
    }

    private List<SuppressionViews.Suppression> views(List<SuppressionStore.Row> rows) {
        return rows.stream().map(this::view).toList();
    }

    private SuppressionViews.Suppression view(SuppressionStore.Row r) {
        SuppressionViews.Target target;
        if (r.targetType().equals("PROFILE")) {
            target = new SuppressionViews.Target(r.targetType(), r.targetValue(), false);
        } else {
            IdentifierView masked = masker.maskIdentifierView(
                    new IdentifierView(IdentifierType.valueOf(r.targetType()), r.targetValue(), false));
            target = new SuppressionViews.Target(r.targetType(), masked.value(), masked.masked());
        }
        IdentifierView identifier = r.identifierType() == null
                ? null
                : masker.maskIdentifierView(new IdentifierView(r.identifierType(), r.identifierValue(), false));
        return new SuppressionViews.Suppression(
                r.suppressionId(),
                target,
                r.profileId(),
                masker.maskName(r.profileName()),
                identifier,
                r.source(),
                r.importId(),
                r.ruleId(),
                r.sourceName(),
                r.note(),
                r.liftedAt() == null ? SuppressionStatus.ACTIVE : SuppressionStatus.LIFTED,
                r.createdBy(),
                r.createdAt(),
                r.liftedBy(),
                r.liftedAt(),
                r.liftReason());
    }

    private Instant now() {
        // PostgreSQL 只存到微秒
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
