package com.cdp.audience;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.common.IdGenerator;
import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.common.web.FieldError;
import com.cdp.journey.Caller;
import com.cdp.journey.JourneySegments;
import com.cdp.query.Page;
import com.cdp.query.PageCursor;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** audience.md §1、§2、§5、§6：建立、修改、刪除、版本與試算。角色由 SecurityConfig 把關。 */
@Service
public class AudienceService {

    private static final int DEFAULT_LIMIT = 20;
    private static final int MAX_LIMIT = 100;
    private static final int MAX_NAME = 100;
    private static final int MAX_DESCRIPTION = 200;
    private static final Pattern ID = Pattern.compile("[0-9A-Za-z]{1,64}");

    private final AudienceStore store;
    private final DefinitionValidator validator;
    private final AudienceQueries queries;
    private final IdGenerator ids;
    private final Clock clock;
    private final TransactionTemplate tx;
    private final JsonMapper json;

    public AudienceService(
            AudienceStore store,
            DefinitionValidator validator,
            AudienceQueries queries,
            IdGenerator ids,
            Clock clock,
            TransactionTemplate tx,
            JsonMapper json) {
        this.store = store;
        this.validator = validator;
        this.queries = queries;
        this.ids = ids;
        this.clock = clock;
        this.tx = tx;
        this.json = json;
    }

    // ---------- 查詢 ----------

    public Page<AudienceViews.Summary> list(String q, String cursor, Integer limit) {
        int size = limit == null ? DEFAULT_LIMIT : limit;
        if (size < 1 || size > MAX_LIMIT) {
            throw invalid("limit", "須介於 1 到 100");
        }
        if (q != null && !Values.storable(q)) {
            throw invalid("q", "含有不可用的字元");
        }
        PageCursor after = cursor == null ? null : PageCursor.decode(cursor);
        List<AudienceStore.Record> rows = store.list(q, after, size + 1);
        String next = null;
        if (rows.size() > size) {
            rows = rows.subList(0, size);
            AudienceStore.Record last = rows.get(size - 1);
            next = new PageCursor(last.updatedAt(), last.segmentId()).encode();
        }
        Usage usage = usage();
        return new Page<>(rows.stream().map(r -> summary(r, usage)).toList(), next);
    }

    public AudienceViews.Detail get(String segmentId) {
        return detail(find(segmentId));
    }

    public AudienceViews.Version version(String segmentId, int version) {
        find(segmentId);
        AudienceStore.VersionRecord v = store.findVersion(segmentId, version).orElseThrow(AudienceService::notFound);
        return new AudienceViews.Version(
                v.segmentId(), v.name(), v.version(), json.readTree(v.definition()), v.createdBy(), v.createdAt());
    }

    public AudienceViews.Estimate estimate(String segmentId) {
        return queries.estimate(stored(find(segmentId)), Map.of(), now());
    }

    public AudienceViews.Sample sample(String segmentId) {
        return queries.sample(stored(find(segmentId)), Map.of(), now());
    }

    /** 不存檔的試算；body = {definition, segment_id?}。 */
    public AudienceViews.Estimate estimateDraft(JsonNode body, Caller caller) {
        return queries.estimate(draft(body, caller), Map.of(), now());
    }

    public AudienceViews.Sample sampleDraft(JsonNode body, Caller caller) {
        return queries.sample(draft(body, caller), Map.of(), now());
    }

    private Definition draft(JsonNode body, Caller caller) {
        requireObject(body);
        DefinitionParser.Parsed parsed = parse(body);
        JsonNode id = body.get("segment_id");
        AudienceStore.Record editing = null;
        if (id != null && !id.isNull()) {
            editing = id.isString() && ID.matcher(id.asString()).matches()
                    ? store.find(id.asString()).orElse(null)
                    : null;
            if (editing == null) {
                throw invalid("segment_id", "找不到這個受眾");
            }
        }
        check(parsed.definition(), editing, editing == null ? null : editing.name(), caller.admin(), false);
        return parsed.definition();
    }

    // ---------- 寫入 ----------

    public AudienceViews.Detail create(JsonNode body, Caller caller) {
        Input in = input(body);
        String id = ids.newId();
        Instant now = now();
        write(() -> {
            Set<String> fieldIds = check(in.parsed().definition(), null, in.name(), caller.admin(), true);
            store.insert(
                    new AudienceStore.Record(
                            id, in.name(), in.description(), 1, null, now, null, now, null),
                    caller.userId());
            insertVersion(id, 1, in.parsed(), fieldIds, caller.userId(), now);
        });
        return get(id);
    }

