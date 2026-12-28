-- V21：名單匯出（docs/spec/07-database-schema.md §12「V21」、docs/contracts/export.md §1～§5；
-- export-core-api，v0.5.0）。expand 型變更：只加三張表，舊版程式照常運作。
--
-- down（另開 migration 時使用；失去全部匯出紀錄，執行前先備份 audience_export、audience_export_event；
-- 有 V22 時先退 V22）：
--   DROP TABLE audience_export_event, audience_export_member, audience_export;

-- 匯出紀錄：不刪列、不含名單內容。EXPIRED 不存，由 READY 且 expires_at <= now 推得。
CREATE TABLE audience_export (
    export_id         TEXT PRIMARY KEY,
    segment_id        TEXT NOT NULL,
    segment_version   INT NOT NULL,
    segment_name      TEXT NOT NULL,
    audience_versions JSONB NOT NULL,
    columns           JSONB NOT NULL,
    status            TEXT NOT NULL,
    failure           TEXT,
    attempts          INT NOT NULL DEFAULT 0,
    members           INT,
    suppressed        INT,
    no_identifier     INT,
    exported          INT,
    consent_unknown   INT,
    identifier_counts JSONB,
    created_by        TEXT NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL,
    snapshot_at       TIMESTAMPTZ,
    csv_expires_at    TIMESTAMPTZ,
    expires_at        TIMESTAMPTZ,
    purged_at         TIMESTAMPTZ,
    CONSTRAINT ck_audience_export_status CHECK (status IN ('PREPARING', 'READY', 'FAILED')),
    CONSTRAINT ck_audience_export_failure_value
        CHECK (failure IN ('QUERY_TIMEOUT', 'TOO_MANY_ROWS', 'PROCESSING_FAILED')),
    CONSTRAINT ck_audience_export_failure CHECK ((status = 'FAILED') = (failure IS NOT NULL)),
    CONSTRAINT ck_audience_export_result CHECK (
        CASE WHEN status = 'READY'
            THEN num_nulls(members, suppressed, no_identifier, exported, consent_unknown, identifier_counts,
                           snapshot_at, csv_expires_at, expires_at) = 0
            ELSE num_nonnulls(members, suppressed, no_identifier, exported, consent_unknown, identifier_counts,
                              snapshot_at, csv_expires_at, expires_at) = 0
        END),
    CONSTRAINT ck_audience_export_counts
        CHECK (coalesce(members = suppressed + no_identifier + exported, status <> 'READY')),
    CONSTRAINT ck_audience_export_deadlines
        CHECK (coalesce(snapshot_at < csv_expires_at AND csv_expires_at < expires_at, status <> 'READY')),
    CONSTRAINT ck_audience_export_purged CHECK (purged_at IS NULL OR status = 'READY')
);

CREATE INDEX ix_audience_export_list ON audience_export (created_at DESC, export_id DESC);
CREATE INDEX ix_audience_export_segment ON audience_export (segment_id, created_at DESC, export_id DESC);
CREATE UNIQUE INDEX uq_audience_export_preparing ON audience_export (segment_id, created_by)
    WHERE status = 'PREPARING';
CREATE INDEX ix_audience_export_purge ON audience_export (expires_at)
    WHERE status = 'READY' AND purged_at IS NULL;

-- 名單快照，到期分批刪。profile_id 只供核心判斷「之後被封鎖」，不對外輸出。
CREATE TABLE audience_export_member (
    export_id   TEXT NOT NULL REFERENCES audience_export (export_id),
    row_no      INT NOT NULL,
    profile_id  TEXT NOT NULL,
    identifiers JSONB NOT NULL,
    attributes  JSONB NOT NULL,
    CONSTRAINT pk_audience_export_member PRIMARY KEY (export_id, row_no)
);

-- 下載與出件區的操作紀錄，只 INSERT。
CREATE TABLE audience_export_event (
    event_id  TEXT PRIMARY KEY,
    seq       BIGINT GENERATED ALWAYS AS IDENTITY,
    export_id TEXT NOT NULL REFERENCES audience_export (export_id),
    at        TIMESTAMPTZ NOT NULL,
    actor_id  TEXT NOT NULL,
    action    TEXT NOT NULL,
    reader    TEXT,
    CONSTRAINT ck_audience_export_event_action CHECK (action IN ('DOWNLOADED', 'SHARED', 'UNSHARED')),
    CONSTRAINT ck_audience_export_event_reader CHECK ((action = 'DOWNLOADED') = (reader IS NULL))
);

CREATE INDEX ix_audience_export_event ON audience_export_event (export_id, at DESC, seq DESC);
