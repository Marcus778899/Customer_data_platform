package com.cdp.suppression;

import org.springframework.stereotype.Component;

/** 發送與匯出用的封鎖判斷；每次查當下的資料。 */
@Component
public class Suppressions {

    private final SuppressionStore store;

    public Suppressions(SuppressionStore store) {
        this.store = store;
    }

    public boolean isSuppressed(String profileId) {
        return store.isSuppressed(profileId);
    }

    public boolean isEnrollmentSuppressed(String enrollmentId) {
        return store.isEnrollmentSuppressed(enrollmentId);
    }
}