    public AudienceViews.Detail update(String segmentId, JsonNode body, Caller caller) {
        requireId(segmentId);
        Input in = input(body);
        JsonNode version = body.get("version");
        if (version == null || !version.isIntegralNumber() || !version.canConvertToInt()) {
            throw invalid("version", "必填，須為整數");
        }
        Instant now = now();
        write(() -> {
            AudienceStore.Record current = find(segmentId);
            if (current.version() != version.asInt()) {
                throw new ApiException(ErrorCode.AUDIENCE_CONFLICT, "這個受眾已被其他人修改，請重新載入。");
            }
            int next = current.version();
            // 條件沒變（只改名稱、說明）不重驗、不增版
            if (!json.readTree(current.definition()).equals(in.parsed().canonical())) {
                Set<String> fieldIds = check(in.parsed().definition(), current, in.name(), caller.admin(), true);
                next++;
                insertVersion(segmentId, next, in.parsed(), fieldIds, caller.userId(), now);
            }
            store.update(
                    new AudienceStore.Record(
                            segmentId, in.name(), in.description(), next, null, current.createdAt(), null, now, null),
                    caller.userId());
        });
        return get(segmentId);
    }

    public void delete(String segmentId, Caller caller) {
        requireId(segmentId);
        Instant now = now();
        write(() -> {
            find(segmentId);
            Usage usage = usage();
            List<String> audiences = usage.usedBy(segmentId).stream().map(AudienceViews.Ref::name).toList();
            List<String> journeys = usage.journeys(segmentId).stream()
                    .map(AudienceViews.JourneyUse::name)
                    .distinct()
                    .toList();
            if (!audiences.isEmpty() || !journeys.isEmpty()) {
                throw new ApiException(ErrorCode.AUDIENCE_IN_USE, inUse(audiences, journeys));
            }
            store.delete(segmentId, caller.userId(), now);
        });
    }

    private static String inUse(List<String> audiences, List<String> journeys) {
        if (journeys.isEmpty()) {
            return "這個受眾正被其他受眾使用，不能刪除：" + names(audiences);
        }
        if (audiences.isEmpty()) {
            return "這個受眾正被旅程使用，不能刪除：" + names(journeys);
        }
        return "這個受眾正在使用中，不能刪除。受眾：" + names(audiences) + "；旅程：" + names(journeys);
    }

    /** 寫入一律在全域鎖內：兩人互相引用、刪除與引用、欄位改型別與存檔都不會同時通過。 */
    private void write(Runnable action) {
        try {
            tx.executeWithoutResult(status -> {
                store.lockWrites();
                action.run();
            });
        } catch (DuplicateKeyException e) {
            throw new ApiException(ErrorCode.AUDIENCE_NAME_TAKEN, "這個受眾名稱已被使用。");
        }
    }

    private void insertVersion(
            String id, int version, DefinitionParser.Parsed parsed, Set<String> fieldIds, String userId, Instant now) {
        store.insertVersion(new AudienceStore.NewVersion(
                id, version, json.writeValueAsString(parsed.canonical()),
                List.copyOf(new LinkedHashSet<>(parsed.definition().references())), List.copyOf(fieldIds), userId,
                now));
    }

    // ---------- 驗證 ----------

    private record Input(String name, String description, DefinitionParser.Parsed parsed) {}

    private Input input(JsonNode body) {
        requireObject(body);
        List<FieldError> errors = new ArrayList<>();
        JsonNode n = body.get("name");
        String name = n != null && n.isString() ? n.asString().strip() : "";
        if (name.isEmpty() || length(name) > MAX_NAME || !Values.storable(name)) {
            errors.add(new FieldError("name", "須為 1–100 字"));
        }
        JsonNode d = body.get("description");
        String description = null;
        if (d != null && !d.isNull()) {
            description = d.isString() ? d.asString() : null;
            if (description == null || length(description) > MAX_DESCRIPTION || !Values.storable(description)) {
                errors.add(new FieldError("description", "不可超過 200 字"));
            }
        }
        DefinitionParser.Parsed parsed = DefinitionParser.parse(body.get("definition"));
        errors.addAll(parsed.errors());
        failIfAny(errors);
        return new Input(name, description, parsed);
    }

    private static DefinitionParser.Parsed parse(JsonNode body) {
        DefinitionParser.Parsed parsed = DefinitionParser.parse(body.get("definition"));
        failIfAny(parsed.errors());
        return parsed;
    }

