package com.cdp.landing;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.SortedSet;

import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.common.IdGenerator;
import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.common.web.FieldError;
import com.cdp.landing.LandingStore.ProfileUpsertRow;
import com.cdp.profile.IdentifierNormalizer;
import com.cdp.profile.IdentifierType;
import com.cdp.profile.ProfileWriteRequest;
import com.cdp.profile.ProfileWriter;

import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 客戶列吸收（landing.md §1、§4 #1～#3；設計做法 #5）：驗證 → 正規化 → 認人（0 位建新客戶、1 位合併、2 位以上
 * CONFLICT）→ 經 {@link ProfileWriter#upsert} 寫入。寫入包在 NESTED 交易（savepoint）：失敗只回滾客戶寫入，呼叫端
 * （importer 的每列交易）仍能把狀態寫回該列。屬性與識別碼的規則只在 ProfileWriter 一處。
 */
@Component
public class ProfileUpsertProcessor {

    static final int MAX_IDENTIFIERS = 20;
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {};

    private final JsonMapper json;
    private final IdentifierNormalizer normalizer;
    private final ProfileResolver resolver;
    private final ProfileWriter writer;
    private final IdGenerator ids;
    private final TransactionTemplate nested;

    public ProfileUpsertProcessor(
            JsonMapper json,
            IdentifierNormalizer normalizer,
            ProfileResolver resolver,
            ProfileWriter writer,
            IdGenerator ids,
            PlatformTransactionManager transactionManager) {
        this.json = json;
        this.normalizer = normalizer;
        this.resolver = resolver;
        this.writer = writer;
        this.ids = ids;
        this.nested = new TransactionTemplate(transactionManager);
        this.nested.setPropagationBehavior(TransactionDefinition.PROPAGATION_NESTED);
    }

    /** 回傳終態結果；非預期錯誤（資料庫等）直接丟出，由 importer 回滾該列並記一次失敗。{@code now} 保留給與事件列一致的簽章。 */
    public LandingOutcome process(ProfileUpsertRow row, Instant now) {
        List<FieldError> errors = new ArrayList<>();
        List<LandingIdentifier> identifiers = parseIdentifiers(row.identifiers(), errors);
        Map<String, Object> attributes = parseAttributes(row.attributes(), errors);
        if (!errors.isEmpty()) {
            return LandingOutcome.rejected(errors);
        }
        ProfileWriteRequest request = request(identifiers, attributes);
        // 第二輪：寫入時才撞到識別碼衝突，多半是他人同時建立或認領，重新認人一次再判斷
        for (int attempt = 0; ; attempt++) {
            SortedSet<String> owners = resolver.owners(identifiers);
            if (owners.size() > 1) {
                return LandingOutcome.conflict();
            }
            String profileId = owners.isEmpty() ? ids.newId() : owners.first();
            try {
                nested.executeWithoutResult(status -> writer.upsert(profileId, request));
                return LandingOutcome.applied(profileId);
            } catch (ApiException e) {
                if (e.code() == ErrorCode.VALIDATION_FAILED) {
                    return LandingOutcome.rejected(fieldErrors(e));
                }
                if (e.code() != ErrorCode.IDENTIFIER_CONFLICT) {
                    throw e;
                }
                if (attempt > 0) {
                    return LandingOutcome.conflict();
                }
            }
        }
    }

    private static ProfileWriteRequest request(
            List<LandingIdentifier> identifiers, Map<String, Object> attributes) {
        List<ProfileWriteRequest.IdentifierInput> inputs = new ArrayList<>();
        for (LandingIdentifier identifier : identifiers) {
            inputs.add(
                    new ProfileWriteRequest.IdentifierInput(identifier.type().name(), identifier.value()));
        }
        return new ProfileWriteRequest(attributes, inputs);
    }

    private static List<FieldError> fieldErrors(ApiException e) {
        List<FieldError> out = new ArrayList<>();
        for (Object error : e.errors()) {
            if (error instanceof FieldError fieldError) {
                out.add(fieldError);
            }
        }
        if (out.isEmpty()) {
            out.add(new FieldError("attributes", "內容不合規定"));
        }
        return out;
    }

    /** 解析並正規化識別碼（欄位路徑用契約的 identifiers[i]）；事件列吸收共用。 */
    List<LandingIdentifier> parseIdentifiers(String raw, List<FieldError> errors) {
        JsonNode node = readTree(raw);
        if (node == null || !node.isArray()) {
            errors.add(new FieldError("identifiers", "須為陣列"));
            return List.of();
        }
        if (node.size() < 1 || node.size() > MAX_IDENTIFIERS) {
            errors.add(new FieldError("identifiers", "須有 1 到 " + MAX_IDENTIFIERS + " 個識別碼"));
            return List.of();
        }
        Set<LandingIdentifier> out = new LinkedHashSet<>();
        for (int i = 0; i < node.size(); i++) {
            JsonNode item = node.get(i);
            String field = "identifiers[" + i + "]";
            IdentifierType type = item.isObject() ? type(item.path("type")) : null;
            if (type == null) {
                errors.add(
                        new FieldError(
                                field + ".type", "須為 EMAIL、PHONE、MEMBER_ID、LINE_USER_ID、DEVICE_ID 之一"));
                continue;
            }
            JsonNode value = item.path("value");
            String normalized =
                    value.isString() ? normalizer.normalize(type, value.stringValue()).orElse(null) : null;
            if (normalized == null) {
                errors.add(new FieldError(field + ".value", "格式不正確"));
                continue;
            }
            out.add(new LandingIdentifier(type, normalized));
        }
        return List.copyOf(out);
    }

    private Map<String, Object> parseAttributes(String raw, List<FieldError> errors) {
        JsonNode node = raw == null ? null : readTree(raw);
        if (node == null || node.isNull()) {
            return null;
        }
        if (!node.isObject()) {
            errors.add(new FieldError("attributes", "須為物件"));
            return null;
        }
        return json.readValue(raw, MAP);
    }

    private JsonNode readTree(String raw) {
        try {
            return raw == null ? null : json.readTree(raw);
        } catch (JacksonException e) {
            return null;
        }
    }

    private static IdentifierType type(JsonNode node) {
        if (!node.isString()) {
            return null;
        }
        try {
            return IdentifierType.valueOf(node.stringValue());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
