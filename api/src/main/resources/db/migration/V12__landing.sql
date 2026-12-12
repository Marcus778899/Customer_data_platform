-- V12：收件區（landing）。語意見 docs/spec/07-database-schema.md §12「V12」；送件方介面見 docs/contracts/landing.md；設計 docs/design/landing.md。
-- 一個交易（Flyway 預設），失敗整支回滾。需要 CREATEROLE（建立群組角色 cdp_landing_sender；已存在則略過，角色是整個叢集共用）。
-- 手動反向（down；會刪掉收件區所有列，含尚未吸收的，先確認送件方已停送且 PENDING 為 0）：
--   先依 tools/landing/ 撤銷並 DROP 每個送件帳號（cdp_landing_sender 的成員）
--   DROP SCHEMA landing CASCADE;
--   UPDATE event SET dispatch_outcome = 'LATE' WHERE dispatch_outcome = 'BACKFILL';  -- 回填事件改記為遲到（同樣不建旅程進度）
--   ALTER TABLE event DROP CONSTRAINT ck_event_backfill_outcome, DROP CONSTRAINT ck_event_dispatch_outcome;
--   ALTER TABLE event ADD CONSTRAINT ck_event_dispatch_outcome CHECK (dispatch_outcome IN ('DISPATCHED', 'LATE', 'EXHAUSTED'));
--   ALTER TABLE event DROP COLUMN backfill;
--   DROP ROLE cdp_landing_sender;
--   DELETE FROM flyway_schema_history WHERE version = '12';

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cdp_landing_sender') THEN
        CREATE ROLE cdp_landing_sender NOLOGIN;
    END IF;
END
$$;

CREATE SCHEMA landing;
REVOKE ALL ON SCHEMA landing FROM PUBLIC;
GRANT USAGE ON SCHEMA landing TO cdp_landing_sender;

-- 客戶列：吸收時依識別碼歸戶（建立或合併客戶），結果寫回本列
CREATE TABLE landing.profile_upsert (
    seq             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    batch_id        TEXT NOT NULL,
    source_id       TEXT NOT NULL DEFAULT session_user,
    submitted_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    identifiers     JSONB NOT NULL,
    attributes      JSONB,
    source_payload  JSONB,
    status          TEXT NOT NULL DEFAULT 'PENDING',
    reason          TEXT,
    errors          JSONB,
    profile_id      TEXT,
    attempts        INT NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ,
    processed_at    TIMESTAMPTZ,
    CONSTRAINT ck_profile_upsert_batch_id CHECK (char_length(batch_id) BETWEEN 1 AND 200),
    CONSTRAINT ck_profile_upsert_status CHECK (status IN ('PENDING', 'APPLIED', 'REJECTED', 'CONFLICT')),
    CONSTRAINT ck_profile_upsert_processed CHECK ((status = 'PENDING') = (processed_at IS NULL)),
    -- coalesce：reason 為 NULL 時 IN／= 得 NULL，CHECK 會放行
    CONSTRAINT ck_profile_upsert_reason CHECK (
        CASE status
            WHEN 'PENDING' THEN reason IS NULL
            WHEN 'APPLIED' THEN reason IS NULL AND profile_id IS NOT NULL
            WHEN 'REJECTED' THEN coalesce(reason IN ('VALIDATION_FAILED', 'PROCESSING_FAILED'), false)
            WHEN 'CONFLICT' THEN coalesce(reason = 'IDENTIFIER_CONFLICT', false)
        END),
    CONSTRAINT ck_profile_upsert_attempts CHECK (attempts >= 0)
);

-- 事件列：只掛到已認得的客戶；認不到留 PENDING 等客戶列，逾時 REJECTED（PROFILE_NOT_FOUND）
CREATE TABLE landing.event_import (
    seq             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    batch_id        TEXT NOT NULL,
    source_id       TEXT NOT NULL DEFAULT session_user,
    submitted_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    external_key    TEXT NOT NULL,
    name            TEXT NOT NULL,
    occurred_at     TIMESTAMPTZ NOT NULL,
    identifiers     JSONB NOT NULL,
    properties      JSONB,
    backfill        BOOLEAN NOT NULL DEFAULT false,
    source_payload  JSONB,
    status          TEXT NOT NULL DEFAULT 'PENDING',
    reason          TEXT,
    errors          JSONB,
    profile_id      TEXT,
    event_id        TEXT,
    attempts        INT NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ,
    processed_at    TIMESTAMPTZ,
    CONSTRAINT ck_event_import_batch_id CHECK (char_length(batch_id) BETWEEN 1 AND 200),
    CONSTRAINT ck_event_import_status
        CHECK (status IN ('PENDING', 'APPLIED', 'DUPLICATE', 'REJECTED', 'CONFLICT')),
    CONSTRAINT ck_event_import_processed CHECK ((status = 'PENDING') = (processed_at IS NULL)),
    CONSTRAINT ck_event_import_reason CHECK (
        CASE status
            WHEN 'PENDING' THEN reason IS NULL
            WHEN 'APPLIED' THEN reason IS NULL AND event_id IS NOT NULL AND profile_id IS NOT NULL
            WHEN 'DUPLICATE' THEN reason IS NULL AND event_id IS NOT NULL
            WHEN 'REJECTED' THEN coalesce(reason IN ('VALIDATION_FAILED', 'PROFILE_NOT_FOUND', 'PROCESSING_FAILED'), false)
            WHEN 'CONFLICT' THEN coalesce(reason = 'IDENTIFIER_CONFLICT', false)
        END),
    CONSTRAINT ck_event_import_attempts CHECK (attempts >= 0)
);

