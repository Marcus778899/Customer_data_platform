package com.cdp.field;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.common.IdGenerator;
import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.common.web.FieldError;

import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** fields.md §2、§4：欄位與事件的查詢、新增、修改與值建議。角色由 SecurityConfig 把關，這裡只管 PENDING 的可見性。 */
@Service
public class FieldService {

    static final int VALUE_SAMPLE = 1000;
    static final int MAX_VALUES = 50;
    private static final int MAX_LISTED_IN_USE = 5;
    private static final int MAX_DISPLAY_NAME = 50;
    private static final int MAX_DESCRIPTION = 200;
    private static final int MAX_ALLOWED = 100;
    private static final int MAX_VALUE_LENGTH = 200;
    private static final Pattern NAME = Pattern.compile("[a-z][a-z0-9_]*");
    private static final Pattern ID = Pattern.compile("[0-9A-Za-z]{1,64}");
    private static final Duration RECENT = Duration.ofDays(30);

    private final FieldStore store;
    private final IdGenerator ids;
    private final Clock clock;
    private final TransactionTemplate tx;
    private final JsonMapper json;

    public FieldService(FieldStore store, IdGenerator ids, Clock clock, TransactionTemplate tx, JsonMapper json) {
        this.store = store;
        this.ids = ids;
        this.clock = clock;
        this.tx = tx;
        this.json = json;
    }

    // ---------- 查詢 ----------

    public List<FieldView> fields(String scope, String eventName, String status, boolean admin) {
        List<FieldError> errors = new ArrayList<>();
        FieldScope parsedScope = scope == null ? null : parseEnum(FieldScope.class, scope, "scope", errors);
        if (eventName != null && !validName(eventName)) {
            errors.add(new FieldError("event_name", "格式不正確"));
        }
        Set<DefinitionStatus> statuses = parseStatuses(status, errors);
        failIfAny(errors);
        requireAdminForPending(statuses, admin);

        Map<JourneyReferences.Ref, Integer> usage = journeyUsage();
        Map<String, List<String>> audiences = store.audienceNamesByField();
        return store.fields(parsedScope, eventName, statuses).stream()
                .filter(f -> admin || f.status() != DefinitionStatus.DISABLED || f.displayName() != null)
                .map(f -> view(f, usage, audiences))
                .toList();
    }

    public List<EventView> events(String status, boolean admin) {
        List<FieldError> errors = new ArrayList<>();
        Set<DefinitionStatus> statuses = parseStatuses(status, errors);
        failIfAny(errors);
        requireAdminForPending(statuses, admin);

        List<EventDefinition> events = store.events(statuses).stream()
                .filter(e -> admin || e.status() != DefinitionStatus.DISABLED || e.displayName() != null)
                .toList();
        if (events.isEmpty()) {
            return List.of();
        }
        return views(events);
    }

