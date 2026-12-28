package com.cdp.engine.runtime;

import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.suppression.Suppressions;

/**
 * 推進器的封鎖查詢。用 savepoint 包住（同 {@code AudienceMembership.isPinnedMember}）：查詢失敗只回滾自己，呼叫端的
 * 交易還能記下節點失敗。例外照樣往外丟，不可當成沒封鎖。
 */
@Component
public class SuppressionLookup {

    private final Suppressions suppressions;
    private final TransactionTemplate nested;

    public SuppressionLookup(Suppressions suppressions, PlatformTransactionManager transactions) {
        this.suppressions = suppressions;
        this.nested = new TransactionTemplate(transactions);
        this.nested.setPropagationBehavior(TransactionDefinition.PROPAGATION_NESTED);
    }

    public boolean isSuppressed(String profileId) {
        return nested.execute(status -> suppressions.isSuppressed(profileId));
    }
}
