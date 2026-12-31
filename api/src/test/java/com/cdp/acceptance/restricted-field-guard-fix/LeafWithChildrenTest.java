package com.cdp.acceptance.restrictedfieldguardfix;

import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.NEEDS_ADMIN;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.attr;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.group;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.journey;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.obj;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.validate;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.Dictionary;
import com.cdp.field.Sensitivity;
import com.cdp.journey.Issue;

/**
 * 驗收條件 1：屬性條件多帶 children（M-1 繞法一）。位置 × children 變體 × 單獨或包在群組 × 編輯者／管理員。
 * ABSENT 是對照組（現在就該過）。
 */
class LeafWithChildrenTest {

    enum Position {
        ENTRY_FILTER("properties.secret", "properties.amount", "definition.nodes[1].config.event_filter", "src_1"),
        WAIT_FILTER("properties.secret", "properties.amount", "definition.nodes[2].config.event_filter", "wait_ev"),
        CONDITION_PROFILE("national_id", "city", "definition.nodes[3].config.condition", "cond_1"),
        CONDITION_TRIGGER(
                "trigger.properties.secret", "trigger.properties.amount",
                "definition.nodes[3].config.condition", "cond_1"),
        EXIT_PROFILE("national_id", "city", "definition.settings.global_exit.conditions[0]", null),
        EXIT_TRIGGER(
                "trigger.properties.secret", "trigger.properties.amount",
                "definition.settings.global_exit.conditions[0]", null);

        final String secret;
        final String plain;
        final String path;
        final String nodeId;

        Position(String secret, String plain, String path, String nodeId) {
            this.secret = secret;
            this.plain = plain;
            this.path = path;
            this.nodeId = nodeId;
        }

        boolean exit() {
            return name().startsWith("EXIT");
        }
    }

    /** NULL：鍵在、值是 null，也算多帶（派工單沒寫，qa 依「帶 children」字面定）。 */
    enum Children {
        ABSENT, EMPTY, NON_EMPTY, TEXT, OBJECT, NULL;

        Map<String, Object> addTo(Map<String, Object> leaf) {
            switch (this) {
                case EMPTY -> leaf.put("children", new ArrayList<>());
                case NON_EMPTY -> leaf.put("children", new ArrayList<>(List.of(attr("decoy"))));
                case TEXT -> leaf.put("children", "x");
                case OBJECT -> leaf.put("children", obj());
                case NULL -> leaf.put("children", null);
                default -> { }
            }
            return leaf;
        }
    }

    static Stream<Arguments> matrix() {
        List<Arguments> out = new ArrayList<>();
        for (Position p : Position.values()) {
            for (Children c : Children.values()) {
                for (boolean grouped : new boolean[] {false, true}) {
                    out.add(Arguments.of(p, c, grouped));
                }
            }
        }
        return out.stream();
    }

    /** 回傳把 leaf 放到該位置的定義；grouped 時放在 AND 的第二個子條件。 */
    private static Map<String, Object> definition(Position position, Map<String, Object> leaf, boolean grouped) {
        Object tree = leaf;
        if (grouped) {
            Map<String, Object> wrapper = group("AND", attr(position.plain), leaf);
            if (position.exit()) {
                wrapper.put("type", "attribute"); // 隨時退出的最外層要有 type 才算屬性條件
            }
            tree = wrapper;
        }
        Object plainCondition = attr("city");
        return switch (position) {
            case ENTRY_FILTER -> journey(tree, null, plainCondition, null);
            case WAIT_FILTER -> journey(null, tree, plainCondition, null);
            case CONDITION_PROFILE, CONDITION_TRIGGER -> journey(null, null, tree, null);
            case EXIT_PROFILE, EXIT_TRIGGER -> journey(null, null, plainCondition, tree);
        };
    }

    private static String leafPath(Position position, boolean grouped) {
        return grouped ? position.path + ".children[1]" : position.path;
    }

    private static Dictionary dictionary() {
        return new Dictionary()
                .event("order")
                .event("paid")
                .field(null, "city", Sensitivity.PUBLIC)
                .field(null, "national_id", Sensitivity.RESTRICTED)
                .field("order", "amount", Sensitivity.PUBLIC)
                .field("order", "secret", Sensitivity.RESTRICTED)
                .field("paid", "amount", Sensitivity.PUBLIC)
                .field("paid", "secret", Sensitivity.RESTRICTED);
    }

    @ParameterizedTest(name = "{0} children={1} grouped={2}")
    @MethodSource("matrix")
    void structureCheckRejectsChildrenOnALeafAndNamesTheNode(Position position, Children children, boolean grouped) {
        List<Issue> errors = validate(definition(position, children.addTo(attr(position.secret)), grouped));

        if (children == Children.ABSENT) {
            assertThat(errors).isEmpty();
            return;
        }
        assertThat(errors).isNotEmpty().allSatisfy(issue -> {
            assertThat(issue.field()).startsWith(leafPath(position, grouped));
            assertThat(issue.nodeId()).isEqualTo(position.nodeId);
        });
    }

    @ParameterizedTest(name = "{0} children={1} grouped={2}")
    @MethodSource("matrix")
    void editorCannotHideARestrictedFieldBehindChildren(Position position, Children children, boolean grouped) {
        Map<String, Object> draft = definition(position, children.addTo(attr(position.secret)), grouped);

        assertThat(dictionary().check(draft, false))
                .singleElement()
                .satisfies(issue -> {
                    assertThat(issue.field()).isEqualTo(leafPath(position, grouped) + ".field");
                    assertThat(issue.nodeId()).isEqualTo(position.nodeId);
                    assertThat(issue.message()).contains("是高度敏感欄位，" + NEEDS_ADMIN);
                });
    }

    /** 管理員不被字典擋（結構檢查照樣擋，見上）。 */
    @ParameterizedTest(name = "{0} children={1} grouped={2}")
    @MethodSource("matrix")
    void dictionaryLetsAnAdminUseTheRestrictedField(Position position, Children children, boolean grouped) {
        Map<String, Object> draft = definition(position, children.addTo(attr(position.secret)), grouped);

        assertThat(dictionary().check(draft, true)).isEmpty();
    }

    /** 沒啟用的欄位也不能藉 children 混進去（D-101）。 */
    @ParameterizedTest(name = "{0}")
    @MethodSource("positions")
    void unregisteredFieldIsStillReportedWithChildren(Position position) {
        String unknown = position.secret.replace("secret", "nope").replace("national_id", "nope");
        Map<String, Object> draft = definition(position, Children.EMPTY.addTo(attr(unknown)), false);

        assertThat(dictionary().check(draft, false))
                .extracting(Issue::field)
                .containsExactly(position.path + ".field");
    }

    static Stream<Position> positions() {
        return Stream.of(Position.values());
    }

    /** 沒有事件可比對時的訊息（journeys.md §4.2），多帶 children 也一樣要回。 */
    @Test
    void audienceEntryStillReportsTriggerPropertyWithChildren() {
        Map<String, Object> draft = obj("nodes", List.of(
                GuardFixtures.node("asrc", "AudienceSourceNode", obj("segment_id", "s1"), obj()),
                GuardFixtures.node("cond_1", "ConditionNode",
                        obj("condition", Children.EMPTY.addTo(attr("trigger.properties.amount"))), obj())));

        assertThat(dictionary().audience("s1").check(draft, false))
                .extracting(Issue::message)
                .containsExactly("條件用到事件的屬性，但這個旅程用受眾進入，沒有事件可以比對。請改選客戶資料的欄位，或移除這個條件。");
    }
}
