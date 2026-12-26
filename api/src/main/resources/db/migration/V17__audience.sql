-- V17：受眾（docs/spec/07-database-schema.md §12「V17」、docs/contracts/audience.md；audience-core-api，v0.5.0）。
-- expand 型變更：加兩張表與 event 的一個索引，不改既有資料，舊版程式照常運作。
-- 索引不用 CONCURRENTLY：event 只有核心寫入，migration 在核心啟動、開始寫入前執行；大表建立期間核心尚未啟動。
--
-- down（另開 migration 時使用；會失去所有受眾）：
--   DROP INDEX ix_event_profile_name_time;
--   DROP TABLE audience_version, audience;

CREATE TABLE audience (
    segment_id     TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    description    TEXT,
    latest_version INT NOT NULL,
    created_by     TEXT,
    created_at     TIMESTAMPTZ NOT NULL,
    updated_by     TEXT,
    updated_at     TIMESTAMPTZ NOT NULL,
    deleted_at     TIMESTAMPTZ,
    deleted_by     TEXT,
    CONSTRAINT ck_audience_name CHECK (char_length(name) BETWEEN 1 AND 100),
    CONSTRAINT ck_audience_description CHECK (char_length(description) <= 200)
);

CREATE UNIQUE INDEX uq_audience_name ON audience (btrim(name)) WHERE deleted_at IS NULL;
CREATE INDEX ix_audience_list ON audience (updated_at DESC, segment_id DESC);

-- 只 INSERT，不改不刪
CREATE TABLE audience_version (
    segment_id          TEXT NOT NULL REFERENCES audience (segment_id),
    version             INT NOT NULL,
    definition          JSONB NOT NULL,
    depends_on_segments TEXT[] NOT NULL,
    depends_on_fields   TEXT[] NOT NULL,
    created_by          TEXT,
    created_at          TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (segment_id, version)
);

CREATE INDEX ix_event_profile_name_time ON event ((identity ->> 'profile_id'), name, occurred_at DESC);
