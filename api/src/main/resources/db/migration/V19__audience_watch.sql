-- V19：進入受眾就觸發（docs/spec/07-database-schema.md §12「V19」、docs/contracts/journeys.md §4.2、§4.3；audience-entry-engine，v0.5.0）。
-- expand 型變更：只加三張表，舊版程式照常運作（不會觸發受眾入口）。
--
-- down（另開 migration 時使用；會失去進出紀錄與暫停紀錄）：
--   DROP TABLE audience_entry_hold, audience_watch_member, audience_watch;

CREATE TABLE audience_watch (
    journey_id         TEXT        NOT NULL,
    node_id            TEXT        NOT NULL,
    journey_version    INT         NOT NULL,
    segment_id         TEXT        NOT NULL,
    audience_versions  JSONB       NOT NULL DEFAULT '{}'::jsonb,
    debounce_seconds   BIGINT      NOT NULL,
    active             BOOLEAN     NOT NULL DEFAULT TRUE,
    next_scan_at       TIMESTAMPTZ NOT NULL,
    scan_failures      INT         NOT NULL DEFAULT 0,
    last_scan_error    TEXT,
    PRIMARY KEY (journey_id, node_id)
);
CREATE INDEX ix_audience_watch_due ON audience_watch (next_scan_at) WHERE active;

CREATE TABLE audience_watch_member (
    journey_id       TEXT        NOT NULL,
    node_id          TEXT        NOT NULL,
    profile_id       TEXT        NOT NULL,
    is_member        BOOLEAN     NOT NULL,
    suppress_until   TIMESTAMPTZ,
    entry_no         INT         NOT NULL DEFAULT 0,
    pending_at       TIMESTAMPTZ,
    held             BOOLEAN     NOT NULL DEFAULT FALSE,
    attempts         INT         NOT NULL DEFAULT 0,
    next_attempt_at  TIMESTAMPTZ,
    PRIMARY KEY (journey_id, node_id, profile_id),
    CONSTRAINT ck_audience_watch_member_held CHECK (NOT (held AND pending_at IS NOT NULL))
);
CREATE INDEX ix_audience_watch_member_pending ON audience_watch_member (pending_at) WHERE pending_at IS NOT NULL;

CREATE TABLE audience_entry_hold (
    hold_id          TEXT        PRIMARY KEY,
    journey_id       TEXT        NOT NULL,
    node_id          TEXT        NOT NULL,
    node_name        TEXT,
    segment_id       TEXT        NOT NULL,
    segment_version  INT         NOT NULL,
    status           TEXT        NOT NULL,
    threshold        INT         NOT NULL,
    waiting_count    INT         NOT NULL,
    held_at          TIMESTAMPTZ NOT NULL,
    updated_at       TIMESTAMPTZ NOT NULL,
    resolved_by      TEXT,
    resolved_at      TIMESTAMPTZ,
    note             TEXT,
    CONSTRAINT ck_audience_entry_hold_status CHECK (status IN ('OPEN', 'RELEASED', 'SKIPPED', 'CANCELLED'))
);
CREATE UNIQUE INDEX uq_audience_entry_hold_open ON audience_entry_hold (journey_id, node_id) WHERE status = 'OPEN';
CREATE INDEX ix_audience_entry_hold_list ON audience_entry_hold (held_at DESC, hold_id DESC);