    /**
     * 欄位與值、引用是否存在、循環、展開上限。current 是編輯中的受眾（停用的欄位可沿用、檢查循環）。
     * 存檔（saving）時引用它的受眾也要仍在上限內；試算只查送來的條件本身（§5）。
     *
     * @return 條件直接用到的 field_id
     */
    private Set<String> check(
            Definition definition, AudienceStore.Record current, String name, boolean admin, boolean saving) {
        // 停用的欄位、事件只有上一版已在用的可以沿用（fields.md §4）
        DefinitionValidator.Carried carried = current == null
                ? DefinitionValidator.Carried.NONE
                : new DefinitionValidator.Carried(
                        Set.copyOf(store.dependsOnFields(current.segmentId(), current.version())),
                        Set.copyOf(stored(current).events()));
        DefinitionValidator.Result result = validator.validate(definition, admin, carried);
        List<FieldError> errors = new ArrayList<>(result.errors());

        Map<String, ReferenceGraph.Entry> entries = new LinkedHashMap<>();
        for (AudienceStore.Record r : store.all()) {
            entries.put(r.segmentId(), new ReferenceGraph.Entry(r.name(), stored(r)));
        }
        ReferenceGraph graph = new ReferenceGraph(entries);
        missingReferences(definition, graph, errors);
        failIfAny(errors);

        if (current != null) {
            graph.put(current.segmentId(), name, definition);
            List<String> cycle = graph.cycle(current.segmentId());
            if (!cycle.isEmpty()) {
                throw new ApiException(
                        ErrorCode.AUDIENCE_CYCLE,
                        "受眾互相引用形成循環：" + String.join(" → ", cycle),
                        cyclicReferences(definition, graph, current.segmentId()));
            }
        }
        if (!graph.withinLimits(definition)) {
            throw invalid("definition", "引用的受眾太多或太深（展開後條件最多 "
                    + AudienceLimits.MAX_EXPANDED_LEAVES + " 個、引用最多 " + AudienceLimits.MAX_REFERENCE_LEVELS + " 層）");
        }
        if (saving && current != null) {
            List<String> over = graph.overLimitDependents(current.segmentId());
            if (!over.isEmpty()) {
                throw invalid("definition", "改成這樣之後，引用它的受眾會超過展開上限：" + names(over));
            }
        }
        return result.fieldIds();
    }

    /** audience.md §6：送來的條件裡，每個會繞回 self 的直接引用各一筆。 */
    private static List<FieldError> cyclicReferences(Definition definition, ReferenceGraph graph, String self) {
        List<FieldError> out = new ArrayList<>();
        references(definition).forEach((path, id) -> {
            if (id.equals(self)) {
                out.add(new FieldError(path, "受眾不能引用自己，請改選別的受眾。"));
            } else if (graph.reaches(id, self)) {
                out.add(new FieldError(
                        path,
                        "「" + graph.name(id) + "」已經用到「" + graph.name(self)
                                + "」，不能再反過來引用它，請改選別的受眾。"));
            }
        });
        return out;
    }

    /** 每個直接引用的 segment_id 路徑 → 受眾 id，依條件樹、排除的順序。 */
    private static Map<String, String> references(Definition definition) {
        Map<String, String> out = new LinkedHashMap<>();
        references(definition.tree(), "definition.tree", out);
        for (int i = 0; i < definition.exclusions().size(); i++) {
            out.put("definition.exclusions[" + i + "].segment_id", definition.exclusions().get(i));
        }
        return out;
    }

    private static void references(Definition.Node node, String path, Map<String, String> out) {
        if (node instanceof Definition.Group g) {
            for (int i = 0; i < g.children().size(); i++) {
                references(g.children().get(i), path + ".children[" + i + "]", out);
            }
        } else if (node instanceof Definition.Segment s) {
            out.put(path + ".segment_id", s.segmentId());
        }
    }

    private static void missingReferences(Definition definition, ReferenceGraph graph, List<FieldError> errors) {
        references(definition).forEach((path, id) -> {
            if (!graph.contains(id)) {
                errors.add(new FieldError(path, "找不到這個受眾"));
            }
        });
    }

    // ---------- 回應 ----------

    /** 目前所有受眾的名稱與直接引用（一次載入，列表不逐筆查）。 */
    private record Usage(
            Map<String, String> names,
            Map<String, List<AudienceViews.Ref>> users,
            Map<String, List<AudienceViews.JourneyUse>> journeyUsers) {
        List<AudienceViews.Ref> usedBy(String segmentId) {
            return users.getOrDefault(segmentId, List.of());
        }

        List<AudienceViews.JourneyUse> journeys(String segmentId) {
            return journeyUsers.getOrDefault(segmentId, List.of());
        }
    }

