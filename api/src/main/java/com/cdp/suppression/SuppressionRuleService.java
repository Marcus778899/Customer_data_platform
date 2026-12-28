package com.cdp.suppression;

import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.List;
import java.util.function.Supplier;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.audience.AudienceProperties;
import com.cdp.common.IdGenerator;
import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.field.DataType;
import com.cdp.field.DefinitionStatus;
import com.cdp.field.FieldDefinition;
import com.cdp.field.FieldScope;
import com.cdp.field.FieldStore;

import tools.jackson.databind.JsonNode;

/** suppression.md §5 退訂欄位、§6 整批解除。鎖的順序照 spec 07「V20」：欄位列 → 客戶寫入獨占鎖。 */
@Service
public class SuppressionRuleService {

    static final int MAX_ACTIVE_RULES = 10;
    static final int MAX_MATCH_VALUES = 20;
    private static final String QUERY_CANCELED = "57014";
    private static final Logger log = LoggerFactory.getLogger(SuppressionRuleService.class);

    private final SuppressionStore store;
    private final FieldStore fields;
    private final AudienceProperties properties;
    private final TransactionTemplate tx;
    private final IdGenerator ids;
    private final Clock clock;

    public SuppressionRuleService(
            SuppressionStore store,
            FieldStore fields,
            AudienceProperties properties,
            TransactionTemplate tx,
            IdGenerator ids,
            Clock clock) {
        this.store = store;
        this.fields = fields;
        this.properties = properties;
        this.tx = tx;
        this.ids = ids;
        this.clock = clock;
    }

    /** values 為 null = 只要有值就算。 */
    private record Request(String fieldId, List<String> values) {}

    public SuppressionViews.RuleList list(String status) {
        return new SuppressionViews.RuleList(store.rules(
                status == null ? RuleStatus.ACTIVE : SuppressionInputs.parseEnum(RuleStatus.class, status, "status")));
    }

    public SuppressionViews.RulePreview preview(JsonNode body) {
        Request request = parse(body);
        return limited(() -> {
            FieldDefinition field = fields.findById(request.fieldId()).orElseThrow(SuppressionRuleService::noField);
            List<String> values = check(field, request.values());
            requireNoActiveRule(field);
            Instant asOf = now();
            SuppressionStore.PreviewCounts counts = store.preview(field.key(), values);
            return new SuppressionViews.RulePreview(
                    counts.matched(), counts.alreadySuppressed(), counts.withValue(), asOf);
        });
    }

    public SuppressionViews.Rule create(JsonNode body, String actorId) {
        Request request = parse(body);
        SuppressionViews.Rule rule = limited(() -> {
            // 先鎖欄位列：跟改型別、停用排隊
            FieldDefinition field = fields.lockById(request.fieldId()).orElseThrow(SuppressionRuleService::noField);
            List<String> values = check(field, request.values());
            requireNoActiveRule(field);
            // 再擋住客戶寫入：之後讀到的客戶資料不會漏掉寫到一半的
            store.lockCustomerWrites();
            if (store.countActiveRules() >= MAX_ACTIVE_RULES) {
                throw SuppressionInputs.invalid("field_id", "退訂欄位最多 10 個");
            }
            String ruleId = ids.newId();
            Instant now = now();
            store.insertRule(ruleId, field.fieldId(), field.key(), values, actorId, now);
            List<SuppressionStore.FieldRow> rows = store.matchingProfiles(field.key(), values).stream()
                    .map(profileId -> new SuppressionStore.FieldRow(ids.newId(), profileId))
                    .toList();
            store.insertFieldSuppressions(ruleId, rows, actorId, now);
            return find(ruleId);
        });
        log.info("suppression_rule_create rule_id={} blocked={}", rule.ruleId(), rule.activeCount());
        return rule;
    }

    @Transactional
    public SuppressionViews.Rule remove(String ruleId, String actorId) {
        find(ruleId);
        if (!store.removeRule(ruleId, actorId, now())) {
            throw new ApiException(ErrorCode.SUPPRESSION_RULE_REMOVED, "這個退訂欄位已經移除。");
        }
        log.info("suppression_rule_remove rule_id={}", ruleId);
        return find(ruleId);
    }

