package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

/** 驗收條件 5：同一個旅程上「超過上限暫停 → 放行 → 再次暫停 → 略過 → 之後新進的人照常」。 */
class AudienceHoldFlowAcceptanceTest extends AudienceIntegrationBase {

    private JsonNode openHold(String journeyId) throws Exception {
        JsonNode items = holds("?journey_id=" + journeyId).path("items");
        assertThat(items.size()).as(items.toString()).isEqualTo(1);
        return items.get(0);
    }

    @Test
    void releaseThenSkipThenNewcomerEnters_editorCannotResolve() throws Exception {
        String journey = publishEntry(entryJourney(fieldAudience()));
        Actor editor = actor("EDITOR");
        Actor admin = actor("ADMIN");

        List<String> released = members(4);
        scan();
        JsonNode first = openHold(journey);
        assertThat(first.path("waiting_count").asInt()).isEqualTo(4);
        assertThat(enrolled(journey)).isEmpty();
        assertThat(hasEntryHold(editor, journey)).isTrue();

        for (String action : List.of("release", "skip")) {
            assertProblem(resolveRaw(editor, first.path("hold_id").asString(), action, obj("waiting_count", 4)),
                    403, "FORBIDDEN");
        }
        settle();
        assertThat(enrolled(journey)).isEmpty();
        assertThat(getHold(first.path("hold_id").asString()).path("status").asString()).isEqualTo("OPEN");

        assertThat(release(admin, first.path("hold_id").asString(), 4).path("status").asString())
                .isEqualTo("RELEASED");
        settle();
        assertThat(enrolled(journey)).containsExactlyInAnyOrderElementsOf(released);
        for (String p : released) assertThat(currentNode(onlyEnrollment(journey, p))).isEqualTo("wait_1");
        assertThat(hasEntryHold(editor, journey)).isFalse();

        List<String> skipped = members(4);
        scan();
        JsonNode second = openHold(journey);
        assertThat(second.path("hold_id").asString()).isNotEqualTo(first.path("hold_id").asString());
        assertThat(second.path("waiting_count").asInt()).isEqualTo(4);
        assertThat(skip(admin, second.path("hold_id").asString(), 4).path("status").asString())
                .isEqualTo("SKIPPED");
        scan();
        scan();
        assertThat(enrolled(journey)).containsExactlyInAnyOrderElementsOf(released);

        String newcomer = member();
        scan();
        List<String> expected = new ArrayList<>(released);
        expected.add(newcomer);
        assertThat(enrolled(journey)).containsExactlyInAnyOrderElementsOf(expected).doesNotContainAnyElementsOf(skipped);
        assertThat(hasEntryHold(editor, journey)).isFalse();
    }
}
