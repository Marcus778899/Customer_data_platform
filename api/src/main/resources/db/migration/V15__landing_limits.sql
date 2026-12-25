-- V15：收件區大小與字元限制、收回 PUBLIC 的 TEMPORARY（#362、#364、#365）。
-- 規格見 docs/spec/07-database-schema.md §12「V15」、docs/contracts/landing.md §1、§5。
-- 一個交易（Flyway 預設），失敗整支回滾。須以目前資料庫的擁有者（或超級使用者）執行，否則收不回權限、升級中止。
-- 舊版程式可並存：只加約束；超限的既有列在此處理掉，之後更新狀態不會被新約束擋。
--
-- down（清掉、截斷的內容與換掉的控制字元不還原）：
--   ALTER TABLE landing.profile_upsert DROP CONSTRAINT ck_profile_upsert_batch_id_chars,
--     DROP CONSTRAINT ck_profile_upsert_identifiers_size, DROP CONSTRAINT ck_profile_upsert_attributes_size,
--     DROP CONSTRAINT ck_profile_upsert_payload_size;
--   ALTER TABLE landing.event_import DROP CONSTRAINT ck_event_import_batch_id_chars,
--     DROP CONSTRAINT ck_event_import_identifiers_size, DROP CONSTRAINT ck_event_import_properties_size,
--     DROP CONSTRAINT ck_event_import_payload_size, DROP CONSTRAINT ck_event_import_external_key_size,
--     DROP CONSTRAINT ck_event_import_name_size;
--   GRANT TEMPORARY ON DATABASE <資料庫> TO PUBLIC;
--   DELETE FROM flyway_schema_history WHERE version = '15';

-- 送件方在升級期間可能仍在寫入：先鎖表，避免清理之後、加約束之前又寫進超限列
LOCK TABLE landing.profile_upsert, landing.event_import IN ACCESS EXCLUSIVE MODE;

-- SET 右側一律讀舊值：errors、status 與清空內容可在同一句完成
UPDATE landing.profile_upsert SET
    status = CASE WHEN status = 'PENDING' THEN 'REJECTED' ELSE status END,
    reason = CASE WHEN status = 'PENDING' THEN 'VALIDATION_FAILED' ELSE reason END,
    errors = CASE WHEN status = 'PENDING' THEN to_jsonb(array_remove(ARRAY[
        CASE WHEN octet_length(identifiers::text) > 32768
             THEN jsonb_build_object('field', 'identifiers', 'message', '不可超過 32 KB') END,
        CASE WHEN octet_length(attributes::text) > 65536
             THEN jsonb_build_object('field', 'attributes', 'message', '不可超過 64 KB') END,
        CASE WHEN octet_length(source_payload::text) > 262144
             THEN jsonb_build_object('field', 'source_payload', 'message', '不可超過 256 KB') END
    ], NULL)) ELSE errors END,
    processed_at = CASE WHEN status = 'PENDING' THEN now() ELSE processed_at END,
    next_attempt_at = CASE WHEN status = 'PENDING' THEN NULL ELSE next_attempt_at END,
    identifiers = CASE WHEN octet_length(identifiers::text) > 32768 THEN '[]'::jsonb ELSE identifiers END,
    attributes = CASE WHEN octet_length(attributes::text) > 65536 THEN NULL ELSE attributes END,
    source_payload = CASE WHEN octet_length(source_payload::text) > 262144 THEN NULL ELSE source_payload END
WHERE octet_length(identifiers::text) > 32768
   OR octet_length(attributes::text) > 65536
   OR octet_length(source_payload::text) > 262144;