    @Transactional
    public SuppressionViews.RuleLifted lift(String ruleId, JsonNode body, String actorId) {
        String reason = SuppressionInputs.reason(body);
        if (find(ruleId).status() == RuleStatus.ACTIVE) {
            throw new ApiException(ErrorCode.SUPPRESSION_RULE_ACTIVE, "請先移除退訂欄位的指定，再解除它加入的封鎖。");
        }
        int lifted = store.liftRule(ruleId, actorId, now(), reason);
        if (lifted == 0) {
            throw new ApiException(ErrorCode.SUPPRESSION_LIFTED, "這個退訂欄位沒有可解除的封鎖。");
        }
        log.info("suppression_rule_lift rule_id={} lifted={}", ruleId, lifted);
        return new SuppressionViews.RuleLifted(lifted, find(ruleId));
    }

    /** 計算逾時（沿用 CDP_AUDIENCE_QUERY_TIMEOUT）→ 整筆不生效、503。 */
    private <T> T limited(Supplier<T> work) {
        try {
            return tx.execute(status -> {
                store.limitStatementTime(properties.timeout());
                return work.get();
            });
        } catch (DataAccessException e) {
            for (Throwable t = e; t != null; t = t.getCause()) {
                if (t instanceof SQLException sql && QUERY_CANCELED.equals(sql.getSQLState())) {
                    throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE, "計算時間過長，沒有做任何變更，請稍後再試。");
                }
            }
            throw e;
        }
    }

    private SuppressionViews.Rule find(String ruleId) {
        if (!SuppressionInputs.hasNul(ruleId)) {
            var found = store.findRule(ruleId);
            if (found.isPresent()) {
                return found.get();
            }
        }
        throw new ApiException(ErrorCode.SUPPRESSION_RULE_NOT_FOUND, "找不到這個退訂欄位。");
    }

    private void requireNoActiveRule(FieldDefinition field) {
        if (store.hasActiveRule(field.fieldId())) {
            throw new ApiException(ErrorCode.SUPPRESSION_RULE_EXISTS, "這個欄位已經是退訂欄位。");
        }
    }

    private static Request parse(JsonNode body) {
        SuppressionInputs.requireObject(body);
        JsonNode fieldId = body.get("field_id");
        if (fieldId == null || !fieldId.isString() || SuppressionInputs.hasNul(fieldId.asString())) {
            throw SuppressionInputs.invalid("field_id", "必填");
        }
        JsonNode values = body.get("values");
        if (values == null || !(values.isNull() || values.isArray())) {
            throw SuppressionInputs.invalid("values", "必填，須為字串陣列或 null");
        }
        return new Request(
                fieldId.asString(), values.isNull() ? null : SuppressionInputs.strings(values, "values"));
    }

    /** 依欄位型別檢查，回傳去前後空白後的值。 */
    private static List<String> check(FieldDefinition field, List<String> raw) {
        if (field.status() != DefinitionStatus.ACTIVE || field.scope() != FieldScope.PROFILE) {
            throw SuppressionInputs.invalid("field_id", "須為啟用中的客戶屬性");
        }
        DataType type = field.dataType();
        if (type == DataType.ARRAY) {
            throw SuppressionInputs.invalid("field_id", "清單型別的欄位不能指定");
        }
        List<String> values = raw == null ? null : raw.stream().map(String::strip).toList();
        boolean valid = switch (type) {
            case BOOLEAN -> values != null && (values.equals(List.of("true")) || values.equals(List.of("false")));
            case DATE, DATETIME -> values == null;
            default -> values == null
                    || (!values.isEmpty()
                            && values.size() <= MAX_MATCH_VALUES
                            && new HashSet<>(values).size() == values.size()
                            && values.stream().allMatch(v -> !v.isEmpty()
                                    && SuppressionInputs.length(v) <= SuppressionInputs.MAX_TEXT
                                    && !SuppressionInputs.hasNul(v)));
        };
        if (!valid) {
            throw SuppressionInputs.invalid("values", "不符合這個欄位型別的退訂值規則");
        }
        return values;
    }

    private static ApiException noField() {
        return new ApiException(ErrorCode.FIELD_NOT_FOUND, "找不到這個欄位。");
    }

    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
