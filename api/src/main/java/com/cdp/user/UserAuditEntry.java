package com.cdp.user;

import java.time.Instant;

import com.cdp.journey.UserRef;

/** auth.md §4.1 的 {@code UserAudit}；actor 為 null = 管理金鑰。 */
public record UserAuditEntry(
        String auditId,
        Instant at,
        UserAuditAction action,
        UserRef user,
        UserRef actor,
        String oldValue,
        String newValue) {}
