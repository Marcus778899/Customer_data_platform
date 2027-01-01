package com.cdp.audience;

import static com.cdp.audience.AudienceFixtures.JSON;
import static com.cdp.audience.AudienceFixtures.NOW;
import static com.cdp.audience.AudienceFixtures.attr;
import static com.cdp.audience.AudienceFixtures.definition;
import static com.cdp.audience.AudienceFixtures.definitionJson;
import static com.cdp.audience.AudienceFixtures.field;
import static com.cdp.audience.AudienceFixtures.given;
import static com.cdp.audience.AudienceFixtures.givenEvent;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import javax.sql.DataSource;

import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;

import com.cdp.common.web.PlatformProperties;
import com.cdp.field.DataType;
import com.cdp.field.DefinitionStatus;
import com.cdp.field.FieldStore;
import com.cdp.field.Sensitivity;
import com.cdp.persistence.JdbcAudienceStore;
import com.cdp.query.MaskingProperties;
import com.cdp.query.PiiMasker;

/** 上限內最大的 ARRAY 定義，實際送進 prepareStatement 的佔位符不超過協定上限（65535）。 */
class AudiencePlaceholderLimitTest {

    private static final int PROTOCOL_LIMIT = 65535;

    private final List<String> prepared = new ArrayList<>();
    private final FieldStore fields = mock(FieldStore.class);
    private final AudienceStore references = mock(AudienceStore.class);
    private final AudienceSqlCompiler compiler =
            new AudienceSqlCompiler(references, fields, new PlatformProperties(null), JSON);

    private JdbcAudienceStore store() throws SQLException {
        DataSource dataSource = mock(DataSource.class);
        Connection connection = mock(Connection.class);
        PreparedStatement statement = mock(PreparedStatement.class);
        when(dataSource.getConnection()).thenReturn(connection);
        when(connection.prepareStatement(anyString())).thenAnswer(inv -> {
            prepared.add(inv.getArgument(0));
            return statement;
        });
        when(statement.executeQuery()).thenReturn(mock(ResultSet.class));
        JdbcAudienceStore store = Mockito.spy(new JdbcAudienceStore(JdbcClient.create(dataSource), JSON));
        Mockito.doNothing().when(store).limitStatementTime(Mockito.any(Duration.class));
        return store;
    }

    private static int placeholders(String sql) {
        // 正規式字面值裡的 ? 不是佔位符
        return (int) sql.replaceAll("'[^']*'", "").chars().filter(c -> c == '?').count();
    }

    private static String and(List<String> children) {
        return "{'op':'AND','children':[" + String.join(",", children) + "]}";
    }

    @Test
    void estimateSampleAndMembershipStayUnderTheProtocolLimit() throws SQLException {
        String values = IntStream.range(0, 100)
                .mapToObj(i -> "'" + i + "'")
                .collect(Collectors.joining(",", "[", "]"));
        given(fields, field(null, "tags", DataType.ARRAY, Sensitivity.PUBLIC, DefinitionStatus.ACTIVE));
        given(fields, field("buy", "items", DataType.ARRAY, Sensitivity.PUBLIC, DefinitionStatus.ACTIVE));
        givenEvent(fields, "buy", DefinitionStatus.ACTIVE);
        String referenced = and(Collections.nCopies(50, attr("tags", "CONTAINS_ANY", values)));
        when(references.definition("B", null)).thenReturn(Optional.of(definitionJson(referenced)));
        Definition worst = definition(
                and(List.of("{'type':'behavior','event':'buy','occurrence':'COUNT','operator':'GTE','value':1,"
                        + "'event_filter':"
                        + and(Collections.nCopies(49, attr("properties.items", "CONTAINS_ANY", values))) + "}")),
                "B", "B", "B");

        JdbcAudienceStore store = store();
        AudienceQueries queries = new AudienceQueries(
                store,
                compiler,
                fields,
                new PiiMasker(new MaskingProperties(Set.of())),
                new AudienceProperties("PT1S", "1", null),
                JSON,
                mock(PlatformTransactionManager.class));

        // 假的 ResultSet 沒有資料列，只看送出去的 SQL
        catchThrowable(() -> queries.estimate(worst, Map.of(), NOW));
        catchThrowable(() -> queries.sample(worst, Map.of(), NOW));
        catchThrowable(() -> store.matches(compiler.memberSql(worst, Map.of(), NOW), "P1"));

        assertThat(prepared).hasSize(3);
        assertThat(prepared).allSatisfy(sql -> assertThat(placeholders(sql)).isBetween(1, PROTOCOL_LIMIT));
    }
}
