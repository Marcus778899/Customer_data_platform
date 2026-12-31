package com.cdp.acceptance.restrictedfieldguardfix;

import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.attr;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.group;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.journey;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.obj;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.segment;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.validate;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.Dictionary;
import com.cdp.engine.node.condition.ConditionEvaluator;
import com.cdp.journey.Issue;

/**
 * 驗收條件 4：同一批條件，結構檢查、字典檢查、執行時（預查清單與實際求值）用到的欄位與受眾一致。
 *
 * <p>字典是空的，所以字典檢查每碰到一個屬性葉節點就回一則 Issue；結構檢查的走訪位置靠把運算子設成不支援的值看出來。
 */
class ConditionWalkConsistencyTest {

    private static final String BASE = "definition.nodes[3].config.condition";
    private static final Pattern SUFFIX = Pattern.compile("\\.(operator|children|field|type|value|op)$");

    /** 一批條件與它引用的屬性葉節點（路徑 → 欄位）。 */
    private static final class Tree {
        final Map<String, String> attributeLeaves = new LinkedHashMap<>();
        final Set<String> segments = new TreeSet<>();
        Map<String, Object> root;
    }

    /** 字典檢查與執行時比對；回傳執行時預查的欄位。 */
    private static Set<String> assertDictionaryMatchesRuntime(Object condition) {
        Dictionary dictionary = new Dictionary();
        List<Issue> issues = dictionary.check(journey(null, null, condition, null), false);
        Set<String> checkedFields = new TreeSet<>(dictionary.lookedUp);

        Set<String> preloaded = new TreeSet<>(ConditionEvaluator.fieldsOf(condition));
        Set<String> evaluatedFields = new TreeSet<>();
        Set<String> segmentIds = ConditionEvaluator.segmentIdsOf(condition);
        ConditionEvaluator.evaluate(condition, field -> {
            evaluatedFields.add(field);
            return null;
        });
        Set<String> profile = preloaded.stream()
                .filter(f -> !f.startsWith("trigger.properties."))
                .collect(Collectors.toCollection(TreeSet::new));

        assertThat(preloaded).as("預查清單 vs 字典檢查：%s", condition).isEqualTo(checkedFields);
        assertThat(evaluatedFields).as("實際求值 vs 字典檢查：%s", condition).isEqualTo(checkedFields);
        assertThat(new TreeSet<>(ConditionEvaluator.profileFieldsOf(condition))).isEqualTo(profile);
        assertThat(new TreeSet<>(segmentIds)).as("受眾：%s", condition).isEqualTo(new TreeSet<>(dictionary.pinned));
        assertThat(issues.stream().filter(i -> i.field().endsWith(".segment_id")))
                .as("找不到的受眾都要回報：%s", condition)
                .hasSize(dictionary.pinned.size());
        return preloaded;
    }

    /** 結構檢查走到的屬性葉節點要跟字典檢查回報的位置相同。 */
    private static void assertStructureMatchesDictionary(Tree tree) {
        Map<String, Object> draft = journey(null, null, tree.root, null);
        Set<String> structural = validate(draft).stream()
                .map(i -> SUFFIX.matcher(i.field()).replaceFirst(""))
                .filter(tree.attributeLeaves::containsKey)
                .collect(Collectors.toCollection(TreeSet::new));
        Set<String> dictionary = new Dictionary().check(draft, false).stream()
                .filter(i -> i.field().endsWith(".field"))
                .map(i -> SUFFIX.matcher(i.field()).replaceFirst(""))
                .collect(Collectors.toCollection(TreeSet::new));

        assertThat(structural).as("結構檢查：%s", tree.root).isEqualTo(new TreeSet<>(tree.attributeLeaves.keySet()));
        assertThat(dictionary).as("字典檢查：%s", tree.root).isEqualTo(structural);
    }

    // ---------- 隨機條件（固定種子，可重現） ----------

    private static final class Generator {
        private final Random random;
        private final Tree tree = new Tree();
        private int next;

        Generator(long seed) {
            random = new Random(seed);
        }

        Tree generate() {
            tree.root = build(BASE, 1);
            return tree;
        }

        /** depth = 這一層若是群組算第幾層；最多 5 層群組（結構檢查的上限）。 */
        private Map<String, Object> build(String path, int depth) {
            if (depth <= 5 && random.nextInt(3) > 0) {
                String op = List.of("AND", "OR", "NOT").get(random.nextInt(3));
                int size = "NOT".equals(op) ? 1 : 1 + random.nextInt(3);
                List<Object> children = new ArrayList<>();
                for (int i = 0; i < size; i++) {
                    children.add(build(path + ".children[" + i + "]", depth + 1));
                }
                return obj("op", op, "children", children);
            }
            Map<String, Object> leaf;
            int n = next++;
            int kind = random.nextInt(4);
            if (kind == 0) {
                leaf = segment("s" + n);
                tree.segments.add("s" + n);
            } else {
                String field = kind == 1 ? "trigger.properties.f" + n : "f" + n;
                leaf = obj("type", "attribute", "field", field, "operator", "BOGUS", "value", "x");
                tree.attributeLeaves.put(path, field);
            }
            switch (random.nextInt(6)) {
                case 0 -> leaf.put("children", new ArrayList<>());
                case 1 -> leaf.put("children", new ArrayList<>(List.of(attr("decoy" + n))));
                case 2 -> leaf.put("children", new ArrayList<>(List.of(segment("decoy" + n))));
                case 3 -> leaf.put("children", random.nextBoolean() ? "x" : null);
                default -> { }
            }
            return leaf;
        }
    }

