package com.cdp.suppression;

import java.time.Clock;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.cdp.common.IdGenerator;
import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.journey.UserRef;
import com.cdp.profile.IdentifierNormalizer;
import com.cdp.profile.IdentifierType;
import com.cdp.query.Page;
import com.cdp.query.PageCursor;

import tools.jackson.databind.JsonNode;

/** suppression.md §4 上傳名單、§6 整批解除。log 只記批次 ID 與筆數。 */
@Service
public class SuppressionImportService {

    static final int MAX_VALUES = 50_000;
    static final int MAX_INVALID_ROWS = 100;
    /** email 正規化沒有長度上限；超長字串放不進索引，當格式不對。 */
    static final int MAX_EMAIL_LENGTH = 320;

    private static final Logger log = LoggerFactory.getLogger(SuppressionImportService.class);

    private final SuppressionStore store;
    private final IdentifierNormalizer normalizer;
    private final IdGenerator ids;
    private final Clock clock;

    public SuppressionImportService(
            SuppressionStore store, IdentifierNormalizer normalizer, IdGenerator ids, Clock clock) {
        this.store = store;
        this.normalizer = normalizer;
        this.ids = ids;
        this.clock = clock;
    }

    /** 驗證、正規化、去重後的名單。 */
    private record Parsed(
            IdentifierType type,
            int total,
            List<String> values,
            int duplicated,
            int invalid,
            List<SuppressionViews.InvalidRow> invalidRows) {}

    @Transactional(readOnly = true)
    public SuppressionViews.ImportResult preview(JsonNode body) {
        return result(parse(body));
    }

    @Transactional
    public SuppressionViews.Imported create(JsonNode body, String actorId) {
        Parsed parsed = parse(body);
        String fileName = SuppressionInputs.optionalText(body, "file_name");
        String note = SuppressionInputs.optionalText(body, "note");
        if (parsed.values().isEmpty()) {
            throw SuppressionInputs.invalid("values", "沒有任何可用的識別碼");
        }
        // 人數要在寫入前算：already_suppressed 不含這一批
        SuppressionViews.ImportResult result = result(parsed);
        SuppressionViews.Import batch = new SuppressionViews.Import(
                ids.newId(),
                parsed.type(),
                fileName,
                note,
                parsed.total(),
                result.added(),
                result.duplicated(),
                result.invalid(),
                result.added(),
                actorId == null ? null : new UserRef(actorId, null),
                clock.instant().truncatedTo(ChronoUnit.MICROS));
        store.insertImport(batch);
        store.insertImported(
                batch,
                parsed.values().stream().map(v -> new SuppressionStore.ImportRow(ids.newId(), v)).toList());
        log.info("suppression_import import_id={} total={} added={}", batch.importId(), batch.total(), batch.added());
        return new SuppressionViews.Imported(find(batch.importId()), result);
    }

    public Page<SuppressionViews.Import> list(String cursor, Integer limit) {
        int size = SuppressionInputs.limit(limit);
        List<SuppressionViews.Import> rows =
                store.imports(cursor == null ? null : PageCursor.decode(cursor), size + 1);
        String next = null;
        if (rows.size() > size) {
            rows = rows.subList(0, size);
            SuppressionViews.Import last = rows.get(size - 1);
            next = new PageCursor(last.createdAt(), last.importId()).encode();
        }
        return new Page<>(rows, next);
    }

    @Transactional
    public SuppressionViews.ImportLifted lift(String importId, JsonNode body, String actorId) {
        String reason = SuppressionInputs.reason(body);
        find(importId);
        int lifted = store.liftImport(importId, actorId, clock.instant().truncatedTo(ChronoUnit.MICROS), reason);
        if (lifted == 0) {
            throw new ApiException(ErrorCode.SUPPRESSION_LIFTED, "這批名單沒有可解除的封鎖。");
        }
        log.info("suppression_import_lift import_id={} lifted={}", importId, lifted);
        return new SuppressionViews.ImportLifted(lifted, find(importId));
    }

    private SuppressionViews.Import find(String importId) {
        if (!SuppressionInputs.hasNul(importId)) {
            var found = store.findImport(importId);
            if (found.isPresent()) {
                return found.get();
            }
        }
        throw new ApiException(ErrorCode.SUPPRESSION_IMPORT_NOT_FOUND, "找不到這次上傳。");
    }

    private SuppressionViews.ImportResult result(Parsed parsed) {
        int added = parsed.values().size();
        int matched = added == 0 ? 0 : store.countMatched(parsed.type(), parsed.values());
        int already = added == 0 ? 0 : store.countAlreadySuppressed(parsed.type(), parsed.values());
        return new SuppressionViews.ImportResult(
                parsed.total(),
                added,
                parsed.duplicated(),
                parsed.invalid(),
                matched,
                added - matched,
                already,
                parsed.invalidRows());
    }

    private Parsed parse(JsonNode body) {
        SuppressionInputs.requireObject(body);
        JsonNode rawType = body.get("type");
        IdentifierType type = SuppressionInputs.parseEnum(
                IdentifierType.class, rawType != null && rawType.isString() ? rawType.asString() : null, "type");
        JsonNode array = body.get("values");
        if (array == null || !array.isArray() || array.isEmpty() || array.size() > MAX_VALUES) {
            throw SuppressionInputs.invalid("values", "須有 1 到 50000 個");
        }
        List<String> raw = SuppressionInputs.strings(array, "values");
        Set<String> values = new LinkedHashSet<>();
        List<SuppressionViews.InvalidRow> invalidRows = new ArrayList<>();
        int invalid = 0;
        int duplicated = 0;
        for (int i = 0; i < raw.size(); i++) {
            String value = normalizer.normalize(type, raw.get(i)).orElse(null);
            if (value != null && type == IdentifierType.EMAIL && value.length() > MAX_EMAIL_LENGTH) {
                value = null;
            }
            if (value == null) {
                invalid++;
                if (invalidRows.size() < MAX_INVALID_ROWS) {
                    invalidRows.add(new SuppressionViews.InvalidRow(i + 1, "格式不正確"));
                }
            } else if (!values.add(value)) {
                duplicated++;
            }
        }
        return new Parsed(type, raw.size(), List.copyOf(values), duplicated, invalid, invalidRows);
    }
}
