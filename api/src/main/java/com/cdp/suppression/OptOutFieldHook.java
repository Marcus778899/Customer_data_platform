package com.cdp.suppression;

import java.time.Clock;
import java.time.temporal.ChronoUnit;
import java.util.List;

import org.springframework.stereotype.Component;

import com.cdp.common.IdGenerator;
import com.cdp.profile.ProfileAttributeHook;

/** 退訂欄位（suppression.md §5）：屬性變成退訂值時，在客戶寫入的同一交易加 FIELD 封鎖。 */
@Component
public class OptOutFieldHook implements ProfileAttributeHook {

    private final SuppressionStore store;
    private final IdGenerator ids;
    private final Clock clock;

    public OptOutFieldHook(SuppressionStore store, IdGenerator ids, Clock clock) {
        this.store = store;
        this.ids = ids;
        this.clock = clock;
    }

    @Override
    public void afterAttributesChanged(String profileId, String before, String after) {
        for (String ruleId : store.triggeredRules(profileId, before, after)) {
            store.insertFieldSuppressions(
                    ruleId,
                    List.of(new SuppressionStore.FieldRow(ids.newId(), profileId)),
                    null,
                    clock.instant().truncatedTo(ChronoUnit.MICROS));
        }
    }
}