    static Stream<Long> seeds() {
        return IntStream.range(0, 300).mapToObj(i -> 20261231L + i);
    }

    @ParameterizedTest(name = "seed {0}")
    @MethodSource("seeds")
    void randomTreesAgree(long seed) {
        Tree tree = new Generator(seed).generate();

        Set<String> used = assertDictionaryMatchesRuntime(tree.root);
        assertThat(used).isEqualTo(new TreeSet<>(tree.attributeLeaves.values()));
        assertThat(new TreeSet<>(ConditionEvaluator.segmentIdsOf(tree.root))).isEqualTo(tree.segments);
        assertStructureMatchesDictionary(tree);
    }

    // ---------- 最深層數邊界 ----------

    static Stream<Arguments> depths() {
        return IntStream.rangeClosed(0, 12).boxed().flatMap(groups -> Stream.of("plain", "children", "segment")
                .map(kind -> Arguments.of(groups, kind)));
    }

    /** groups 層 AND 包一個葉節點。5 層以內合法；6 層起結構檢查擋，字典檢查與執行時仍要一致。 */
    @ParameterizedTest(name = "{0} 層群組，葉節點 {1}")
    @MethodSource("depths")
    void depthBoundaryAgrees(int groups, String kind) {
        Map<String, Object> leaf = "segment".equals(kind) ? segment("s1") : attr("deep");
        if ("children".equals(kind)) {
            leaf.put("children", new ArrayList<>());
        }
        Object tree = leaf;
        for (int i = 0; i < groups; i++) {
            tree = group("AND", tree);
        }

        Set<String> used = assertDictionaryMatchesRuntime(tree);
        if (groups <= 5) {
            boolean isSegment = "segment".equals(kind);
            assertThat(used).isEqualTo(isSegment ? Set.of() : Set.of("deep"));
            assertThat(ConditionEvaluator.segmentIdsOf(tree)).isEqualTo(isSegment ? Set.of("s1") : Set.of());
        }
        List<Issue> errors = validate(journey(null, null, tree, null));
        if (groups >= 6) {
            assertThat(errors).extracting(Issue::message).contains("條件群組最多 5 層。");
        } else if (!"children".equals(kind)) {
            assertThat(errors).isEmpty();
        } else {
            assertThat(errors).isNotEmpty();
        }
    }

    // ---------- op 是怪值 ----------

    static Stream<Arguments> oddOps() {
        return Stream.of((Object) null, 1, true, "", "XOR", "and", List.of(), Map.of())
                .flatMap(op -> Stream.of("noChildren", "emptyChildren", "children")
                        .map(shape -> Arguments.of(op, shape)));
    }

    /** 哪一邊當群組沒有規定，但字典檢查與執行時要一樣；結構檢查照舊回 op 的錯誤。 */
    @ParameterizedTest(name = "op={0} {1}")
    @MethodSource("oddOps")
    void oddOpIsReadTheSameWayEverywhere(Object op, String shape) {
        Map<String, Object> node = attr("outer");
        node.put("op", op);
        if ("emptyChildren".equals(shape)) {
            node.put("children", new ArrayList<>());
        } else if ("children".equals(shape)) {
            node.put("children", new ArrayList<>(List.of(attr("inner"), segment("s1"))));
        }

        assertDictionaryMatchesRuntime(node);
        assertDictionaryMatchesRuntime(group("AND", attr("sibling"), node));
        assertThat(validate(journey(null, null, node, null)))
                .extracting(Issue::field, Issue::message)
                .containsExactly(org.assertj.core.groups.Tuple.tuple(BASE + ".op", "群組的 op 只支援 AND、OR、NOT。"));
    }

    // ---------- 事件篩選 ----------

    static Stream<String> filterShapes() {
        return Stream.of("plain", "emptyChildren", "nonEmptyChildren", "grouped");
    }

    @ParameterizedTest
    @MethodSource("filterShapes")
    void eventFilterAgrees(String shape) {
        Map<String, Object> leaf = attr("properties.amount");
        if ("emptyChildren".equals(shape)) {
            leaf.put("children", new ArrayList<>());
        } else if ("nonEmptyChildren".equals(shape)) {
            leaf.put("children", new ArrayList<>(List.of(attr("properties.decoy"))));
        }
        Object filter = "grouped".equals(shape) ? group("OR", leaf) : leaf;

        Dictionary dictionary = new Dictionary().event("order").event("paid").field(null, "city",
                com.cdp.field.Sensitivity.PUBLIC);
        dictionary.check(journey(filter, null, attr("city"), null), false);
        List<String> read = new ArrayList<>();
        ConditionEvaluator.evaluate(filter, f -> {
            read.add(f);
            return null;
        });

        assertThat(dictionary.lookedUp).containsExactlyInAnyOrder("trigger.properties.amount", "city");
        assertThat(read).containsExactly("properties.amount");
        assertThat(ConditionEvaluator.fieldsOf(filter)).containsExactly("properties.amount");
    }
}