    public ValuesResponse values(String fieldId) {
        FieldDefinition f = findField(fieldId);
        Instant now = now();
        if (f.dataType() == DataType.ENUM) {
            return new ValuesResponse(f.allowedValues(), now);
        }
        boolean open = f.status() == DefinitionStatus.ACTIVE
                && (f.sensitivity() == Sensitivity.PUBLIC || f.sensitivity() == Sensitivity.INTERNAL)
                && (f.dataType() == DataType.STRING || f.dataType() == DataType.ARRAY);
        if (!open) {
            return new ValuesResponse(List.of(), now);
        }
        TreeSet<String> distinct = new TreeSet<>();
        for (String raw : store.recentValues(f.eventName(), f.key(), VALUE_SAMPLE)) {
            // 浮點數用 BigDecimal 讀：jsonb 可存超出 double 的數字，也避免精度失真
            collect(f.dataType(), json.reader().with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).readTree(raw),
                    distinct);
        }
        return new ValuesResponse(distinct.stream().limit(MAX_VALUES).toList(), now);
    }

    /** STRING 只取字串值；ARRAY 取字串與 number 元素（number 寫成數字字串）。超過 200 字的不能當條件值，略過。 */
    private static void collect(DataType type, JsonNode value, Set<String> out) {
        if (type == DataType.STRING) {
            if (value.isString()) {
                addValue(value.asString(), out);
            }
        } else if (value.isArray()) {
            for (JsonNode element : value) {
                if (element.isString()) {
                    addValue(element.asString(), out);
                } else if (element.isNumber()) {
                    BigDecimal n = element.decimalValue().stripTrailingZeros();
                    // 指數過大的數字展開後會是超長字串
                    if (Math.abs(n.scale()) <= MAX_VALUE_LENGTH) {
                        addValue(n.toPlainString(), out);
                    }
                }
            }
        }
    }

    private static void addValue(String value, Set<String> out) {
        if (!value.isEmpty() && value.length() <= MAX_VALUE_LENGTH) {
            out.add(value);
        }
    }

    // ---------- 欄位寫入 ----------

    public FieldView createField(CreateFieldRequest req, String actorId) {
        List<FieldError> errors = new ArrayList<>();
        FieldScope scope = parseEnum(FieldScope.class, req.scope(), "scope", errors);
        if (scope == FieldScope.EVENT && !validName(req.eventName())) {
            errors.add(new FieldError("event_name", "必填，且須符合 ^[a-z][a-z0-9_]*$、不超過 100 字"));
        }
        if (scope == FieldScope.PROFILE && req.eventName() != null) {
            errors.add(new FieldError("event_name", "客戶屬性不可帶 event_name"));
        }
        if (!validName(req.key())) {
            errors.add(new FieldError("key", "必填，且須符合 ^[a-z][a-z0-9_]*$、不超過 100 字"));
        }
        String displayName = strip(req.displayName());
        checkDisplayName(displayName, true, errors);
        DataType type = parseEnum(DataType.class, req.dataType(), "data_type", errors);
        Sensitivity sensitivity = parseEnum(Sensitivity.class, req.sensitivity(), "sensitivity", errors);
        checkDescription(req.description(), errors);
        List<String> allowed = req.allowedValues() == null ? List.of() : req.allowedValues();
        if (type != null) {
            checkAllowedValues(type, allowed, errors);
        }
        failIfAny(errors);

        if (scope == FieldScope.EVENT && store.findEvent(req.eventName()).isEmpty()) {
            throw eventNotFound();
        }
        if (store.findByKey(scope, req.eventName(), req.key()).isPresent()) {
            throw exists();
        }
        Instant now = now();
        FieldDefinition field = new FieldDefinition(
                ids.newId(), scope, req.eventName(), req.key(), displayName, type, sensitivity,
                List.copyOf(allowed), req.description(), DefinitionStatus.ACTIVE, false, null, null, null, now);
        try {
            tx.executeWithoutResult(status -> {
                store.insert(field, now);
                store.update(field, actorId);
            });
        } catch (DuplicateKeyException e) {
            throw duplicate(e);
        }
        return view(findField(field.fieldId()));
    }

    public FieldView updateField(String fieldId, JsonNode body, String actorId) {
        requireObject(body);
        requireId(fieldId);
        try {
            tx.executeWithoutResult(status -> patchField(fieldId, body, actorId));
        } catch (DuplicateKeyException e) {
            throw duplicate(e);
        }
        return view(findField(fieldId));
    }

    private void patchField(String fieldId, JsonNode body, String actorId) {
        FieldDefinition current = store.lockById(fieldId).orElseThrow(FieldService::fieldNotFound);
        List<FieldError> errors = new ArrayList<>();
        DefinitionStatus requested = patchStatus(body, errors);
        String displayName = strip(patchText(body, "display_name", errors));
        if (displayName != null) {
            checkDisplayName(displayName, true, errors);
        }
        String rawType = patchText(body, "data_type", errors);
        DataType type = rawType == null ? null : parseEnum(DataType.class, rawType, "data_type", errors);
        String rawSensitivity = patchText(body, "sensitivity", errors);
        Sensitivity sensitivity = rawSensitivity == null
                ? null
                : parseEnum(Sensitivity.class, rawSensitivity, "sensitivity", errors);
        String description = current.description();
        if (body.has("description")) {
            description = patchText(body, "description", errors);
            checkDescription(description, errors);
        }
        List<String> allowed = patchStrings(body, "allowed_values", errors);
        failIfAny(errors);

        DefinitionStatus newStatus = requested != null ? requested : current.status();
        String newName = displayName != null ? displayName : current.displayName();
        if (newStatus == DefinitionStatus.ACTIVE && current.status() != DefinitionStatus.ACTIVE) {
            if (newName == null) {
                errors.add(new FieldError("display_name", "啟用時必填"));
            }
            // 從沒確認過的欄位：型別與敏感等級要管理員明寫，不沿用推測值
            if (current.status() == DefinitionStatus.PENDING || current.displayName() == null) {
                if (type == null) {
                    errors.add(new FieldError("data_type", "啟用時必填"));
                }
                if (sensitivity == null) {
                    errors.add(new FieldError("sensitivity", "啟用時必填"));
                }
            }
        }
        if (newStatus == DefinitionStatus.PENDING && sensitivity != null && sensitivity != Sensitivity.PII) {
            errors.add(new FieldError("sensitivity", "待確認的欄位一律為 PII"));
        }
        DataType newType = type != null ? type : current.dataType();
        List<String> newAllowed = List.of();
        if (newType == DataType.ENUM) {
            newAllowed = allowed != null
                    ? allowed
                    : current.dataType() == DataType.ENUM ? current.allowedValues() : List.of();
            checkAllowedValues(newType, newAllowed, errors);
        } else if (allowed != null) {
            checkAllowedValues(newType, allowed, errors);
        }
        failIfAny(errors);

        if (newType != current.dataType()) {
            requireTypeChangeable(fieldId);
        }
        store.update(
                new FieldDefinition(
                        current.fieldId(), current.scope(), current.eventName(), current.key(), newName, newType,
                        sensitivity != null ? sensitivity : current.sensitivity(), newAllowed, description,
                        newStatus, false, current.firstSeenAt(), current.lastSeenAt(), current.updatedBy(), now()),
                actorId);
    }

    /** fields.md §4：是退訂欄位、受眾最新版本或旅程固定的受眾版本還在用時不可改型別。 */
    private void requireTypeChangeable(String fieldId) {
        // 退訂欄位只回這一句，不列受眾與旅程
        if (store.hasActiveOptOutRule(fieldId)) {
            throw new ApiException(ErrorCode.FIELD_IN_USE, "這個欄位是退訂欄位，不能改型別；請先移除退訂欄位的指定。");
        }
        store.lockAudienceWrites();
        List<String> audiences = store.audienceNamesUsingField(fieldId).stream()
                .limit(MAX_LISTED_IN_USE)
                .toList();
        List<String> journeys = store.journeyPinsUsingField(fieldId, MAX_LISTED_IN_USE).stream()
                .map(FieldService::describe)
                .toList();
        if (audiences.isEmpty() && journeys.isEmpty()) {
            return;
        }
        String audienceList = String.join("、", audiences);
        String journeyList = String.join("、", journeys);
        String message;
        if (journeys.isEmpty()) {
            message = "受眾正在使用這個欄位，不能改型別：" + audienceList;
        } else if (audiences.isEmpty()) {
            message = "旅程正在使用這個欄位，不能改型別：" + journeyList;
        } else {
            message = "受眾和旅程正在使用這個欄位，不能改型別。受眾：" + audienceList + "。旅程：" + journeyList;
        }
        throw new ApiException(ErrorCode.FIELD_IN_USE, message);
    }

    private static String describe(FieldStore.JourneyPin pin) {
        String prefix = switch (pin.kind()) {
            case LATEST -> "";
            case IN_REVIEW -> "送審中，";
            case OLD_VERSION -> "舊版本還有客戶在進行，";
        };
        return pin.journeyName() + "（" + prefix + "固定用受眾「" + pin.audienceName() + "」第 " + pin.version() + " 版）";
    }

    // ---------- 事件寫入 ----------

    public EventView createEvent(CreateEventRequest req, String actorId) {
        List<FieldError> errors = new ArrayList<>();
        if (!validName(req.eventName())) {
            errors.add(new FieldError("event_name", "必填，且須符合 ^[a-z][a-z0-9_]*$、不超過 100 字"));
        }
        String displayName = strip(req.displayName());
        checkDisplayName(displayName, true, errors);
        checkDescription(req.description(), errors);
        failIfAny(errors);
        if (store.findEvent(req.eventName()).isPresent()) {
            throw exists();
        }
        Instant now = now();
        EventDefinition event = new EventDefinition(
                req.eventName(), displayName, req.description(), DefinitionStatus.ACTIVE, false, null, null,
                null, now);
        try {
            tx.executeWithoutResult(status -> {
                store.insert(event, now);
                store.update(event, actorId);
            });
        } catch (DuplicateKeyException e) {
            throw duplicate(e);
        }
        return views(List.of(findEvent(req.eventName()))).get(0);
    }

    public EventView updateEvent(String eventName, JsonNode body, String actorId) {
        requireObject(body);
        if (!validName(eventName)) {
            throw eventNotFound();
        }
        try {
            tx.executeWithoutResult(status -> patchEvent(eventName, body, actorId));
        } catch (DuplicateKeyException e) {
            throw duplicate(e);
        }
        return views(List.of(findEvent(eventName))).get(0);
    }

    private void patchEvent(String eventName, JsonNode body, String actorId) {
        EventDefinition current = store.lockEvent(eventName).orElseThrow(FieldService::eventNotFound);
        List<FieldError> errors = new ArrayList<>();
        DefinitionStatus requested = patchStatus(body, errors);
        String displayName = strip(patchText(body, "display_name", errors));
        if (displayName != null) {
            checkDisplayName(displayName, true, errors);
        }
        String description = current.description();
        if (body.has("description")) {
            description = patchText(body, "description", errors);
            checkDescription(description, errors);
        }
        DefinitionStatus newStatus = requested != null ? requested : current.status();
        String newName = displayName != null ? displayName : current.displayName();
        if (newStatus == DefinitionStatus.ACTIVE && newName == null) {
            errors.add(new FieldError("display_name", "啟用時必填"));
        }
        failIfAny(errors);
        store.update(
                new EventDefinition(
                        eventName, newName, description, newStatus, false, current.firstSeenAt(),
                        current.lastSeenAt(), current.updatedBy(), now()),
                actorId);
    }

    // ---------- 共用 ----------

    private FieldDefinition findField(String fieldId) {
        requireId(fieldId);
        return store.findById(fieldId).orElseThrow(FieldService::fieldNotFound);
    }

    private EventDefinition findEvent(String eventName) {
        return store.findEvent(eventName).orElseThrow(FieldService::eventNotFound);
    }

    private FieldView view(FieldDefinition f) {
        return view(f, journeyUsage(), store.audienceNamesByField());
    }

    private FieldView view(
            FieldDefinition f, Map<JourneyReferences.Ref, Integer> usage, Map<String, List<String>> audiences) {
        String event = f.eventName() == null ? "" : f.eventName();
        return FieldView.of(f, new UsedByCount(
                audiences.getOrDefault(f.fieldId(), List.of()).size(),
                usage.getOrDefault(new JourneyReferences.Ref(event, f.key()), 0)));
    }

    private List<EventView> views(List<EventDefinition> events) {
        Map<JourneyReferences.Ref, Integer> usage = journeyUsage();
        Map<String, Integer> properties = store.activePropertyCounts();
        Map<String, Integer> recent = store.eventCounts(
                events.stream().map(EventDefinition::eventName).toList(), now().minus(RECENT));
        Map<String, List<String>> audiences = store.audienceNamesByEvent();
        return events.stream()
                .map(e -> EventView.of(
                        e,
                        new UsedByCount(
                                audiences.getOrDefault(e.eventName(), List.of()).size(),
                                usage.getOrDefault(new JourneyReferences.Ref(e.eventName(), ""), 0)),
                        properties.getOrDefault(e.eventName(), 0),
                        recent.getOrDefault(e.eventName(), 0)))
                .toList();
    }

    /** 每個事件／屬性被幾個 ACTIVE 旅程（最新版本）引用。 */
    private Map<JourneyReferences.Ref, Integer> journeyUsage() {
        Map<JourneyReferences.Ref, Integer> out = new HashMap<>();
        for (FieldStore.JourneyDoc doc : store.activeJourneys()) {
            for (JourneyReferences.Ref ref : JourneyReferences.of(doc.settings(), doc.nodes())) {
                out.merge(ref, 1, Integer::sum);
            }
        }
        return out;
    }

    private Instant now() {
        // PostgreSQL 只存到微秒
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }

    private static Set<DefinitionStatus> parseStatuses(String raw, List<FieldError> errors) {
        if (raw == null) {
            return EnumSet.of(DefinitionStatus.ACTIVE);
        }
        Set<DefinitionStatus> out = EnumSet.noneOf(DefinitionStatus.class);
        for (String part : raw.split(",", -1)) {
            DefinitionStatus s = parseEnum(DefinitionStatus.class, part, "status", errors);
            if (s != null) {
                out.add(s);
            }
        }
        return out;
    }

    private static void requireAdminForPending(Set<DefinitionStatus> statuses, boolean admin) {
        if (!admin && statuses.contains(DefinitionStatus.PENDING)) {
            throw new ApiException(ErrorCode.FORBIDDEN, "只有管理員能查看待確認的項目");
        }
    }

    private static <E extends Enum<E>> E parseEnum(
            Class<E> type, String value, String field, List<FieldError> errors) {
        if (value != null) {
            try {
                return Enum.valueOf(type, value);
            } catch (IllegalArgumentException e) {
                // 落到下面的錯誤
            }
        }
        errors.add(new FieldError(field, "必填，且須為 " + List.of(type.getEnumConstants())));
        return null;
    }

    private static DefinitionStatus patchStatus(JsonNode body, List<FieldError> errors) {
        String raw = patchText(body, "status", errors);
        if (raw == null) {
            return null;
        }
        if (!raw.equals("ACTIVE") && !raw.equals("DISABLED")) {
            errors.add(new FieldError("status", "須為 ACTIVE 或 DISABLED"));
            return null;
        }
        return DefinitionStatus.valueOf(raw);
    }

    private static String patchText(JsonNode body, String name, List<FieldError> errors) {
        JsonNode v = body.get(name);
        if (v == null || v.isNull()) {
            return null;
        }
        if (!v.isString()) {
            errors.add(new FieldError(name, "須為字串"));
            return null;
        }
        return v.asString();
    }

    private static List<String> patchStrings(JsonNode body, String name, List<FieldError> errors) {
        JsonNode v = body.get(name);
        if (v == null || v.isNull()) {
            return null;
        }
        List<String> out = new ArrayList<>();
        if (v.isArray()) {
            for (JsonNode element : v) {
                out.add(element.isString() ? element.asString() : null);
            }
        }
        if (!v.isArray() || out.contains(null)) {
            errors.add(new FieldError(name, "須為字串陣列"));
            return null;
        }
        return out;
    }

    /** 顯示名稱去前後空白後存檔與比較（含全形空白、tab、換行）；DB 的 btrim 只去半形空格。 */
    private static String strip(String s) {
        return s == null ? null : s.strip();
    }

    private static void checkDisplayName(String name, boolean required, List<FieldError> errors) {
        if (name == null) {
            if (required) {
                errors.add(new FieldError("display_name", "必填"));
            }
            return;
        }
        if (name.isBlank() || length(name) > MAX_DISPLAY_NAME || hasNul(name)) {
            errors.add(new FieldError("display_name", "須為 1–50 字"));
        }
    }

    private static void checkDescription(String description, List<FieldError> errors) {
        if (description != null && (length(description) > MAX_DESCRIPTION || hasNul(description))) {
            errors.add(new FieldError("description", "不可超過 200 字"));
        }
    }

    private static void checkAllowedValues(DataType type, List<String> values, List<FieldError> errors) {
        if (type != DataType.ENUM) {
            if (!values.isEmpty()) {
                errors.add(new FieldError("allowed_values", "只有 ENUM 可以設定"));
            }
            return;
        }
        boolean valid = !values.isEmpty()
                && values.size() <= MAX_ALLOWED
                && values.stream().allMatch(
                        v -> v != null && !v.isEmpty() && length(v) <= MAX_VALUE_LENGTH && !hasNul(v))
                && new HashSet<>(values).size() == values.size();
        if (!valid) {
            errors.add(new FieldError("allowed_values", "ENUM 須有 1–100 個不重複的值，各 1–200 字"));
        }
    }

    private static int length(String s) {
        return s.codePointCount(0, s.length());
    }

    private static boolean hasNul(String s) {
        return s.indexOf((char) 0) >= 0;
    }

    private static boolean validName(String name) {
        return name != null && name.length() <= FieldObserver.MAX_NAME && NAME.matcher(name).matches();
    }

    private static void requireObject(JsonNode body) {
        if (body == null || !body.isObject()) {
            throw new ApiException(
                    ErrorCode.VALIDATION_FAILED, "請求內容有誤", List.of(new FieldError("body", "須為 JSON 物件")));
        }
    }

    private static void requireId(String fieldId) {
        if (!ID.matcher(fieldId).matches()) {
            throw fieldNotFound();
        }
    }

    private static void failIfAny(List<FieldError> errors) {
        if (!errors.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "請求內容有誤", errors);
        }
    }

    private static ApiException duplicate(DuplicateKeyException e) {
        String message = e.getMostSpecificCause().getMessage();
        if (message != null && message.contains("_display_name")) {
            return new ApiException(ErrorCode.DISPLAY_NAME_TAKEN, "這個顯示名稱已被使用。");
        }
        return exists();
    }

    private static ApiException exists() {
        return new ApiException(ErrorCode.DEFINITION_EXISTS, "字典裡已經有這個項目。");
    }

    private static ApiException fieldNotFound() {
        return new ApiException(ErrorCode.FIELD_NOT_FOUND, "找不到這個欄位。");
    }

    private static ApiException eventNotFound() {
        return new ApiException(ErrorCode.EVENT_DEFINITION_NOT_FOUND, "找不到這個事件。");
    }
}
