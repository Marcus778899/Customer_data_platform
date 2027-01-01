package com.cdp.audience;

import java.math.BigDecimal;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.field.DataType;
import com.cdp.field.EventDefinition;
import com.cdp.field.FieldDefinition;
import com.cdp.field.FieldStore;
import com.cdp.field.Sensitivity;
import com.cdp.profile.IdentifierType;
import com.cdp.profile.IdentifierView;
import com.cdp.query.PiiMasker;

import tools.jackson.databind.json.JsonMapper;

/**
 * 人數與樣本（audience.md §2、設計做法 #3）：同時執行數有上限，先拿到名額才佔資料庫連線；每次查詢在唯讀交易
 * 設 statement_timeout。排隊上限是 CDP_AUDIENCE_QUERY_TIMEOUT，單次查詢的上限分長短兩種，名額共用同一組。
 * 排隊或查詢逾時回 503。不記條件的值。
 */
@Component
public class AudienceQueries {

    static final int SAMPLE_SIZE = 20;
    private static final String QUERY_CANCELED = "57014";

    private final AudienceStore store;
    private final AudienceSqlCompiler compiler;
    private final FieldStore fields;
    private final PiiMasker masker;
    private final AudienceProperties properties;
    private final JsonMapper json;
    private final TransactionTemplate readOnly;
    private final Semaphore permits;

    public AudienceQueries(
            AudienceStore store,
            AudienceSqlCompiler compiler,
            FieldStore fields,
            PiiMasker masker,
            AudienceProperties properties,
            JsonMapper json,
            PlatformTransactionManager transactions) {
        this.store = store;
        this.compiler = compiler;
        this.fields = fields;
        this.masker = masker;
        this.properties = properties;
        this.json = json;
        this.readOnly = new TransactionTemplate(transactions);
        this.readOnly.setReadOnly(true);
        this.permits = new Semaphore(properties.concurrency(), true);
    }

    public AudienceViews.Estimate estimate(Definition definition, Map<String, Integer> pins, Instant now) {
        return estimate(definition, pins, now, null);
    }

    /** alsoExcluded 非 null 時，符合它的人（profile 別名 p）也算排除。 */
    AudienceViews.Estimate estimate(
            Definition definition, Map<String, Integer> pins, Instant now, SqlFragment alsoExcluded) {
        AudienceSqlCompiler.Compilation c = compiler.compilation(pins, now);
        String tree = c.tree(definition);
        String excluded = alsoExcluded == null
                ? c.excluded(definition)
                : "(" + c.excluded(definition) + " or " + alsoExcluded.sql() + ")";
        Map<String, Object> params = new LinkedHashMap<>(c.params);
        if (alsoExcluded != null) {
            params.putAll(alsoExcluded.params());
        }
        AudienceStore.Counts counts = estimating(() -> store.count(tree, excluded, params));
        return new AudienceViews.Estimate(
                counts.matched() - counts.excluded(), counts.matched(), counts.excluded(), counts.total(), now);
    }

    public AudienceViews.Sample sample(Definition definition, Map<String, Integer> pins, Instant now) {
        AudienceSqlCompiler.Compilation c = compiler.compilation(pins, now);
        List<Source> sources = new ArrayList<>();
        columns(c, definition.tree(), "definition.tree", new HashSet<>(), sources);
        Map<String, String> expressions = new LinkedHashMap<>();
        for (Source s : sources) {
            if (s.behavior() != null) {
                expressions.put(s.column().key(), c.value(s.behavior()));
            }
        }
        String member = c.member(definition);
        List<Map<String, Object>> rows =
                estimating(() -> store.sample(member, expressions, c.params, SAMPLE_SIZE));
        return new AudienceViews.Sample(
                rows.stream().map(r -> row(r, sources)).toList(),
                sources.stream().map(Source::column).toList(),
                now);
    }

    /**
     * 固定版本的受眾成員 SQL。pins 要含這個受眾與它間接引用的全部版本，缺任何一個就丟
     * {@link MissingAudienceVersionException}（不退回最新版）。
     */
    public SqlFragment pinnedMemberSql(String segmentId, Map<String, Integer> pins, Instant now) {
        Integer version = pins.get(segmentId);
        String stored = version == null ? null : store.definition(segmentId, version).orElse(null);
        if (stored == null) {
            throw new MissingAudienceVersionException(segmentId);
        }
        return compiler.pinnedMemberSql(DefinitionParser.parse(json.readTree(stored)).definition(), pins, now);
    }

    /** 一個樣本欄：attribute 非 null 取屬性原值，否則取 behavior 的彙總式。 */
    private record Source(
            AudienceViews.Column column, String attribute, Definition.Behavior behavior, boolean masked) {}

