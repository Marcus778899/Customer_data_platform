package com.cdp.journey;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.Test;

import com.cdp.common.UlidGenerator;
import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.engine.node.builtin.EndNode;
import com.cdp.engine.node.builtin.EventSourceNode;
import com.cdp.engine.node.builtin.SendMessageNode;
import com.cdp.engine.node.builtin.StartNode;
import com.cdp.engine.node.builtin.WaitDelayNode;
import com.cdp.engine.runtime.NodeRegistry;

class JourneyServiceTest {

    private final Clock clock = Clock.fixed(Instant.parse("2026-10-18T02:00:00Z"), ZoneOffset.UTC);

    private final JourneyDefinitionStore store =
            new JourneyDefinitionStore() {
                @Override
                public JourneyDefinition insertNewVersion(JourneyDefinition d) {
                    return new JourneyDefinition(
                            d.journeyId(),
                            1,
                            d.name(),
                            d.description(),
                            d.status(),
                            d.settings(),
                            d.entryNode(),
                            d.nodes(),
                            d.createdAt(),
                            d.publishedAt());
                }

                @Override
                public Optional<JourneyDefinition> find(String j, int v) {
                    return Optional.empty();
                }

                @Override
                public List<EventSourceBinding> findActiveEventSources(String e) {
                    return List.of();
                }
            };

    private final java.util.concurrent.atomic.AtomicReference<String> validatedJourneyId =
            new java.util.concurrent.atomic.AtomicReference<>();

    private final JourneyStore journeys = org.mockito.Mockito.mock(JourneyStore.class);
    private final JourneyReviewStore reviews = org.mockito.Mockito.mock(JourneyReviewStore.class);

    private final com.cdp.audience.AudienceVersions audiences =
            org.mockito.Mockito.mock(com.cdp.audience.AudienceVersions.class);
    private final com.cdp.audience.AudienceEntries entries =
            org.mockito.Mockito.mock(com.cdp.audience.AudienceEntries.class);

    private final JourneyService service =
            new JourneyService(
                    store,
                    new NodeRegistry(
                            List.of(
                                    new StartNode(),
                                    new EventSourceNode(),
                                    new WaitDelayNode(),
                                    new SendMessageNode(),
                                    new com.cdp.engine.node.builtin.AudienceSourceNode(),
                                    new SpyEndNode(validatedJourneyId))),
                    new UlidGenerator(clock),
                    clock,
                    journeys,
                    reviews,
                    new ReviewPolicy(true),
                    audiences,
                    entries);

    /** 包 EndNode，記下 validate 收到的 definition.journeyId。 */
    private static final class SpyEndNode implements com.cdp.engine.node.JourneyNode {
        private final EndNode delegate = new EndNode();
        private final java.util.concurrent.atomic.AtomicReference<String> sink;

        SpyEndNode(java.util.concurrent.atomic.AtomicReference<String> sink) {
            this.sink = sink;
        }

        @Override
        public String type() {
            return delegate.type();
        }

        @Override
        public com.cdp.engine.node.DataRequirements requirements(
                com.cdp.engine.node.NodeConfig config) {
            return delegate.requirements(config);
        }

        @Override
        public com.cdp.engine.node.NodeResult execute(com.cdp.engine.node.NodeContext context) {
            return delegate.execute(context);
        }

        @Override
        public com.cdp.engine.node.ValidationResult validate(
                com.cdp.engine.node.NodeConfig config, JourneyDefinition journey) {
            sink.set(journey.journeyId());
            return delegate.validate(config, journey);
        }
    }

    private static JourneyNodeDefinition n(
            String id, String type, Map<String, Object> config, Map<String, Object> outs) {
        return new JourneyNodeDefinition(id, type, null, config, outs);
    }

    private CreateJourneyRequest request(String waitTarget) {
        return new CreateJourneyRequest(
                null,
                "j",
                null,
                Map.of(),
                "s",
                List.of(
                        n("s", "StartNode", Map.of(), Map.of("next", "src")),
                        n("src", "EventSourceNode", Map.of("event_name", "e"), Map.of("next", "w")),
                        n(
                                "w",
                                "WaitDelayNode",
                                Map.of("duration", "PT1H"),
                                Map.of("next", waitTarget)),
                        n(
                                "m",
                                "SendMessageNode",
                                Map.of("template_id", "t", "channel_id", "c"),
                                Map.of("sent", "end")),
                        n("end", "EndNode", Map.of(), Map.of())));
    }

    @Test
    void suppliedJourneyIdReachesNodeValidation() {
        String id = "01HZZZZZZZZZZZZZZZZZZZZZZZ";
        var req = request("m");
        var withId =
                new CreateJourneyRequest(
                        id, req.name(), req.description(), req.settings(), req.entryNode(), req.nodes());
        try {
            service.create(withId);
        } catch (ApiException ignored) {
            // 本測試只關心 validate 收到的 journeyId
        }
        assertThat(validatedJourneyId.get()).isEqualTo(id);
    }

    @Test
    void validDefinitionIsActive() {
        var response = service.create(request("m"));
        assertThat(response.version()).isEqualTo(1);
        assertThat(response.status()).isEqualTo(JourneyStatus.ACTIVE);
        assertThat(response.journeyId()).hasSize(26);
    }

    @Test
    void cycleAndDanglingTargetsAreRejected() {
        assertThatThrownBy(() -> service.create(request("src")))
                .isInstanceOf(ApiException.class)
                .extracting(e -> ((ApiException) e).code())
                .isEqualTo(ErrorCode.VALIDATION_FAILED);
        assertThatThrownBy(() -> service.create(request("ghost")))
                .isInstanceOf(ApiException.class);
    }

