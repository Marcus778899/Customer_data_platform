package com.cdp.user;

/** auth.md §4.1 的四種帳號稽核動作。 */
public enum UserAuditAction {
    USER_CREATED,
    ROLE_CHANGED,
    STATUS_CHANGED,
    PASSWORD_RESET
}
