package com.cdp.audience;

import static com.cdp.audience.AudienceFixtures.JSON;
import static com.cdp.audience.AudienceFixtures.NOW;
import static com.cdp.audience.AudienceFixtures.attr;
import static com.cdp.audience.AudienceFixtures.definition;
import static com.cdp.audience.AudienceFixtures.field;
import static com.cdp.audience.AudienceFixtures.given;
import static com.cdp.audience.AudienceFixtures.givenEvent;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.sql.SQLException;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.transaction.PlatformTransactionManager;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.common.web.PlatformProperties;
import com.cdp.field.DataType;
import com.cdp.field.DefinitionStatus;
import com.cdp.field.FieldStore;
import com.cdp.field.Sensitivity;
import com.cdp.query.MaskingProperties;
import com.cdp.query.PiiMasker;

class AudienceQueriesTest {

    private final AudienceStore store = mock(AudienceStore.class);
    private final FieldStore fields = mock(FieldStore.class);
    private final AudienceQueries queries = queries(new AudienceProperties("PT1S", "1", "PT7S"));

    private AudienceQueries queries(AudienceProperties properties) {
        return new AudienceQueries(
                store,
                new AudienceSqlCompiler(store, fields, new PlatformProperties(null), JSON),
                fields,
                new PiiMasker(new MaskingProperties(Set.of("name", "phone"))),
                properties,
                JSON,
                mock(PlatformTransactionManager.class));
    }

    AudienceQueriesTest() {
        given(fields, field(null, "phone", DataType.STRING, Sensitivity.PII, DefinitionStatus.ACTIVE));
        given(fields, field(null, "income", DataType.NUMBER, Sensitivity.RESTRICTED, DefinitionStatus.ACTIVE));
        given(fields, field("buy", "amount", DataType.NUMBER, Sensitivity.PUBLIC, DefinitionStatus.ACTIVE));
        givenEvent(fields, "buy", DefinitionStatus.ACTIVE);
    }

    @Test
    void countSubtractsExcluded() {
        when(store.count(anyString(), anyString(), anyMap())).thenReturn(new AudienceStore.Counts(10, 5, 2));
        AudienceViews.Estimate e = queries.estimate(definition(attr("phone", "IS_NULL", null)), Map.of(), NOW);
        assertThat(e).isEqualTo(new AudienceViews.Estimate(3, 5, 2, 10, NOW));
    }

    @Test
    void sampleMasksPiiAndOmitsRestricted() {
        String tree = "{'op':'AND','children':[" + attr("phone", "IS_NOT_NULL", null) + ","
                + attr("income", "GT", "1") + ","
                + "{'type':'behavior','event':'buy','occurrence':'AGGREGATE','operator':'GT','value':1,"
                + "'aggregation':{'function':'SUM','field':'properties.amount'}}]}";
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("profile_id", "P1");
        row.put("attributes", "{\"phone\":\"0912345678\",\"income\":9,\"name\":\"王\"}");
        row.put("id_type", "EMAIL");
        row.put("id_value", "alice@example.com");
        row.put("c2", new BigDecimal("200.000"));
        when(store.sample(anyString(), anyMap(), anyMap(), anyInt())).thenReturn(List.of(row));

        AudienceViews.Sample s = queries.sample(definition(tree), Map.of(), NOW);

        assertThat(s.columns()).extracting(AudienceViews.Column::path)
                .containsExactly("definition.tree.children[0]", "definition.tree.children[2]");
        AudienceViews.Row r = s.items().get(0);
        assertThat(r.profileName()).isEqualTo("王");
        assertThat(r.profileIdentifier().value()).isEqualTo("a***@example.com");
        assertThat(r.values().get("c1")).isEqualTo(new AudienceViews.Cell("***", true));
        assertThat(r.values().get("c2")).isEqualTo(new AudienceViews.Cell(new BigDecimal("200"), false));
    }

