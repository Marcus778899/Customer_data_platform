package com.cdp.audience;

import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Collection;
import java.util.Deque;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.OptionalLong;

import org.springframework.stereotype.Component;

import tools.jackson.databind.json.JsonMapper;

/** 旅程使用受眾的入口（journeys.md §4.2）：固定版本、名稱、固定版本的人數。 */
@Component
public class AudienceVersions {

    private final AudienceStore store;
    private final AudienceQueries queries;
    private final JsonMapper json;

    public AudienceVersions(AudienceStore store, AudienceQueries queries, JsonMapper json) {
        this.store = store;
        this.queries = queries;
        this.json = json;
    }

    /** 受眾寫入的全域鎖（到交易結束）：固定版本與刪除受眾不能同時通過。 */
    public void lockWrites() {
        store.lockWrites();
    }

    /** 這些受眾與它們間接引用的受眾 → 目前最新版本；不存在或已刪除的不在結果裡。 */
    public Map<String, Integer> pin(Collection<String> segmentIds) {
        Map<String, Integer> out = new LinkedHashMap<>();
        if (segmentIds.isEmpty()) {
            return out;
        }
        Map<String, AudienceStore.Record> all = new HashMap<>();
        store.all().forEach(r -> all.put(r.segmentId(), r));
        Deque<String> queue = new ArrayDeque<>(segmentIds);
        while (!queue.isEmpty()) {
            AudienceStore.Record r = all.get(queue.poll());
            if (r != null && out.putIfAbsent(r.segmentId(), r.version()) == null) {
                queue.addAll(DefinitionParser.parse(json.readTree(r.definition())).definition().references());
            }
        }
        return out;
    }

    /**
     * pins 裡屬於這個受眾與它間接引用受眾的部分。
     *
     * @throws MissingAudienceVersionException 缺任何一個版本
     */
    public Map<String, Integer> closure(String segmentId, Map<String, Integer> pins) {
        Map<String, Integer> out = new LinkedHashMap<>();
        Deque<String> queue = new ArrayDeque<>();
        queue.add(segmentId);
        while (!queue.isEmpty()) {
            String id = queue.poll();
            if (out.containsKey(id)) {
                continue;
            }
            Integer version = pins.get(id);
            String stored = version == null ? null : store.definition(id, version).orElse(null);
            if (stored == null) {
                throw new MissingAudienceVersionException(id);
            }
            out.put(id, version);
            queue.addAll(DefinitionParser.parse(json.readTree(stored)).definition().references());
        }
        return out;
    }

    /** 目前名稱；已刪除的照常帶出。 */
    public Map<String, String> names(Collection<String> segmentIds) {
        return segmentIds.isEmpty() ? Map.of() : store.names(segmentIds);
    }

    /**
     * pins 固定版本下現在的成員數，不含這個旅程入口已觸發或已放行、還沒建立的人（他們會進入）；pins 沒有這個受眾時回空。
     * 查詢在自己的唯讀交易裡，呼叫端不可在交易內呼叫。
     */
    public OptionalLong count(
            String segmentId, Map<String, Integer> pins, Instant now, String journeyId, String nodeId) {
        Integer version = pins.get(segmentId);
        if (version == null) {
            return OptionalLong.empty();
        }
        return store.definition(segmentId, version)
                .map(stored -> OptionalLong.of(queries.estimate(
                                DefinitionParser.parse(json.readTree(stored)).definition(),
                                pins,
                                now,
                                store.pendingEntry(journeyId, nodeId))
                        .count()))
                .orElse(OptionalLong.empty());
    }
}
