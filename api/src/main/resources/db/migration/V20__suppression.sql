-- V20：封鎖名單與訊息類型（docs/spec/07-database-schema.md §12「V20」、docs/contracts/suppression.md；
-- suppression-core-api，v0.5.0）。expand 型變更：加三張表與一個有預設值的欄位，舊版程式照常運作。
-- 一個交易（Flyway 預設），失敗整支回滾。
--
-- down（另開 migration 時使用；封鎖不再生效、名單消失，退版前要先停止含行銷訊息的旅程並匯出這三張表）：
--   DROP TABLE suppression, suppression_import, suppression_rule;
--   ALTER TABLE journey_review DROP COLUMN transactional_nodes;
-- 移除的 message_type 鍵不還原（上線前沒有意義、程式不讀）。

CREATE TABLE suppression_import (
    import_id  TEXT PRIMARY KEY,
    id_type    TEXT NOT NULL,
    file_name  TEXT,
    note       TEXT,
    total      INT NOT NULL,
    added      INT NOT NULL,
    duplicated INT NOT NULL,
    invalid    INT NOT NULL,
    created_by TEXT,
    created_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT ck_suppression_import_type
        CHECK (id_type IN ('EMAIL', 'PHONE', 'MEMBER_ID', 'LINE_USER_ID', 'DEVICE_ID'))
);

CREATE INDEX ix_suppression_import_list ON suppression_import (created_at DESC, import_id DESC);

CREATE TABLE suppression_rule (
    rule_id      TEXT PRIMARY KEY,
    field_id     TEXT NOT NULL,
    field_key    TEXT NOT NULL,
    -- SQL NULL = 只要有值就算
    match_values JSONB,
    status       TEXT NOT NULL,
    created_by   TEXT,
    created_at   TIMESTAMPTZ NOT NULL,
    removed_by   TEXT,
    removed_at   TIMESTAMPTZ,
    CONSTRAINT ck_suppression_rule_status CHECK (status IN ('ACTIVE', 'REMOVED'))
);

CREATE UNIQUE INDEX uq_suppression_rule_active ON suppression_rule (field_id) WHERE status = 'ACTIVE';

CREATE TABLE suppression (
    suppression_id TEXT PRIMARY KEY,
    target_type    TEXT NOT NULL,
    target_value   TEXT NOT NULL,
    source         TEXT NOT NULL,
    import_id      TEXT REFERENCES suppression_import (import_id),
    rule_id        TEXT REFERENCES suppression_rule (rule_id),
    note           TEXT,
    created_by     TEXT,
    created_at     TIMESTAMPTZ NOT NULL,
    lifted_by      TEXT,
    lifted_at      TIMESTAMPTZ,
    lift_reason    TEXT,
    CONSTRAINT ck_suppression_target_type
        CHECK (target_type IN ('PROFILE', 'EMAIL', 'PHONE', 'MEMBER_ID', 'LINE_USER_ID', 'DEVICE_ID')),
    CONSTRAINT ck_suppression_target_norm CHECK (
        CASE target_type
            WHEN 'EMAIL' THEN target_value = lower(btrim(target_value))
                AND target_value ~ '^[^@[:space:]]+@[^@[:space:]]+$'
            WHEN 'PHONE' THEN target_value ~ '^\+[1-9][0-9]{6,14}$'
            ELSE target_value = btrim(target_value) AND char_length(target_value) BETWEEN 1 AND 200
        END),
    CONSTRAINT ck_suppression_source CHECK (
        CASE source
            WHEN 'IMPORT' THEN target_type <> 'PROFILE' AND import_id IS NOT NULL AND rule_id IS NULL
            WHEN 'FIELD' THEN target_type = 'PROFILE' AND rule_id IS NOT NULL AND import_id IS NULL
            WHEN 'MANUAL' THEN target_type = 'PROFILE' AND import_id IS NULL AND rule_id IS NULL
            ELSE false
        END),
    CONSTRAINT ck_suppression_lift CHECK ((lifted_at IS NULL) = (lift_reason IS NULL))
);

CREATE INDEX ix_suppression_active ON suppression (target_type, target_value) WHERE lifted_at IS NULL;
CREATE INDEX ix_suppression_list ON suppression (created_at DESC, suppression_id DESC);
CREATE UNIQUE INDEX uq_suppression_manual ON suppression (target_value)
    WHERE source = 'MANUAL' AND lifted_at IS NULL;
CREATE UNIQUE INDEX uq_suppression_field ON suppression (rule_id, target_value)
    WHERE source = 'FIELD' AND lifted_at IS NULL;
CREATE UNIQUE INDEX uq_suppression_import ON suppression (import_id, target_value) WHERE source = 'IMPORT';

ALTER TABLE journey_review ADD COLUMN transactional_nodes JSONB NOT NULL DEFAULT '[]'::jsonb;

-- ---------- 清掉既有發送節點的 message_type（以前沒有意義、也沒檢查；上線前的旅程一律當行銷，D-103）----------
-- 草稿是寬鬆存檔的，nodes 不一定是陣列、config 不一定是物件。
-- 不用暫時函式：升級帳號不一定有 TEMPORARY 權限（V15 之後）。
UPDATE journey_definition d
   SET nodes = (
       SELECT jsonb_agg(
                  CASE WHEN t.n ->> 'type' = 'SendMessageNode' AND jsonb_typeof(t.n -> 'config') = 'object'
                       THEN jsonb_set(t.n, '{config}', (t.n -> 'config') - 'message_type')
                       ELSE t.n END
                  ORDER BY t.ord)
         FROM jsonb_array_elements(d.nodes) WITH ORDINALITY AS t(n, ord))
 WHERE EXISTS (
       SELECT 1
         FROM jsonb_array_elements(
                  CASE WHEN jsonb_typeof(d.nodes) = 'array' THEN d.nodes ELSE '[]'::jsonb END) AS e(n)
        WHERE e.n ->> 'type' = 'SendMessageNode'
          AND jsonb_typeof(e.n -> 'config') = 'object'
          AND jsonb_exists(e.n -> 'config', 'message_type'));

UPDATE journey j
   SET draft = jsonb_set(j.draft, '{nodes}', (
       SELECT jsonb_agg(
                  CASE WHEN t.n ->> 'type' = 'SendMessageNode' AND jsonb_typeof(t.n -> 'config') = 'object'
                       THEN jsonb_set(t.n, '{config}', (t.n -> 'config') - 'message_type')
                       ELSE t.n END
                  ORDER BY t.ord)
         FROM jsonb_array_elements(j.draft -> 'nodes') WITH ORDINALITY AS t(n, ord)))
 WHERE EXISTS (
       SELECT 1
         FROM jsonb_array_elements(
                  CASE WHEN jsonb_typeof(j.draft -> 'nodes') = 'array' THEN j.draft -> 'nodes'
                       ELSE '[]'::jsonb END) AS e(n)
        WHERE e.n ->> 'type' = 'SendMessageNode'
          AND jsonb_typeof(e.n -> 'config') = 'object'
          AND jsonb_exists(e.n -> 'config', 'message_type'));
