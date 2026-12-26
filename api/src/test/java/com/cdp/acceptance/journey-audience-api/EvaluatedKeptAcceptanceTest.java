package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** trace-stop-close-api review「範圍外缺陷」：旅程進度結束時補完的軌跡列保留原本的 {@code evaluated}。 */
class EvaluatedKeptAcceptanceTest extends AudienceJourneyBase {

    private record Row(String evaluated, boolean closed) {}

    private Row row(String enrollmentId, String nodeId) {
        return jdbc.queryForObject(
                "select evaluated::text, exited_at is not null from node_trace"
                        + " where enrollment_id = ? and node_id = ?",
                (rs, i) -> new Row(rs.getString(1), rs.getBoolean(2)),
                enrollmentId,
                nodeId);
    }

    private String event() throws Exception {
        String ev = "evt_ev_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        return ev;
    }

    private void assertKept(String enrollmentId, String nodeId, Row before) {
        Row after = row(enrollmentId, nodeId);
        assertThat(after.closed()).isTrue();
        assertThat(after.evaluated()).as("原本記錄的判斷內容").isEqualTo(before.evaluated());
    }

    private static Map<String, Object> waitDelayJourneyNode(String next) {
        return node("wait_1", "WaitDelayNode", obj("duration", "PT1H"), obj("next", next));
    }

    @Test
    void goalWhileWaitingOnDelay() throws Exception {
        String entry = event();
        String goal = event();
        String journey = publish(def(
                obj("goal", obj("goal_id", "g", "condition", obj("type", "event", "event", goal), "window", "P7D")),
                start("src_1"), source(entry, "wait_1"), waitDelayJourneyNode("end_1"), end("end_1")));
        String p = person("city", "x");
        send(entry, p);
        String e = onlyEnrollment(journey, p);
        Row before = row(e, "wait_1");
        assertThat(before.closed()).isFalse();
        assertThat(before.evaluated()).contains("duration", "wake_at");

        send(goal, p);

        assertThat(status(e)).isEqualTo("GOAL_MET");
        assertKept(e, "wait_1", before);
    }

    @Test
    void globalExitWhileWaitingForEvent() throws Exception {
        String entry = event();
        String awaited = event();
        String exit = event();
        String journey = publish(def(
                obj("global_exit", obj("conditions", List.of(obj("type", "event", "event", exit)))),
                start("src_1"), source(entry, "wait_1"),
                node("wait_1", "WaitForEventNode", obj("event_name", awaited, "timeout", "PT1H"),
                        obj("occurred", "end_1", "timeout", "end_1")),
                end("end_1")));
        String p = person("city", "x");
        send(entry, p);
        String e = onlyEnrollment(journey, p);
        Row before = row(e, "wait_1");
        assertThat(before.closed()).isFalse();
        assertThat(before.evaluated()).isNotEqualTo("{}");

        send(exit, p);

        assertThat(status(e)).isEqualTo("EXITED");
        assertKept(e, "wait_1", before);
    }

    @Test
    void attributeExitHitOnWakeUp() throws Exception {
        String entry = event();
        String field = newProfileField("STRING");
        String journey = publish(def(
                obj("global_exit", obj("conditions", List.of(attr(field, "EQ", "leave")))),
                start("src_1"), source(entry, "wait_1"), waitDelayJourneyNode("end_1"), end("end_1")));
        String p = person(field, "stay");
        send(entry, p);
        String e = onlyEnrollment(journey, p);
        Row before = row(e, "wait_1");
        assertThat(before.closed()).isFalse();
        assertThat(before.evaluated()).contains("wake_at");

        putAttributes(p, field, "leave");
        advance(Duration.ofHours(1).plusSeconds(1));

        assertThat(status(e)).isEqualTo("EXITED");
        assertKept(e, "wait_1", before);
    }

    @Test
    void failureAfterMovingOn_doesNotCarryThePreviousNodesValues() throws Exception {
        String entry = event();
        String journey = publish(def(obj(),
                start("src_1"), source(entry, "wait_1"), waitDelayJourneyNode("end_1"), end("end_1")));
        // 讓喚醒後走到一個定義裡不存在的節點
        jdbc.update(
                "update journey_definition set nodes ="
                        + " cast(replace(nodes::text, '\"next\": \"end_1\"', '\"next\": \"ghost\"') as jsonb)"
                        + " where journey_id = ?",
                journey);
        String p = person("city", "x");
        send(entry, p);
        String e = onlyEnrollment(journey, p);

        advance(Duration.ofHours(1).plusSeconds(1));

        assertThat(status(e)).isEqualTo("FAILED");
        assertThat(currentNode(e)).isEqualTo("ghost");
        assertThat(row(e, "ghost").evaluated()).doesNotContain("duration").doesNotContain("wake_at");
    }
}
