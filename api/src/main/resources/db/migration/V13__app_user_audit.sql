-- V13：使用者帳號稽核紀錄（docs/spec/07-database-schema.md §12「V13」、docs/contracts/auth.md §4.1）。
-- expand 型變更：只加新表、不回填、不動既有表；舊版程式可並存（但不會寫紀錄）。
-- 不設外鍵：LastAdminAcceptanceTest 會清空 app_user，紀錄須獨立保留。
--
-- down（另開 migration 時使用；會失去全部稽核紀錄，執行前先匯出）：
--   DROP TABLE app_user_audit;

CREATE TABLE app_user_audit (
    audit_id  TEXT PRIMARY KEY,
    seq       BIGINT GENERATED ALWAYS AS IDENTITY,
    at        TIMESTAMPTZ NOT NULL,
    action    TEXT NOT NULL,
    user_id   TEXT NOT NULL,
    actor_id  TEXT,
    old_value TEXT,
    new_value TEXT,
    CONSTRAINT ck_app_user_audit_action
        CHECK (action IN ('USER_CREATED', 'ROLE_CHANGED', 'STATUS_CHANGED', 'PASSWORD_RESET')),
    -- 比較可能得 NULL（CHECK 遇 NULL 會放行），整個運算式包 coalesce(…, false)
    CONSTRAINT ck_app_user_audit_values CHECK (coalesce(
        CASE action
            WHEN 'USER_CREATED' THEN
                old_value IS NULL AND new_value IN ('VIEWER', 'EDITOR', 'ADMIN')
            WHEN 'ROLE_CHANGED' THEN
                old_value IN ('VIEWER', 'EDITOR', 'ADMIN') AND new_value IN ('VIEWER', 'EDITOR', 'ADMIN')
                AND old_value <> new_value
            WHEN 'STATUS_CHANGED' THEN
                old_value IN ('ACTIVE', 'DISABLED') AND new_value IN ('ACTIVE', 'DISABLED')
                AND old_value <> new_value
            WHEN 'PASSWORD_RESET' THEN
                old_value IS NULL AND new_value IS NULL
        END, false))
);

CREATE INDEX ix_app_user_audit_recent ON app_user_audit (at DESC, seq DESC);
CREATE INDEX ix_app_user_audit_user ON app_user_audit (user_id, at DESC, seq DESC);