-- 吸收佇列（ORDER BY seq；事件先吸收非回填）
CREATE INDEX ix_profile_upsert_pending ON landing.profile_upsert (seq) WHERE status = 'PENDING';
CREATE INDEX ix_event_import_pending ON landing.event_import (backfill, seq) WHERE status = 'PENDING';
-- 送件方查自己的結果與批次彙總
CREATE INDEX ix_profile_upsert_source_batch ON landing.profile_upsert (source_id, batch_id, seq);
CREATE INDEX ix_event_import_source_batch ON landing.event_import (source_id, batch_id, seq);
-- 保留期清理
CREATE INDEX ix_profile_upsert_processed ON landing.profile_upsert (processed_at) WHERE status <> 'PENDING';
CREATE INDEX ix_event_import_processed ON landing.event_import (processed_at) WHERE status <> 'PENDING';

-- 送件方只能看自己的列（session_user 不受 SET ROLE 影響）、看不到內容欄位；view 以擁有者權限讀底表
CREATE VIEW landing.profile_upsert_result WITH (security_barrier) AS
SELECT seq, batch_id, submitted_at, status, reason, errors, profile_id, attempts, processed_at
FROM landing.profile_upsert
WHERE source_id = session_user;

CREATE VIEW landing.event_import_result WITH (security_barrier) AS
SELECT seq, batch_id, external_key, backfill, submitted_at, status, reason, errors, profile_id, event_id,
       attempts, processed_at
FROM landing.event_import
WHERE source_id = session_user;

CREATE VIEW landing.batch_summary WITH (security_barrier) AS
SELECT 'PROFILE'::text AS kind,
       batch_id,
       count(*) AS total,
       count(*) FILTER (WHERE status = 'PENDING') AS pending,
       count(*) FILTER (WHERE status = 'APPLIED') AS applied,
       0::bigint AS duplicate,
       count(*) FILTER (WHERE status = 'REJECTED') AS rejected,
       count(*) FILTER (WHERE status = 'CONFLICT') AS conflict,
       count(*) FILTER (WHERE status = 'PENDING') = 0 AS complete,
       min(submitted_at) AS first_submitted_at,
       max(processed_at) AS last_processed_at,
       NULL::timestamptz AS min_occurred_at,
       NULL::timestamptz AS max_occurred_at
FROM landing.profile_upsert
WHERE source_id = session_user
GROUP BY batch_id
UNION ALL
SELECT 'EVENT'::text,
       batch_id,
       count(*),
       count(*) FILTER (WHERE status = 'PENDING'),
       count(*) FILTER (WHERE status = 'APPLIED'),
       count(*) FILTER (WHERE status = 'DUPLICATE'),
       count(*) FILTER (WHERE status = 'REJECTED'),
       count(*) FILTER (WHERE status = 'CONFLICT'),
       count(*) FILTER (WHERE status = 'PENDING') = 0,
       min(submitted_at),
       max(processed_at),
       min(occurred_at),
       max(occurred_at)
FROM landing.event_import
WHERE source_id = session_user
GROUP BY batch_id;

-- 欄位級 INSERT：控制欄位（seq、source_id、submitted_at）與狀態欄位送件方寫不到；不給 UPDATE、DELETE、底表 SELECT
GRANT INSERT (batch_id, identifiers, attributes, source_payload) ON landing.profile_upsert TO cdp_landing_sender;
GRANT INSERT (batch_id, external_key, name, occurred_at, identifiers, properties, backfill, source_payload)
    ON landing.event_import TO cdp_landing_sender;
GRANT SELECT ON landing.profile_upsert_result, landing.event_import_result, landing.batch_summary
    TO cdp_landing_sender;

-- 回填事件：寫入但不派發（不建旅程進度、不喚醒等待中的旅程進度），落地時即標 BACKFILL
ALTER TABLE event ADD COLUMN backfill BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE event DROP CONSTRAINT ck_event_dispatch_outcome;
ALTER TABLE event ADD CONSTRAINT ck_event_dispatch_outcome
    CHECK (dispatch_outcome IN ('DISPATCHED', 'LATE', 'EXHAUSTED', 'BACKFILL'));
ALTER TABLE event ADD CONSTRAINT ck_event_backfill_outcome
    CHECK (backfill = (dispatch_outcome IS NOT DISTINCT FROM 'BACKFILL'));
