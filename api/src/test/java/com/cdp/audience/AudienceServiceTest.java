package com.cdp.audience;

import static com.cdp.audience.AudienceFixtures.JSON;
import static com.cdp.audience.AudienceFixtures.NOW;
import static com.cdp.audience.AudienceFixtures.attr;
import static com.cdp.audience.AudienceFixtures.definitionJson;
import static com.cdp.audience.AudienceFixtures.givenField;
import static com.cdp.audience.AudienceFixtures.quoted;
import static com.cdp.audience.AudienceFixtures.segment;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Consumer;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.common.web.FieldError;
import com.cdp.field.DataType;
import com.cdp.field.FieldStore;
import com.cdp.journey.Caller;

import tools.jackson.databind.JsonNode;

class AudienceServiceTest {

    private static final Caller EDITOR = new Caller("U1", false);
    private static final String LEAF = attr("city", "EQ", "'a'");

    private final AudienceStore store = mock(AudienceStore.class);
    private final FieldStore fields = mock(FieldStore.class);
    private final AudienceQueries queries = mock(AudienceQueries.class);
    private final TransactionTemplate tx = mock(TransactionTemplate.class);
    private final AudienceService service = new AudienceService(
            store, new DefinitionValidator(fields), queries, () -> "NEW",
            Clock.fixed(NOW, ZoneOffset.UTC), tx, JSON);
    private final List<AudienceStore.Record> audiences = new ArrayList<>();

    AudienceServiceTest() {
        givenField(fields, "city", DataType.STRING);
        doAnswer(inv -> {
                    Consumer<TransactionStatus> action = inv.getArgument(0);
                    action.accept(null);
                    return null;
                })
                .when(tx)
                .executeWithoutResult(any());
        when(store.all()).thenReturn(audiences);
    }

    private AudienceStore.Record given(String id, String definition) {
        AudienceStore.Record r =
                new AudienceStore.Record(id, "名" + id, null, 1, null, NOW, null, NOW, definition);
        audiences.add(r);
        when(store.find(id)).thenReturn(Optional.of(r));
        return r;
    }

    private static JsonNode body(String name, String definition, String extra) {
        return JSON.readTree(quoted("{'name':'" + name + "','definition':" + definition + extra + "}"));
    }

    private static ApiException failure(Runnable call) {
        try {
            call.run();
        } catch (ApiException e) {
            return e;
        }
        throw new AssertionError("expected ApiException");
    }

    @Test
    void createStoresVersionOneWithDependencies() {
        given("B", definitionJson(LEAF));
        when(store.find("NEW")).thenReturn(Optional.of(
                new AudienceStore.Record("NEW", "n", null, 1, null, NOW, null, NOW, definitionJson(LEAF, "B"))));

        service.create(body(" n ", definitionJson(LEAF, "B"), ""), EDITOR);

        ArgumentCaptor<AudienceStore.NewVersion> version = ArgumentCaptor.forClass(AudienceStore.NewVersion.class);
        verify(store).lockWrites();
        verify(store).insertVersion(version.capture());
        assertThat(version.getValue().dependsOnSegments()).containsExactly("B");
        assertThat(version.getValue().dependsOnFields()).containsExactly("F_city");
    }

    @Test
    void duplicateNameIsReported() {
        doThrow(new DuplicateKeyException("uq_audience_name")).when(store).insert(any(), isNull());
        assertThat(failure(() -> service.create(body("n", definitionJson(LEAF), ""), new Caller(null, true))).code())
                .isEqualTo(ErrorCode.AUDIENCE_NAME_TAKEN);
    }

    @Test
    void badNameAndDescriptionAreRejectedBeforeWriting() {
        ApiException e = failure(() -> service.create(
                body("", definitionJson(LEAF), ",'description':'" + "x".repeat(201) + "'"), EDITOR));
        assertThat(e.errors()).extracting(x -> ((FieldError) x).field()).contains("name", "description");
        verify(store, never()).lockWrites();
    }

    @Test
    void renameKeepsVersionAndStaleVersionConflicts() {
        given("A", definitionJson(LEAF));

        service.update("A", body("new", definitionJson(LEAF), ",'version':1"), EDITOR);
        verify(store, never()).insertVersion(any());

        assertThat(failure(() -> service.update("A", body("x", definitionJson(LEAF), ",'version':7"), EDITOR)).code())
                .isEqualTo(ErrorCode.AUDIENCE_CONFLICT);
        assertThat(failure(() -> service.update("A", body("x", definitionJson(LEAF), ""), EDITOR)).code())
                .isEqualTo(ErrorCode.VALIDATION_FAILED);
    }

    @Test
    void cycleListsEveryReferenceThatLeadsBack() {
        given("A", definitionJson(LEAF));
        given("B", definitionJson(segment("A", true)));
        given("C", definitionJson(LEAF));
        String tree = "{'op':'AND','children':[" + segment("C", true) + "," + segment("B", false) + "]}";

        ApiException e = failure(() ->
                service.update("A", body("名A", definitionJson(tree, "A"), ",'version':1"), EDITOR));

        assertThat(e.code()).isEqualTo(ErrorCode.AUDIENCE_CYCLE);
        assertThat(e.getMessage()).contains("名A → 名B → 名A");
        assertThat(e.errors()).extracting(x -> ((FieldError) x).field())
                .containsExactly("definition.tree.children[1].segment_id", "definition.exclusions[0].segment_id");
    }

