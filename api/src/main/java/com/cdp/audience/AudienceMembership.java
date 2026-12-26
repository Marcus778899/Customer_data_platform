package com.cdp.audience;

import java.time.Instant;
import java.util.Map;

import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;

import tools.jackson.databind.json.JsonMapper;

/**
 * 單人判斷（docs/design/audience.md「介面」）：與人數、樣本用同一段 memberSql。旅程走 {@link #isPinnedMember}，缺固定版本就失敗。
 *
 * <p>旅程的查詢有逾時（CDP_AUDIENCE_QUERY_TIMEOUT）。用 savepoint 包住：逾時只回滾自己，呼叫端的交易（事件派發、推進）還能繼續。
 */
@Component
public class AudienceMembership {

    private final AudienceStore store;
    private final AudienceSqlCompiler compiler;
    private final AudienceProperties properties;
    private final JsonMapper json;
    private final TransactionTemplate nested;

    public AudienceMembership(
            AudienceStore store,
            AudienceSqlCompiler compiler,
            AudienceProperties properties,
            JsonMapper json,
            PlatformTransactionManager transactions) {
        this.store = store;
        this.compiler = compiler;
        this.properties = properties;
        this.json = json;
        this.nested = new TransactionTemplate(transactions);
        this.nested.setPropagationBehavior(TransactionDefinition.PROPAGATION_NESTED);
    }

    /** version 為 null 時用 pins 指定的版本，再沒有就用最新。 */
    public boolean isMember(
            String segmentId, Integer version, Map<String, Integer> pins, String profileId, Instant now) {
        String stored = store.definition(segmentId, version != null ? version : pins.get(segmentId))
                .orElseThrow(() -> new ApiException(ErrorCode.AUDIENCE_NOT_FOUND, "找不到這個受眾。"));
        Definition definition = DefinitionParser.parse(json.readTree(stored)).definition();
        return store.matches(compiler.memberSql(definition, pins, now), profileId);
    }

    /**
     * 旅程用：一定要有固定版本，且查詢有逾時。
     *
     * @throws MissingAudienceVersionException pins 缺這個受眾或它間接引用的受眾
     * @throws org.springframework.dao.DataAccessException 查詢失敗或逾時
     */
    public boolean isPinnedMember(String segmentId, Map<String, Integer> pins, String profileId, Instant now) {
        return nested.execute(status -> {
            // SET LOCAL 在 savepoint 釋放後仍留在外層交易，查完要還原（逾時則隨 savepoint 回滾）
            String previous = store.statementTimeout();
            store.limitStatementTime(properties.timeout());
            Integer version = pins.get(segmentId);
            String stored = version == null
                    ? null
                    : store.definition(segmentId, version).orElse(null);
            if (stored == null) {
                throw new MissingAudienceVersionException(segmentId);
            }
            Definition definition = DefinitionParser.parse(json.readTree(stored)).definition();
            boolean member = store.matches(compiler.pinnedMemberSql(definition, pins, now), profileId);
            store.restoreStatementTimeout(previous);
            return member;
        });
    }
}
