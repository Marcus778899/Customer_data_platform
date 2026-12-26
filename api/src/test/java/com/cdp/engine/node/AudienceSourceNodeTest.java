package com.cdp.engine.node;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.engine.node.builtin.AudienceSourceNode;

class AudienceSourceNodeTest {

    private final AudienceSourceNode node = new AudienceSourceNode();

    private static NodeContext context(Map<String, Integer> versions) {
        return new NodeContext(
                "e1",
                "p1",
                "asrc_1",
                new NodeConfig(Map.of("segment_id", "s1")),
                Map.of(),
                Map.of(),
                Map.of(),
                List.of(),
                null,
                Map.of(),
                Instant.EPOCH,
                null,
                Instant.EPOCH,
                "j1",
                versions);
    }

    @Test
    void recordsWhichAudienceAndPinnedVersion() {
        NodeResult result = node.execute(context(Map.of("s1", 3)));

        assertThat(result.outPort()).isEqualTo("next");
        assertThat(result.evaluated()).containsEntry("segment_id", "s1").containsEntry("segment_version", 3);
    }

    @Test
    void failsWithoutAPinnedVersion() {
        assertThatThrownBy(() -> node.execute(context(Map.of()))).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void debounceAcceptsOneHourTo365Days_defaultOneDay() {
        assertThat(AudienceSourceNode.debounce("PT1H")).isEqualTo(Duration.ofHours(1));
        assertThat(AudienceSourceNode.debounce("P365D")).isEqualTo(Duration.ofDays(365));
        assertThat(AudienceSourceNode.debounce("PT8760H")).isEqualTo(Duration.ofDays(365));
        for (Object bad : new Object[] {"PT0H", "P366D", "PT8761H", "PT30M", "P1DT1H", 5}) {
            assertThat(AudienceSourceNode.debounce(bad)).as(String.valueOf(bad)).isNull();
        }
        assertThat(AudienceSourceNode.debounceOrDefault(null)).isEqualTo(Duration.ofDays(1));
    }
}
