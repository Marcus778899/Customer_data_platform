-- V16：資料字典（docs/spec/07-database-schema.md §12、docs/contracts/fields.md；field-registry-api，v0.5.0）。
-- expand 型變更：只加兩張表並回填；不改旅程、客戶、事件資料（只讀），舊版程式照常運作。
-- 一個交易（Flyway 預設），失敗整支回滾。回填會全表掃 profile、event 的 JSONB 鍵，資料量大時啟動會久一點。
--
-- down（另開 migration 時使用；會失去管理員的設定）：
--   DROP TABLE field_definition, event_definition;

CREATE TABLE event_definition (
    event_name    TEXT PRIMARY KEY,
    display_name  TEXT,
    description   TEXT,
    status        TEXT NOT NULL,
    needs_review  BOOLEAN NOT NULL DEFAULT false,
    first_seen_at TIMESTAMPTZ,
    last_seen_at  TIMESTAMPTZ,
    updated_by    TEXT,
    created_at    TIMESTAMPTZ NOT NULL,
    updated_at    TIMESTAMPTZ NOT NULL,
    CONSTRAINT ck_event_definition_status CHECK (status IN ('PENDING', 'ACTIVE', 'DISABLED')),
    CONSTRAINT ck_event_definition_active_name CHECK (status <> 'ACTIVE' OR display_name IS NOT NULL)
);

CREATE UNIQUE INDEX uq_event_definition_display_name
    ON event_definition (btrim(display_name)) WHERE status = 'ACTIVE';

CREATE TABLE field_definition (
    field_id       TEXT PRIMARY KEY,
    scope          TEXT NOT NULL,
    -- PROFILE 為空字串，讓唯一鍵生效
    event_name     TEXT NOT NULL,
    key            TEXT NOT NULL,
    display_name   TEXT,
    description    TEXT,
    data_type      TEXT NOT NULL,
    sensitivity    TEXT NOT NULL,
    allowed_values JSONB NOT NULL DEFAULT '[]'::jsonb,
    status         TEXT NOT NULL,
    needs_review   BOOLEAN NOT NULL DEFAULT false,
    first_seen_at  TIMESTAMPTZ,
    last_seen_at   TIMESTAMPTZ,
    updated_by     TEXT,
    created_at     TIMESTAMPTZ NOT NULL,
    updated_at     TIMESTAMPTZ NOT NULL,
    CONSTRAINT uq_field_definition_key UNIQUE (scope, event_name, key),
    CONSTRAINT ck_field_definition_scope CHECK (scope IN ('PROFILE', 'EVENT')),
    CONSTRAINT ck_field_definition_scope_event CHECK ((scope = 'PROFILE') = (event_name = '')),
    CONSTRAINT ck_field_definition_status CHECK (status IN ('PENDING', 'ACTIVE', 'DISABLED')),
    CONSTRAINT ck_field_definition_sensitivity
        CHECK (sensitivity IN ('PUBLIC', 'INTERNAL', 'PII', 'RESTRICTED')),
    CONSTRAINT ck_field_definition_data_type
        CHECK (data_type IN ('STRING', 'NUMBER', 'BOOLEAN', 'DATE', 'DATETIME', 'ENUM', 'ARRAY')),
    CONSTRAINT ck_field_definition_active_name CHECK (status <> 'ACTIVE' OR display_name IS NOT NULL),
    CONSTRAINT ck_field_definition_enum_values
        CHECK ((data_type = 'ENUM') = (jsonb_array_length(allowed_values) > 0))
);

CREATE UNIQUE INDEX uq_field_definition_display_name
    ON field_definition (scope, event_name, btrim(display_name)) WHERE status = 'ACTIVE';

-- ---------- 回填（fields.md §5）----------

