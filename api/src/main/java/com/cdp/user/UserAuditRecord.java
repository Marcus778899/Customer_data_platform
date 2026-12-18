package com.cdp.user;

import java.time.Instant;

/** 要寫入的稽核紀錄；actorId 為 null = 管理金鑰。不含 email、密碼與雜湊。 */
public record UserAuditRecord(
        String auditId,
        Instant at,
        UserAuditAction action,
        String userId,
        String actorId,
        String oldValue,
        String newValue) {}
