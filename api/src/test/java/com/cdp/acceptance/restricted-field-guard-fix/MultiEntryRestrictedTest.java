package com.cdp.acceptance.restrictedfieldguardfix;

import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.NEEDS_ADMIN;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.attr;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.entries;
import static com.cdp.acceptance.restrictedfieldguardfix.GuardFixtures.journey;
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
import com.cdp.field.DefinitionStatus;
import com.cdp.field.Sensitivity;
import com.cdp.journey.Issue;

/** 驗收條件 2：多個事件入口，任一個的同名屬性是高度敏感就擋（M-1 繞法二）。 */
class MultiEntryRestrictedTest {

    enum State {
        ACTIVE(DefinitionStatus.ACTIVE, false),
        DISABLED(DefinitionStatus.DISABLED, false),
        PENDING(DefinitionStatus.PENDING, false),
        NEEDS_REVIEW(DefinitionStatus.ACTIVE, true);

        final DefinitionStatus status;
        final boolean needsReview;

        State(DefinitionStatus status, boolean needsReview) {
            this.status = status;
            this.needsReview = needsReview;
        }
    }

    private static final String TRIGGER = "trigger.properties.coupon";
    private static final String CONDITION = ".config.condition.field";
    private static final String EXIT = "definition.settings.global_exit.conditions[0].field";

    static Stream<Arguments> matrix() {
        List<Arguments> out = new ArrayList<>();
        for (int count : new int[] {2, 3}) {
            for (int at = 0; at < count; at++) {
                for (State state : State.values()) {
                    for (boolean exit : new boolean[] {false, true}) {
                        out.add(Arguments.of(count, at, state, exit));
                    }
                }
            }
        }
        return out.stream();
    }

    private static List<String> events(int count) {
        return List.of("ev_a", "ev_b", "ev_c").subList(0, count);
    }

    /** restrictedAt 那個事件的 coupon 是高度敏感，其他都是啟用的一般欄位。 */
    private static Dictionary dictionary(int count, int restrictedAt, State state) {
        Dictionary d = new Dictionary().field(null, "city", Sensitivity.PUBLIC);
        for (int i = 0; i < count; i++) {
            String event = events(count).get(i);
            d.event(event);
            if (i == restrictedAt) {
                d.field(event, "coupon", state.status, Sensitivity.RESTRICTED, state.needsReview);
            } else {
                d.field(event, "coupon", Sensitivity.PUBLIC);
            }
        }
        return d;
    }

    private static Map<String, Object> draft(int count, boolean exit) {
        return exit
                ? entries(events(count), attr("city"), attr(TRIGGER))
                : entries(events(count), attr(TRIGGER), null);
    }

    private static String path(int count, boolean exit) {
        return exit ? EXIT : "definition.nodes[" + (count + 1) + "]" + CONDITION;
    }

    @ParameterizedTest(name = "{0} 個入口，第 {1} 個敏感（{2}），exit={3}")
    @MethodSource("matrix")
    void editorIsBlockedWhicheverEntryIsRestricted(int count, int at, State state, boolean exit) {
        List<Issue> issues = dictionary(count, at, state).check(draft(count, exit), false);

        assertThat(issues).extracting(Issue::field).containsExactly(path(count, exit));
        // 停用、待確認時用哪一句沒有規定，只要求啟用中的說明要找管理員
        if (state.status == DefinitionStatus.ACTIVE) {
            assertThat(issues.get(0).message()).contains("是高度敏感欄位，" + NEEDS_ADMIN);
        }
    }

    @ParameterizedTest(name = "{0} 個入口，第 {1} 個敏感（{2}），exit={3}")
    @MethodSource("matrix")
    void adminMayUseIt(int count, int at, State state, boolean exit) {
        assertThat(dictionary(count, at, state).check(draft(count, exit), true)).isEmpty();
    }

    /** 敏感欄位所在的事件本身沒啟用，同名屬性仍然擋。 */
    @ParameterizedTest
    @MethodSource("disabledEvent")
    void restrictedFieldOfADisabledEventStillBlocks(List<String> order) {
        Dictionary d = new Dictionary()
                .event("ev_a")
                .event("ev_b", DefinitionStatus.DISABLED)
                .field("ev_a", "coupon", Sensitivity.PUBLIC)
                .field("ev_b", "coupon", Sensitivity.RESTRICTED);

        assertThat(d.check(entries(order, attr(TRIGGER), null), false))
                .extracting(Issue::field)
                .contains(path(2, false));
    }

    static Stream<List<String>> disabledEvent() {
        return Stream.of(List.of("ev_a", "ev_b"), List.of("ev_b", "ev_a"));
    }

    /** 敏感的那個之外沒有別的事件有這個屬性：照舊擋。 */
    @Test
    void restrictedWithTheOtherEntryLackingThePropertyBlocksAsBefore() {
        Dictionary d = new Dictionary()
                .event("ev_a")
                .event("ev_b")
                .field("ev_b", "coupon", Sensitivity.RESTRICTED);

        assertThat(d.check(entries(List.of("ev_a", "ev_b"), attr(TRIGGER), null), false))
                .extracting(Issue::field, Issue::message)
                .containsExactly(org.assertj.core.groups.Tuple.tuple(
                        path(2, false), "事件「ev_a」、「ev_b」的屬性「coupon」是高度敏感欄位，需由管理員設定。"));
    }

    @ParameterizedTest
    @MethodSource("callers")
    void nonSensitivePropertiesPassAsBefore(boolean admin) {
        for (int count : new int[] {2, 3}) {
            Dictionary d = dictionary(count, -1, State.ACTIVE);
            assertThat(d.check(draft(count, false), admin)).isEmpty();
            assertThat(d.check(draft(count, true), admin)).isEmpty();
        }
        // 任一個事件有就可以（journeys.md §4.2）
        Dictionary onlyOne = new Dictionary().event("ev_a").event("ev_b").field("ev_b", "coupon", Sensitivity.PII);
        assertThat(onlyOne.check(entries(List.of("ev_a", "ev_b"), attr(TRIGGER), null), admin)).isEmpty();
    }

    static Stream<Boolean> callers() {
        return Stream.of(false, true);
    }

    /** 事件篩選只看自己那個事件：別的事件的同名屬性敏感不影響；等待的事件不是入口。 */
    @Test
    void otherEventsDoNotTaintAFilterOrATriggerProperty() {
        Dictionary d = new Dictionary()
                .event("order")
                .event("paid")
                .field(null, "city", Sensitivity.PUBLIC)
                .field("order", "coupon", Sensitivity.PUBLIC)
                .field("paid", "coupon", Sensitivity.RESTRICTED);

        assertThat(d.check(journey(attr("properties.coupon"), null, attr(TRIGGER), attr(TRIGGER)), false))
                .isEmpty();
        assertThat(d.check(journey(null, attr("properties.coupon"), attr("city"), null), false))
                .extracting(Issue::field)
                .containsExactly("definition.nodes[2].config.event_filter.field");
    }
}