    private static JourneyStore.JourneyRow row(JourneyStatus status) {
        return new JourneyStore.JourneyRow(
                "01HZZZZZZZZZZZZZZZZZZZZZZZ", status, 1, null, null, 0, null, null, null, null, null, null, null);
    }

    private CreateJourneyRequest withId(String id) {
        var req = request("m");
        return new CreateJourneyRequest(
                id, req.name(), req.description(), req.settings(), req.entryNode(), req.nodes());
    }

    @Test
    void newJourneyWritesJourneyRowAndAdminKeyRecord() {
        var response = service.create(request("m"));
        org.mockito.Mockito.verify(journeys)
                .insertPublished(org.mockito.ArgumentMatchers.eq(response.journeyId()), org.mockito.ArgumentMatchers.eq(1), org.mockito.ArgumentMatchers.any());
        var captor = org.mockito.ArgumentCaptor.forClass(JourneyReview.class);
        org.mockito.Mockito.verify(reviews).insert(captor.capture());
        assertThat(captor.getValue().reason()).isEqualTo("管理金鑰建立");
        assertThat(captor.getValue().version()).isEqualTo(1);
    }

    @Test
    void existingJourneyKeepsDraftAndUpdatesLatestVersion() {
        String id = "01HZZZZZZZZZZZZZZZZZZZZZZZ";
        org.mockito.Mockito.when(journeys.lock(id)).thenReturn(Optional.of(row(JourneyStatus.ACTIVE)));
        service.create(withId(id));
        org.mockito.Mockito.verify(journeys)
                .markPublished(org.mockito.ArgumentMatchers.eq(id), org.mockito.ArgumentMatchers.eq(1), org.mockito.ArgumentMatchers.eq(false), org.mockito.ArgumentMatchers.any());
    }

    @Test
    void abortedJourneyRejectsNewVersion() {
        String id = "01HZZZZZZZZZZZZZZZZZZZZZZZ";
        org.mockito.Mockito.when(journeys.lock(id)).thenReturn(Optional.of(row(JourneyStatus.ABORTED)));
        assertThatThrownBy(() -> service.create(withId(id)))
                .isInstanceOfSatisfying(
                        ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.JOURNEY_ABORTED));
    }

    @Test
    void unknownJourneyIsNotFound() {
        assertThatThrownBy(() -> service.create(withId("01HZZZZZZZZZZZZZZZZZZZZZZZ")))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.JOURNEY_NOT_FOUND));
    }

    @Test
    void disabledSwitchRejectsBeforeAnything() {
        var disabled =
                new JourneyService(
                        store,
                        new NodeRegistry(List.of(new StartNode())),
                        new UlidGenerator(clock),
                        clock,
                        journeys,
                        reviews,
                        new ReviewPolicy(false),
                        audiences,
                        entries);
        assertThatThrownBy(() -> disabled.create(request("m")))
                .isInstanceOfSatisfying(
                        ApiException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.ADMIN_KEY_JOURNEY_CREATE_DISABLED));
        org.mockito.Mockito.verifyNoInteractions(reviews);
    }

    private static CreateJourneyRequest audienceRequest(Map<String, Object> config, Map<String, Object> settings) {
        return new CreateJourneyRequest(
                null,
                "受眾旅程",
                null,
                settings,
                "start",
                List.of(
                        new JourneyNodeDefinition("start", "StartNode", null, Map.of(), Map.of("next", "asrc_1")),
                        new JourneyNodeDefinition(
                                "asrc_1", "AudienceSourceNode", null, config, Map.of("next", "end_1")),
                        new JourneyNodeDefinition("end_1", "EndNode", null, Map.of(), Map.of())));
    }

    @Test
    void adminKeyAcceptsAnAudienceEntry_andRecordsWhoIsInside() {
        org.mockito.Mockito.when(audiences.pin(org.mockito.ArgumentMatchers.any())).thenReturn(Map.of("s1", 2));

        JourneyCreatedResponse created =
                service.create(audienceRequest(Map.of("segment_id", "s1", "debounce", "PT5H"), Map.of()));

        org.mockito.Mockito.verify(entries).published(created.journeyId(), created.version());
    }

    @Test
    void adminKeyChecksAudienceEntrySettings_becauseItSkipsTheGraphValidator() {
        for (CreateJourneyRequest request : List.of(
                audienceRequest(Map.of(), Map.of()),
                audienceRequest(Map.of("segment_id", "s1", "mode", "ON_EXIT"), Map.of()),
                audienceRequest(Map.of("segment_id", "s1", "debounce", "PT30M"), Map.of()),
                audienceRequest(Map.of("segment_id", "s1", "debounce", "P366D"), Map.of()),
                audienceRequest(
                        Map.of("segment_id", "s1"),
                        Map.of("reentry", Map.of("mode", "DEDUP_KEY", "dedup_key_path", "$.trigger.properties.a"))))) {
            assertThatThrownBy(() -> service.create(request))
                    .isInstanceOfSatisfying(
                            ApiException.class,
                            e -> assertThat(e.code()).isEqualTo(ErrorCode.VALIDATION_FAILED));
        }
        org.mockito.Mockito.verifyNoInteractions(entries);
    }

    @Test
    void missingAudienceOfAnEntryPointsAtItsOwnField() {
        org.mockito.Mockito.when(audiences.pin(org.mockito.ArgumentMatchers.any())).thenReturn(Map.of());

        assertThatThrownBy(() -> service.create(audienceRequest(Map.of("segment_id", "gone"), Map.of())))
                .isInstanceOfSatisfying(
                        ApiException.class,
                        e -> assertThat(e.errors().toString()).contains("nodes[1].config.segment_id"));
    }
}
