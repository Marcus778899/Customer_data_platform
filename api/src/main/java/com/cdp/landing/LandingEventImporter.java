package com.cdp.landing;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.SortedSet;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import com.cdp.common.web.FieldError;
import com.cdp.ingest.EventContext;
import com.cdp.ingest.EventIdentity;
import com.cdp.ingest.EventRequest;
import com.cdp.ingest.EventStore;
import com.cdp.ingest.EventValidator;
import com.cdp.ingest.Identifier;
import com.cdp.ingest.NormalizedEvent;
import com.cdp.ingest.SourceType;
import com.cdp.landing.LandingStore.EventImportRow;

import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 事件列吸收（landing.md §1、§4 #3～#8；設計做法 #6、#7）：檢查 external_key → 推導 event_id → 其餘欄位驗證 →
 * 已有則 DUPLICATE（先驗證、後去重，同 EventIngestionService）→ 認人（0 位等待或放棄、1 位落地、2 位以上 CONFLICT）。落地的 received_at = submitted_at，等客戶期間
 * 不會變成遲到；回填事件落地即標已派發（不建旅程進度、不喚醒）。事件列不建客戶、不新增識別碼。
 */
@Component
public class LandingEventImporter implements EventImportProcessor {

    private static final Logger log = LoggerFactory.getLogger(LandingEventImporter.class);
    static final int MAX_EXTERNAL_KEY = 200;
    static final int MAX_PROPERTIES_BYTES = 32 * 1024;
    private static final String PLACEHOLDER_PROFILE = "pending";
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {};

    private final JsonMapper json;
    private final ProfileUpsertProcessor identifierParser;
    private final ProfileResolver resolver;
    private final EventValidator validator;
    private final EventStore events;
    private final LandingProperties properties;

    public LandingEventImporter(
            JsonMapper json,
            ProfileUpsertProcessor identifierParser,
            ProfileResolver resolver,
            EventValidator validator,
            EventStore events,
            LandingProperties properties) {
        this.json = json;
        this.identifierParser = identifierParser;
        this.resolver = resolver;
        this.validator = validator;
        this.events = events;
        this.properties = properties;
    }

    @Override
    public LandingOutcome process(EventImportRow row, Instant now) {
        String key = row.externalKey();
        if (key == null || key.isBlank() || key.codePointCount(0, key.length()) > MAX_EXTERNAL_KEY) {
            return LandingOutcome.rejected(
                    List.of(new FieldError("external_key", "須為 1 到 " + MAX_EXTERNAL_KEY + " 字且不可全空白")));
        }
        String eventId = EventIdDeriver.derive(row.sourceId(), key);

        List<FieldError> errors = new ArrayList<>();
        List<LandingIdentifier> identifiers = identifierParser.parseIdentifiers(row.identifiers(), errors);
        Map<String, Object> props = parseProperties(row.properties(), errors);
        EventRequest request = request(row, eventId, PLACEHOLDER_PROFILE, identifiers, props);
        for (FieldError e : validator.validate(request, row.submittedAt())) {
            if (!e.field().equals("identity.profile_id")) {
                errors.add(rewrite(e));
            }
        }
        if (!errors.isEmpty()) {
            return LandingOutcome.rejected(errors);
        }
        if (events.exists(eventId)) {
            return LandingOutcome.duplicate(eventId, null);
        }

        SortedSet<String> owners = resolver.owners(identifiers);
        if (owners.size() > 1) {
            return LandingOutcome.conflict();
        }
        if (owners.isEmpty()) {
            if (!now.isBefore(row.submittedAt().plus(properties.profileWait()))) {
                log.warn(
                        "landing_rejected reason=PROFILE_NOT_FOUND source_id={} batch_id={} seq={}",
                        row.sourceId(),
                        row.batchId(),
                        row.seq());
                return LandingOutcome.profileNotFound();
            }
            return LandingOutcome.pending();
        }
        String profileId = owners.first();
        // backfill 由 EventStore 一併標已派發，EventDispatcher 不會取到、也不會喚醒等待中的旅程進度
        NormalizedEvent event =
                new NormalizedEvent(
                        eventId,
                        SourceType.EXTERNAL_SYSTEM,
                        row.sourceId(),
                        row.name(),
                        row.occurredAt(),
                        row.submittedAt(),
                        new EventIdentity(profileId, toIdentifiers(identifiers)),
                        props,
                        new EventContext(null, null, "VERIFIED", null, null, null));
        if (!events.insertIfAbsent(event, row.backfill())) {
            return LandingOutcome.duplicate(eventId, profileId);
        }
        return LandingOutcome.appliedEvent(profileId, eventId);
    }

    private static EventRequest request(
            EventImportRow row,
            String eventId,
            String profileId,
            List<LandingIdentifier> identifiers,
            Map<String, Object> props) {
        return new EventRequest(
                eventId,
                SourceType.EXTERNAL_SYSTEM,
                row.sourceId(),
                row.name(),
                row.occurredAt(),
                new EventIdentity(profileId, toIdentifiers(identifiers)),
                props,
                new EventContext(null, null, "VERIFIED", null, null, null));
    }

    private static List<Identifier> toIdentifiers(List<LandingIdentifier> identifiers) {
        return identifiers.stream().map(i -> new Identifier(i.type().name(), i.value())).toList();
    }

    /** 驗證器的欄位路徑改成契約的路徑（identity.identifiers[i] → identifiers[i]）。 */
    private static FieldError rewrite(FieldError e) {
        String field = e.field();
        if (field.startsWith("identity.identifiers")) {
            field = field.substring("identity.".length());
        }
        return new FieldError(field, e.message());
    }

    private Map<String, Object> parseProperties(String raw, List<FieldError> errors) {
        if (raw == null) {
            return null;
        }
        try {
            JsonNode node = json.readTree(raw);
            if (node.isNull()) {
                return null;
            }
            if (!node.isObject()) {
                errors.add(new FieldError("properties", "須為物件"));
                return null;
            }
            // 量緊湊序列化的大小（同 ProfileWriter），不是 jsonb 轉出、帶空白的文字
            if (json.writeValueAsString(node).getBytes(StandardCharsets.UTF_8).length > MAX_PROPERTIES_BYTES) {
                errors.add(new FieldError("properties", "不可超過 32 KB"));
                return null;
            }
            return json.readValue(raw, MAP);
        } catch (JacksonException e) {
            errors.add(new FieldError("properties", "須為物件"));
            return null;
        }
    }
}