    /** audience.md §2「為什麼符合」：依條件樹順序；用到高度敏感欄位的整欄不列。 */
    private void columns(
            AudienceSqlCompiler.Compilation c,
            Definition.Node node,
            String path,
            Set<String> seen,
            List<Source> out) {
        if (node instanceof Definition.Group g) {
            for (int i = 0; i < g.children().size(); i++) {
                columns(c, g.children().get(i), path + ".children[" + i + "]", seen, out);
            }
        } else if (node instanceof Definition.Attribute a) {
            Optional<FieldDefinition> field = c.field(null, a.field());
            if (field.isPresent()
                    && field.get().sensitivity() != Sensitivity.RESTRICTED
                    && seen.add(a.field())) {
                FieldDefinition f = field.get();
                out.add(new Source(
                        new AudienceViews.Column(
                                "c" + (out.size() + 1), path, "ATTRIBUTE",
                                f.displayName() == null ? f.key() : f.displayName(), f.dataType().name()),
                        a.field(), null, f.sensitivity() == Sensitivity.PII));
            }
        } else if (node instanceof Definition.Behavior b
                && !b.occurrence().equals("ANY")
                && !b.occurrence().equals("NEVER")
                && !usesRestricted(c, b)) {
            boolean time = b.occurrence().endsWith("_OCCURRED");
            String label = fields.findEvent(b.event())
                    .map(EventDefinition::displayName)
                    .orElse(b.event());
            boolean masked = b.aggregation() != null
                    && property(c, b.event(), b.aggregation().field()) == Sensitivity.PII;
            out.add(new Source(
                    new AudienceViews.Column(
                            "c" + (out.size() + 1), path, "BEHAVIOR", label,
                            (time ? DataType.DATETIME : DataType.NUMBER).name()),
                    null, b, masked));
        }
    }

    private static boolean usesRestricted(AudienceSqlCompiler.Compilation c, Definition.Behavior b) {
        if (b.aggregation() != null
                && property(c, b.event(), b.aggregation().field()) == Sensitivity.RESTRICTED) {
            return true;
        }
        if (b.window() != null
                && b.window().anchorField() != null
                && c.field(null, b.window().anchorField())
                        .map(f -> f.sensitivity() == Sensitivity.RESTRICTED)
                        .orElse(false)) {
            return true;
        }
        return b.filter() != null && filterUsesRestricted(c, b.event(), b.filter());
    }

    private static boolean filterUsesRestricted(
            AudienceSqlCompiler.Compilation c, String event, Definition.Node node) {
        if (node instanceof Definition.Group g) {
            return g.children().stream().anyMatch(x -> filterUsesRestricted(c, event, x));
        }
        return node instanceof Definition.Attribute a && property(c, event, a.field()) == Sensitivity.RESTRICTED;
    }

    private static Sensitivity property(AudienceSqlCompiler.Compilation c, String event, String ref) {
        return c.field(event, ref.substring("properties.".length()))
                .map(FieldDefinition::sensitivity)
                .orElse(Sensitivity.RESTRICTED);
    }

    @SuppressWarnings("unchecked")
    private AudienceViews.Row row(Map<String, Object> raw, List<Source> sources) {
        Map<String, Object> attributes = json.readValue((String) raw.get("attributes"), Map.class);
        Map<String, AudienceViews.Cell> values = new LinkedHashMap<>();
        for (Source s : sources) {
            Object value = s.attribute() != null
                    ? attributes.get(s.attribute())
                    : plain(raw.get(s.column().key()));
            values.put(
                    s.column().key(),
                    value != null && s.masked()
                            ? new AudienceViews.Cell(masker.maskSensitive(value), true)
                            : new AudienceViews.Cell(value, false));
        }
        IdentifierView identifier = raw.get("id_type") == null
                ? null
                : masker.maskIdentifierView(new IdentifierView(
                        IdentifierType.valueOf((String) raw.get("id_type")), (String) raw.get("id_value"), false));
        String name = attributes.get("name") instanceof String s ? masker.maskName(s) : null;
        return new AudienceViews.Row((String) raw.get("profile_id"), name, identifier, values);
    }

    /** 避免 200.000000 或 4E+2 這類寫法。 */
    private static Object plain(Object value) {
        if (value instanceof BigDecimal n) {
            BigDecimal stripped = n.stripTrailingZeros();
            return stripped.scale() < 0 ? stripped.setScale(0) : stripped;
        }
        return value;
    }

    /** 唯讀試算（人數、樣本、送審前人數、匯出預覽）：單次查詢以 CDP_AUDIENCE_ESTIMATE_TIMEOUT 為限。 */
    public <T> T estimating(Supplier<T> query) {
        return run(properties.estimate(), query);
    }

    /** 匯出單筆的「之後被封鎖幾人」：單次查詢也以 CDP_AUDIENCE_QUERY_TIMEOUT 為限（export.md §3）。 */
    public <T> T limited(Supplier<T> query) {
        return run(properties.timeout(), query);
    }

    /** 名額只有一組，排隊一律以 CDP_AUDIENCE_QUERY_TIMEOUT 為限。 */
    private <T> T run(Duration statementTimeout, Supplier<T> query) {
        boolean acquired;
        try {
            acquired = permits.tryAcquire(properties.timeout().toMillis(), TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw timedOut();
        }
        if (!acquired) {
            throw timedOut();
        }
        try {
            return readOnly.execute(status -> {
                store.limitStatementTime(statementTimeout);
                return query.get();
            });
        } catch (DataAccessException e) {
            if (canceled(e)) {
                throw timedOut();
            }
            throw e;
        } finally {
            permits.release();
        }
    }

    /** statement_timeout 取消的查詢（SQLSTATE 57014）。 */
    public static boolean canceled(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof SQLException sql && QUERY_CANCELED.equals(sql.getSQLState())) {
                return true;
            }
        }
        return false;
    }

    private static ApiException timedOut() {
        return new ApiException(ErrorCode.AUDIENCE_QUERY_TIMEOUT, "查詢時間過長，請稍後再試或簡化條件。");
    }
}