-- 型別推測同 fields.md §2（DataType.infer 的 SQL 版）
CREATE FUNCTION v16_type(v jsonb) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE jsonb_typeof(v)
        WHEN 'number' THEN 'NUMBER'
        WHEN 'boolean' THEN 'BOOLEAN'
        WHEN 'array' THEN 'ARRAY'
        WHEN 'string' THEN CASE
            WHEN (v #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
                 AND pg_input_is_valid(v #>> '{}', 'date') THEN 'DATE'
            WHEN (v #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}([.][0-9]{1,9})?)?(Z|[+-][0-9]{2}:[0-9]{2})$'
                 AND pg_input_is_valid(v #>> '{}', 'timestamptz') THEN 'DATETIME'
            ELSE 'STRING' END
        ELSE 'STRING' END
$$;

-- 旅程版本與未刪除旅程的草稿（草稿可能不完整，型別不符的部分略過）
CREATE TABLE v16_def AS
SELECT row_number() OVER () AS def, d.settings, d.nodes
FROM (
    SELECT settings, nodes FROM journey_definition
    UNION ALL
    SELECT draft -> 'settings', draft -> 'nodes' FROM journey WHERE deleted_at IS NULL AND draft IS NOT NULL
) d;

CREATE TABLE v16_node AS
SELECT d.def, n.node ->> 'type' AS type, n.node -> 'config' AS config
FROM v16_def d,
     jsonb_array_elements(CASE WHEN jsonb_typeof(d.nodes) = 'array' THEN d.nodes ELSE '[]'::jsonb END) AS n(node);

CREATE TABLE v16_exit AS
SELECT d.def, c.condition
FROM v16_def d,
     jsonb_array_elements(
         CASE WHEN jsonb_typeof(d.settings -> 'global_exit' -> 'conditions') = 'array'
              THEN d.settings -> 'global_exit' -> 'conditions' ELSE '[]'::jsonb END) AS c(condition);

-- key 為空字串 = 事件本身；event_name 為空字串 = 客戶屬性
CREATE TABLE v16_ref (event_name text NOT NULL, key text NOT NULL);

INSERT INTO v16_ref
SELECT config ->> 'event_name', '' FROM v16_node
WHERE type IN ('EventSourceNode', 'WaitForEventNode') AND config ->> 'event_name' IS NOT NULL;

INSERT INTO v16_ref
SELECT settings -> 'goal' -> 'condition' ->> 'event', '' FROM v16_def
WHERE settings -> 'goal' -> 'condition' ->> 'type' = 'event'
  AND settings -> 'goal' -> 'condition' ->> 'event' IS NOT NULL;

INSERT INTO v16_ref
SELECT condition ->> 'event', '' FROM v16_exit
WHERE condition ->> 'type' = 'event' AND condition ->> 'event' IS NOT NULL;

-- event_filter：properties.<鍵> 屬於該節點的事件
INSERT INTO v16_ref
SELECT n.config ->> 'event_name', substr(f #>> '{}', 12)
FROM v16_node n, jsonb_path_query(n.config -> 'event_filter', 'strict $.**.field') AS p(f)
WHERE n.type IN ('EventSourceNode', 'WaitForEventNode')
  AND n.config ->> 'event_name' IS NOT NULL AND n.config ->> 'event_name' <> ''
  AND starts_with(f #>> '{}', 'properties.');

-- 條件節點、global_exit、去重鍵：客戶屬性或 trigger.properties.<鍵>（屬於各入口事件）
CREATE TABLE v16_cond (def bigint NOT NULL, field text NOT NULL);

INSERT INTO v16_cond
SELECT n.def, f #>> '{}'
FROM v16_node n, jsonb_path_query(n.config -> 'condition', 'strict $.**.field') AS p(f)
WHERE n.type = 'ConditionNode' AND jsonb_typeof(f) = 'string';

INSERT INTO v16_cond
SELECT e.def, f #>> '{}'
FROM v16_exit e, jsonb_path_query(e.condition, 'strict $.**.field') AS p(f)
WHERE jsonb_typeof(f) = 'string';

INSERT INTO v16_cond
SELECT def, substr(settings -> 'reentry' ->> 'dedup_key_path', 3)
FROM v16_def
WHERE starts_with(settings -> 'reentry' ->> 'dedup_key_path', '$.trigger.properties.');

INSERT INTO v16_ref
SELECT '', field FROM v16_cond WHERE NOT starts_with(field, 'trigger.properties.');

INSERT INTO v16_ref
SELECT n.config ->> 'event_name', substr(c.field, 20)
FROM v16_cond c
JOIN v16_node n ON n.def = c.def AND n.type = 'EventSourceNode'
WHERE starts_with(c.field, 'trigger.properties.')
  AND n.config ->> 'event_name' IS NOT NULL AND n.config ->> 'event_name' <> '';

-- 現有資料裡的鍵與型別
CREATE TABLE v16_seen AS
SELECT ''::text AS event_name, a.key,
       CASE WHEN count(DISTINCT v16_type(a.value)) = 1 THEN min(v16_type(a.value)) ELSE 'STRING' END AS data_type,
       min(p.created_at) AS first_seen_at, max(p.updated_at) AS last_seen_at
FROM profile p,
     jsonb_each(CASE WHEN jsonb_typeof(p.attributes) = 'object' THEN p.attributes ELSE '{}'::jsonb END) a
WHERE jsonb_typeof(a.value) <> 'null'
GROUP BY a.key
UNION ALL
SELECT e.name, a.key,
       CASE WHEN count(DISTINCT v16_type(a.value)) = 1 THEN min(v16_type(a.value)) ELSE 'STRING' END,
       min(e.received_at), max(e.received_at)
FROM event e,
     jsonb_each(CASE WHEN jsonb_typeof(e.properties) = 'object' THEN e.properties ELSE '{}'::jsonb END) a
WHERE jsonb_typeof(a.value) <> 'null'
GROUP BY e.name, a.key;

CREATE TABLE v16_event AS
SELECT name AS event_name, min(received_at) AS first_seen_at, max(received_at) AS last_seen_at
FROM event GROUP BY name;

-- 已在用的事件：啟用、待確認過
INSERT INTO event_definition
    (event_name, display_name, status, needs_review, first_seen_at, last_seen_at, created_at, updated_at)
SELECT r.event_name, r.event_name, 'ACTIVE', true, e.first_seen_at, e.last_seen_at, now(), now()
FROM (SELECT DISTINCT event_name FROM v16_ref WHERE event_name <> '') r
LEFT JOIN v16_event e ON e.event_name = r.event_name
WHERE r.event_name ~ '^[a-z][a-z0-9_]*$' AND char_length(r.event_name) <= 100;

-- 客戶姓名固定啟用（D-082）
INSERT INTO field_definition
    (field_id, scope, event_name, key, display_name, data_type, sensitivity, status, needs_review,
     first_seen_at, last_seen_at, created_at, updated_at)
SELECT '0' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 25)),
       'PROFILE', '', 'name', '姓名', 'STRING', 'PUBLIC', 'ACTIVE', true,
       s.first_seen_at, s.last_seen_at, now(), now()
FROM (SELECT 1) one
LEFT JOIN v16_seen s ON s.event_name = '' AND s.key = 'name';

-- 已在用的屬性
INSERT INTO field_definition
    (field_id, scope, event_name, key, display_name, data_type, sensitivity, status, needs_review,
     first_seen_at, last_seen_at, created_at, updated_at)
SELECT '0' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 25)),
       CASE WHEN r.event_name = '' THEN 'PROFILE' ELSE 'EVENT' END,
       r.event_name, r.key, r.key, coalesce(s.data_type, 'STRING'), 'PII', 'ACTIVE', true,
       s.first_seen_at, s.last_seen_at, now(), now()
FROM (SELECT DISTINCT event_name, key FROM v16_ref WHERE key <> '') r
LEFT JOIN v16_seen s ON s.event_name = r.event_name AND s.key = r.key
WHERE r.key ~ '^[a-z][a-z0-9_]*$' AND char_length(r.key) <= 100
  AND (r.event_name = ''
       OR EXISTS (SELECT 1 FROM event_definition d WHERE d.event_name = r.event_name))
ON CONFLICT (scope, event_name, key) DO NOTHING;

-- 其他已存在資料裡的：待確認；事件＋欄位合計上限 2,000（fields.md §4）
INSERT INTO event_definition (event_name, status, first_seen_at, last_seen_at, created_at, updated_at)
SELECT e.event_name, 'PENDING', e.first_seen_at, e.last_seen_at, now(), now()
FROM v16_event e
WHERE e.event_name ~ '^[a-z][a-z0-9_]*$' AND char_length(e.event_name) <= 100
  AND NOT EXISTS (SELECT 1 FROM event_definition d WHERE d.event_name = e.event_name)
ORDER BY e.event_name
LIMIT 2000;

INSERT INTO field_definition
    (field_id, scope, event_name, key, data_type, sensitivity, status,
     first_seen_at, last_seen_at, created_at, updated_at)
SELECT '0' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 25)),
       CASE WHEN s.event_name = '' THEN 'PROFILE' ELSE 'EVENT' END,
       s.event_name, s.key, s.data_type, 'PII', 'PENDING', s.first_seen_at, s.last_seen_at, now(), now()
FROM v16_seen s
WHERE s.key ~ '^[a-z][a-z0-9_]*$' AND char_length(s.key) <= 100
  AND (s.event_name = ''
       OR (s.event_name ~ '^[a-z][a-z0-9_]*$' AND char_length(s.event_name) <= 100))
  AND NOT EXISTS (SELECT 1 FROM field_definition f
                  WHERE f.event_name = s.event_name AND f.key = s.key)
ORDER BY s.event_name, s.key
LIMIT greatest(0, 2000 - (SELECT count(*) FROM event_definition WHERE status = 'PENDING'));

DROP TABLE v16_def, v16_node, v16_exit, v16_ref, v16_cond, v16_seen, v16_event;
DROP FUNCTION v16_type(jsonb);