    private Usage usage() {
        Map<String, String> names = new HashMap<>();
        Map<String, List<AudienceViews.Ref>> users = new HashMap<>();
        Map<String, List<String>> references = new HashMap<>();
        for (AudienceStore.Record r : store.all()) {
            names.put(r.segmentId(), r.name());
            references.put(r.segmentId(), stored(r).references());
            for (String ref : new LinkedHashSet<>(references.get(r.segmentId()))) {
                users.computeIfAbsent(ref, k -> new ArrayList<>())
                        .add(new AudienceViews.Ref(r.segmentId(), r.name()));
            }
        }
        return new Usage(names, users, journeyUsers(references));
    }

    /** journeys.md §4.2：固定版本的鍵已含間接引用；未送審的草稿沿最新版本展開。 */
    private Map<String, List<AudienceViews.JourneyUse>> journeyUsers(Map<String, List<String>> references) {
        Map<String, List<AudienceViews.JourneyUse>> out = new HashMap<>();
        for (AudienceStore.JourneyUsage j : store.journeyUsage()) {
            Map<String, Integer> used = new LinkedHashMap<>();
            if (j.pins() != null) {
                json.readTree(j.pins()).properties().forEach(e -> used.put(e.getKey(), e.getValue().asInt()));
            } else {
                @SuppressWarnings("unchecked")
                Map<String, Object> draft = json.readValue(j.draft(), Map.class);
                Deque<String> queue = new ArrayDeque<>(JourneySegments.of(draft));
                while (!queue.isEmpty()) {
                    String id = queue.poll();
                    if (!used.containsKey(id)) {
                        used.put(id, null);
                        queue.addAll(references.getOrDefault(id, List.of()));
                    }
                }
            }
            used.forEach((id, version) -> out.computeIfAbsent(id, k -> new ArrayList<>())
                    .add(new AudienceViews.JourneyUse(j.journeyId(), j.name(), j.version(), version)));
        }
        return out;
    }

    private List<AudienceViews.Ref> references(AudienceStore.Record r, Usage usage) {
        return new LinkedHashSet<>(stored(r).references()).stream()
                .filter(usage.names()::containsKey)
                .map(id -> new AudienceViews.Ref(id, usage.names().get(id)))
                .toList();
    }

    private AudienceViews.Summary summary(AudienceStore.Record r, Usage usage) {
        return new AudienceViews.Summary(
                r.segmentId(), r.name(), r.description(), r.version(), r.updatedBy(), r.updatedAt(),
                json.readTree(r.definition()),
                new AudienceViews.UsedByCount(
                        usage.usedBy(r.segmentId()).size(), usage.journeys(r.segmentId()).size()),
                references(r, usage));
    }

    private AudienceViews.Detail detail(AudienceStore.Record r) {
        Usage usage = usage();
        AudienceViews.Summary s = summary(r, usage);
        return new AudienceViews.Detail(
                s.segmentId(), s.name(), s.description(), s.version(), s.updatedBy(), s.updatedAt(), s.definition(),
                s.usedByCount(), s.references(), r.createdBy(), r.createdAt(),
                new AudienceViews.UsedBy(usage.usedBy(r.segmentId()), usage.journeys(r.segmentId())));
    }

    // ---------- 共用 ----------

    private Definition stored(AudienceStore.Record r) {
        return DefinitionParser.parse(json.readTree(r.definition())).definition();
    }

    private AudienceStore.Record find(String segmentId) {
        requireId(segmentId);
        return store.find(segmentId).orElseThrow(AudienceService::notFound);
    }

    private Instant now() {
        // PostgreSQL 只存到微秒
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }

    private static String names(List<String> names) {
        return String.join("、", names.stream().limit(5).toList());
    }

    private static int length(String s) {
        return s.codePointCount(0, s.length());
    }

    private static void requireId(String segmentId) {
        if (!ID.matcher(segmentId).matches()) {
            throw notFound();
        }
    }

    private static void requireObject(JsonNode body) {
        if (body == null || !body.isObject()) {
            throw invalid("body", "須為 JSON 物件");
        }
    }

    private static void failIfAny(List<FieldError> errors) {
        if (!errors.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "請求內容有誤", errors);
        }
    }

    private static ApiException invalid(String field, String message) {
        return new ApiException(ErrorCode.VALIDATION_FAILED, "請求內容有誤", List.of(new FieldError(field, message)));
    }

    private static ApiException notFound() {
        return new ApiException(ErrorCode.AUDIENCE_NOT_FOUND, "找不到這個受眾。");
    }
}