-- 過長文字截成前 256 字（UTF-8 每字最多 4 位元組，必在 1 KB 內）
UPDATE landing.event_import SET
    status = CASE WHEN status = 'PENDING' THEN 'REJECTED' ELSE status END,
    reason = CASE WHEN status = 'PENDING' THEN 'VALIDATION_FAILED' ELSE reason END,
    errors = CASE WHEN status = 'PENDING' THEN to_jsonb(array_remove(ARRAY[
        CASE WHEN octet_length(identifiers::text) > 32768
             THEN jsonb_build_object('field', 'identifiers', 'message', '不可超過 32 KB') END,
        CASE WHEN octet_length(properties::text) > 65536
             THEN jsonb_build_object('field', 'properties', 'message', '不可超過 64 KB') END,
        CASE WHEN octet_length(source_payload::text) > 262144
             THEN jsonb_build_object('field', 'source_payload', 'message', '不可超過 256 KB') END,
        CASE WHEN octet_length(external_key) > 1024
             THEN jsonb_build_object('field', 'external_key', 'message', '不可超過 1 KB') END,
        CASE WHEN octet_length(name) > 1024
             THEN jsonb_build_object('field', 'name', 'message', '不可超過 1 KB') END
    ], NULL)) ELSE errors END,
    processed_at = CASE WHEN status = 'PENDING' THEN now() ELSE processed_at END,
    next_attempt_at = CASE WHEN status = 'PENDING' THEN NULL ELSE next_attempt_at END,
    identifiers = CASE WHEN octet_length(identifiers::text) > 32768 THEN '[]'::jsonb ELSE identifiers END,
    properties = CASE WHEN octet_length(properties::text) > 65536 THEN NULL ELSE properties END,
    source_payload = CASE WHEN octet_length(source_payload::text) > 262144 THEN NULL ELSE source_payload END,
    external_key = CASE WHEN octet_length(external_key) > 1024 THEN left(external_key, 256) ELSE external_key END,
    name = CASE WHEN octet_length(name) > 1024 THEN left(name, 256) ELSE name END
WHERE octet_length(identifiers::text) > 32768
   OR octet_length(properties::text) > 65536
   OR octet_length(source_payload::text) > 262144
   OR octet_length(external_key) > 1024
   OR octet_length(name) > 1024;

UPDATE landing.profile_upsert SET batch_id = regexp_replace(batch_id, '[[:cntrl:]]', '?', 'g')
WHERE batch_id ~ '[[:cntrl:]]';
UPDATE landing.event_import SET batch_id = regexp_replace(batch_id, '[[:cntrl:]]', '?', 'g')
WHERE batch_id ~ '[[:cntrl:]]';

ALTER TABLE landing.profile_upsert
    ADD CONSTRAINT ck_profile_upsert_batch_id_chars CHECK (batch_id !~ '[[:cntrl:]]'),
    ADD CONSTRAINT ck_profile_upsert_identifiers_size CHECK (octet_length(identifiers::text) <= 32768),
    ADD CONSTRAINT ck_profile_upsert_attributes_size CHECK (octet_length(attributes::text) <= 65536),
    ADD CONSTRAINT ck_profile_upsert_payload_size CHECK (octet_length(source_payload::text) <= 262144);

ALTER TABLE landing.event_import
    ADD CONSTRAINT ck_event_import_batch_id_chars CHECK (batch_id !~ '[[:cntrl:]]'),
    ADD CONSTRAINT ck_event_import_identifiers_size CHECK (octet_length(identifiers::text) <= 32768),
    ADD CONSTRAINT ck_event_import_properties_size CHECK (octet_length(properties::text) <= 65536),
    ADD CONSTRAINT ck_event_import_payload_size CHECK (octet_length(source_payload::text) <= 262144),
    ADD CONSTRAINT ck_event_import_external_key_size CHECK (octet_length(external_key) <= 1024),
    ADD CONSTRAINT ck_event_import_name_size CHECK (octet_length(name) <= 1024);

-- 非擁有者執行 REVOKE 只會得到警告、實際沒收回：明確檢查，收不回就中止升級
DO $$
BEGIN
    EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
    IF has_database_privilege('public', current_database(), 'TEMPORARY') THEN
        RAISE EXCEPTION 'V15 must run as the database owner: TEMPORARY is still granted to PUBLIC';
    END IF;
END
$$;