    @Test
    void canceledStatementBecomes503_otherFailuresPassThrough() {
        when(store.count(anyString(), anyString(), any()))
                .thenThrow(new DataAccessResourceFailureException(
                        "canceled", new SQLException("canceling statement", "57014")))
                .thenThrow(new DataAccessResourceFailureException("down", new SQLException("down", "08006")))
                .thenReturn(new AudienceStore.Counts(1, 1, 0));
        Definition d = definition(attr("phone", "IS_NULL", null));

        assertThatThrownBy(() -> queries.estimate(d, Map.of(), NOW))
                .isInstanceOfSatisfying(ApiException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.AUDIENCE_QUERY_TIMEOUT));
        assertThatThrownBy(() -> queries.estimate(d, Map.of(), NOW))
                .isInstanceOf(DataAccessResourceFailureException.class);
        // 名額有放回去
        assertThat(queries.estimate(d, Map.of(), NOW).count()).isEqualTo(1);
    }

    @Test
    void estimatesUseTheLongLimit_limitedKeepsTheShortOne() {
        when(store.count(anyString(), anyString(), anyMap())).thenReturn(new AudienceStore.Counts(0, 0, 0));
        when(store.sample(anyString(), anyMap(), anyMap(), anyInt())).thenReturn(List.of());
        Definition d = definition(attr("phone", "IS_NULL", null));

        queries.estimate(d, Map.of(), NOW);
        queries.sample(d, Map.of(), NOW);
        queries.estimating(() -> null);
        verify(store, times(3)).limitStatementTime(Duration.ofSeconds(7));

        queries.limited(() -> null);
        verify(store).limitStatementTime(Duration.ofSeconds(1));
    }

    /** 排隊等的是短上限：名額占滿時不可讓人等到長上限才回 503。 */
    @Test
    void estimatingWaitsForAPermitOnlyUpToTheShortLimit() throws Exception {
        AudienceQueries one = queries(new AudienceProperties("PT0.2S", "1", "PT30S"));
        CountDownLatch holding = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            pool.submit(() -> one.estimating(() -> {
                holding.countDown();
                await(release);
                return null;
            }));
            assertThat(holding.await(10, TimeUnit.SECONDS)).isTrue();

            Future<Object> queued = pool.submit(() -> one.estimating(() -> null));

            // 5 秒遠早於長上限；排隊改用長上限時這裡會是 TimeoutException
            assertThatThrownBy(() -> queued.get(5, TimeUnit.SECONDS))
                    .isInstanceOf(ExecutionException.class)
                    .cause()
                    .isInstanceOfSatisfying(ApiException.class,
                            e -> assertThat(e.code()).isEqualTo(ErrorCode.AUDIENCE_QUERY_TIMEOUT));
        } finally {
            release.countDown();
            pool.shutdownNow();
        }
    }

    private static void await(CountDownLatch latch) {
        try {
            latch.await(60, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    @Test
    void estimateTimeoutNeedsAUnitAndAPositiveValue() {
        assertThat(new AudienceProperties(null, null, "45s").estimate()).isEqualTo(Duration.ofSeconds(45));
        // 不跟短上限比大小
        assertThat(new AudienceProperties("PT20S", null, "PT7S").estimate()).isEqualTo(Duration.ofSeconds(7));
        for (String bad : new String[] {"0", "45", "45000", "-1", "PT0S", "-PT5S", "abc", "P30D"}) {
            assertThatThrownBy(() -> new AudienceProperties(null, null, bad))
                    .as(bad)
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("CDP_AUDIENCE_ESTIMATE_TIMEOUT");
        }
    }

    @Test
    void emptySettingsMeanDefaults() {
        AudienceProperties defaults = new AudienceProperties("", " ", "  ");
        assertThat(defaults.timeout().toSeconds()).isEqualTo(10);
        assertThat(defaults.concurrency()).isEqualTo(4);
        assertThat(defaults.estimate().toSeconds()).isEqualTo(45);
        for (String[] bad : new String[][] {{"abc", "1"}, {"PT0S", "1"}, {"PT1S", "0"}, {"PT1S", "x"}}) {
            assertThatThrownBy(() -> new AudienceProperties(bad[0], bad[1], null))
                    .isInstanceOf(IllegalArgumentException.class);
        }
    }
}
