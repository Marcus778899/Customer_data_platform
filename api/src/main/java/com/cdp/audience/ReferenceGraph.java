package com.cdp.audience;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 受眾引用關係（audience.md §5）：id → 最新版本。編輯中的受眾以新條件覆蓋後檢查循環與展開上限。 */
final class ReferenceGraph {

    record Entry(String name, Definition definition) {}

    private final Map<String, Entry> entries;
    private final Map<String, Integer> leaves = new HashMap<>();
    private final Map<String, Integer> levels = new HashMap<>();

    ReferenceGraph(Map<String, Entry> entries) {
        this.entries = new LinkedHashMap<>(entries);
    }

    void put(String id, String name, Definition definition) {
        entries.put(id, new Entry(name, definition));
        leaves.clear();
        levels.clear();
    }

    boolean contains(String id) {
        return entries.containsKey(id);
    }

    String name(String id) {
        return entries.get(id).name();
    }

    /** 經過 id 的循環，依引用順序列出名稱（頭尾同一個）；沒有循環為空清單。 */
    List<String> cycle(String id) {
        List<String> path = new ArrayList<>();
        if (!search(id, id, path, new HashSet<>())) {
            return List.of();
        }
        path.add(id);
        return path.stream().map(this::name).toList();
    }

    private boolean search(String from, String target, List<String> path, Set<String> visited) {
        path.add(from);
        for (String next : entries.get(from).definition().references()) {
            if (next.equals(target)
                    || (entries.containsKey(next) && visited.add(next) && search(next, target, path, visited))) {
                return true;
            }
        }
        path.remove(path.size() - 1);
        return false;
    }

    /** 展開後葉節點數（重複引用重複計）。呼叫前須確認沒有循環。 */
    int expandedLeaves(Definition definition) {
        long total = definition.ownLeaves();
        for (String ref : definition.references()) {
            total += expandedLeaves(ref);
        }
        return (int) Math.min(total, Integer.MAX_VALUE);
    }

    private int expandedLeaves(String id) {
        Integer known = leaves.get(id);
        if (known == null) {
            known = entries.containsKey(id) ? expandedLeaves(entries.get(id).definition()) : 0;
            leaves.put(id, known);
        }
        return known;
    }

    /** 最長引用鏈的引用次數。 */
    int referenceLevels(Definition definition) {
        int max = 0;
        for (String ref : definition.references()) {
            max = Math.max(max, 1 + referenceLevels(ref));
        }
        return max;
    }

    private int referenceLevels(String id) {
        Integer known = levels.get(id);
        if (known == null) {
            known = entries.containsKey(id) ? referenceLevels(entries.get(id).definition()) : 0;
            levels.put(id, known);
        }
        return known;
    }

    boolean withinLimits(Definition definition) {
        return referenceLevels(definition) <= AudienceLimits.MAX_REFERENCE_LEVELS
                && expandedLeaves(definition) <= AudienceLimits.MAX_EXPANDED_LEAVES;
    }

    /** 直接或間接引用 id、而且超過上限的受眾名稱（改 id 之後的狀態）。 */
    List<String> overLimitDependents(String id) {
        List<String> out = new ArrayList<>();
        entries.forEach((other, entry) -> {
            if (!other.equals(id)
                    && reaches(other, id)
                    && !withinLimits(entry.definition())) {
                out.add(entry.name());
            }
        });
        return out;
    }

    /** from 是否直接或間接引用 target。 */
    boolean reaches(String from, String target) {
        return reaches(from, target, new HashSet<>());
    }

    private boolean reaches(String from, String target, Set<String> visited) {
        for (String next : entries.get(from).definition().references()) {
            if (next.equals(target)
                    || (entries.containsKey(next) && visited.add(next) && reaches(next, target, visited))) {
                return true;
            }
        }
        return false;
    }
}