    @Test
    void savingChecksDependentsButTrialDoesNot() {
        given("0", definitionJson(LEAF));
        for (int i = 1; i <= 5; i++) {
            given(String.valueOf(i), definitionJson(segment(String.valueOf(i - 1), true)));
        }
        given("x", definitionJson(LEAF));
        String deeper = definitionJson(segment("x", true));

        service.estimateDraft(body("n", deeper, ",'segment_id':'0'"), EDITOR);
        verify(queries).estimate(any(), any(), any());

        ApiException e = failure(() -> service.update("0", body("名0", deeper, ",'version':1"), EDITOR));
        assertThat(e.errors()).extracting(x -> ((FieldError) x).field()).containsExactly("definition");
        assertThat(((FieldError) e.errors().get(0)).message()).contains("名5");
    }

    @Test
    void cycleFromASingleLeafRootIsReportedOnSaveTrialAndSample() {
        given("A", definitionJson(LEAF));
        given("B", definitionJson(segment("A", true)));
        String back = definitionJson(segment("B", true));
        JsonNode trial = body("n", back, ",'segment_id':'A'");

        for (Runnable call : List.<Runnable>of(
                () -> service.update("A", body("名A", back, ",'version':1"), EDITOR),
                () -> service.estimateDraft(trial, EDITOR),
                () -> service.sampleDraft(trial, EDITOR))) {
            ApiException e = failure(call);
            assertThat(e.code()).isEqualTo(ErrorCode.AUDIENCE_CYCLE);
            assertThat(e.getMessage()).contains("名A → 名B → 名A");
            assertThat(e.errors())
                    .isEqualTo(List.of(new FieldError(
                            "definition.tree.segment_id", "「名B」已經用到「名A」，不能再反過來引用它，請改選別的受眾。")));
        }
        verify(store, never()).insertVersion(any());
    }

    @Test
    void cycleThroughAnExclusionIsReportedOnTrialAndSample() {
        given("A", definitionJson(LEAF));
        given("B", definitionJson(LEAF, "A"));
        JsonNode trial = body("n", definitionJson(LEAF, "B"), ",'segment_id':'A'");

        for (Runnable call : List.<Runnable>of(
                () -> service.estimateDraft(trial, EDITOR), () -> service.sampleDraft(trial, EDITOR))) {
            assertThat(failure(call).errors())
                    .extracting(x -> ((FieldError) x).field())
                    .containsExactly("definition.exclusions[0].segment_id");
        }
    }

    @Test
    void referencingItselfIsACycle() {
        given("A", definitionJson(LEAF));

        ApiException e = failure(() ->
                service.update("A", body("名A", definitionJson(segment("A", true)), ",'version':1"), EDITOR));

        assertThat(e.getMessage()).contains("名A → 名A");
        assertThat(e.errors())
                .isEqualTo(List.of(new FieldError("definition.tree.segment_id", "受眾不能引用自己，請改選別的受眾。")));
    }

    @Test
    void nestedGroupReferenceHasItsFullPath() {
        given("A", definitionJson(LEAF));
        String tree = "{'op':'AND','children':[" + LEAF + ",{'op':'NOT','children':[" + segment("A", true) + "]}]}";

        ApiException e =
                failure(() -> service.estimateDraft(body("n", definitionJson(tree), ",'segment_id':'A'"), EDITOR));

        assertThat(e.errors())
                .extracting(x -> ((FieldError) x).field())
                .containsExactly("definition.tree.children[1].children[0].segment_id");
    }

    @Test
    void deleteIsBlockedWhileReferenced() {
        given("A", definitionJson(LEAF));
        given("B", definitionJson(LEAF, "A"));
        assertThat(failure(() -> service.delete("A", EDITOR)).code()).isEqualTo(ErrorCode.AUDIENCE_IN_USE);
        service.delete("B", EDITOR);
        verify(store).delete("B", "U1", NOW);
    }

    @Test
    void readsAndPaging() {
        given("A", definitionJson(LEAF));
        given("B", definitionJson(segment("A", true)));
        when(store.list(isNull(), isNull(), anyInt())).thenReturn(audiences);

        var page = service.list(null, null, 1);
        assertThat(page.items()).hasSize(1);
        assertThat(page.nextCursor()).isNotNull();
        assertThat(page.items().get(0).usedByCount().audiences()).isEqualTo(1);
        assertThat(service.get("B").references()).extracting(AudienceViews.Ref::segmentId).containsExactly("A");
        when(store.findVersion("A", 1)).thenReturn(Optional.of(
                new AudienceStore.VersionRecord("A", "名A", 1, definitionJson(LEAF), null, NOW)));
        assertThat(service.version("A", 1).version()).isEqualTo(1);
        service.estimate("A");
        service.sample("A");
        verify(queries).sample(any(), org.mockito.ArgumentMatchers.eq(Map.of()), any());

        assertThat(failure(() -> service.list(null, null, 0)).code()).isEqualTo(ErrorCode.VALIDATION_FAILED);
        assertThatThrownBy(() -> service.get("no/such")).isInstanceOf(ApiException.class);
    }
}
