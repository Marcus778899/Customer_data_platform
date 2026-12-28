-- V22：出件區（docs/contracts/export.md §6、docs/spec/07-database-schema.md §12「V22」；export-outbound-api，v0.5.0）。
-- expand 型變更：加一張表、一個 schema、一個群組角色。一個交易（Flyway 預設）。需要 CREATEROLE
-- （建立群組角色 cdp_outbound_reader；已存在則略過，角色是整個叢集共用）。
--
-- down（另開 migration 時使用）：
--   一定要先撤銷並 DROP 每個讀取帳號（cdp_outbound_reader 的成員，tools/outbound/）。漏刪不會報錯，
--   但會留下還能登入的帳號（讀不到名單）。
--   DROP SCHEMA outbound CASCADE; DROP TABLE audience_export_reader; DROP ROLE cdp_outbound_reader;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cdp_outbound_reader') THEN
        CREATE ROLE cdp_outbound_reader NOLOGIN;
    END IF;
END
$$;

-- 名單放給哪些帳號。reader_oid 是放的當下那個帳號：刪掉後同名重建的是另一個帳號。
-- 收回時刪列；快照清完時跟寫 purged_at 同一個交易刪列（歷程在 audience_export_event）。
CREATE TABLE audience_export_reader (
    export_id  TEXT NOT NULL REFERENCES audience_export (export_id),
    reader     TEXT NOT NULL,
    reader_oid OID NOT NULL,
    shared_by  TEXT NOT NULL,
    shared_at  TIMESTAMPTZ NOT NULL,
    CONSTRAINT pk_audience_export_reader PRIMARY KEY (export_id, reader)
);

CREATE INDEX ix_audience_export_reader ON audience_export_reader (reader, export_id);

CREATE SCHEMA outbound;
REVOKE ALL ON SCHEMA outbound FROM PUBLIC;
GRANT USAGE ON SCHEMA outbound TO cdp_outbound_reader;

-- 固定快照的層級看不到交易開始後的收回與封鎖：一律報錯，不回 0 列（會被讀取方當成功）
CREATE FUNCTION outbound.require_read_committed() RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY INVOKER
    SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_level text := current_setting('transaction_isolation');
BEGIN
    IF v_level IN ('read committed', 'read uncommitted') THEN
        RETURN true;
    END IF;
    RAISE EXCEPTION USING
        ERRCODE = '0A000',
        MESSAGE = format('outbound views require READ COMMITTED isolation, current isolation level is %s', v_level),
        HINT = 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED, or configure the client to use READ COMMITTED.';
END
$$;
REVOKE ALL ON FUNCTION outbound.require_read_committed() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION outbound.require_read_committed() TO cdp_outbound_reader;

-- 兩個 view 以擁有者權限讀底表。帳號以 session_user 判斷（SET ROLE 改不了），名稱與 OID 都要相符且還能登入；
-- 到期看查詢開始當下的資料庫時鐘（子查詢只算一次，不用交易時間或訊息送達時間）。
CREATE VIEW outbound.list WITH (security_barrier) AS
SELECT e.export_id    AS list_id,
       e.segment_name AS name,
       e.snapshot_at  AS taken_at,
       r.shared_at,
       e.expires_at,
       (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', c.v -> 'kind', 'key', c.v -> 'key',
                                                     'header', c.v -> 'header', 'data_type', c.v -> 'data_type')
                                  ORDER BY c.n), '[]'::jsonb)
          FROM jsonb_array_elements(e.columns) WITH ORDINALITY AS c(v, n)) AS columns
  FROM public.audience_export e
  JOIN public.audience_export_reader r ON r.export_id = e.export_id
 WHERE outbound.require_read_committed()
   AND e.status = 'READY'
   AND e.expires_at > (SELECT clock_timestamp())
   AND r.reader = session_user
   AND r.reader_oid = (SELECT p.oid FROM pg_catalog.pg_roles p WHERE p.rolname = session_user AND p.rolcanlogin);

-- 「被封鎖」的第三份寫法：兩個 NOT EXISTS 分別對應 SuppressionSql.suppressedProfileIds() 的兩段
-- （另有 suppressedAmong；改「被封鎖」的定義時三邊一起改）。
CREATE VIEW outbound.list_member WITH (security_barrier) AS
SELECT m.export_id AS list_id,
       m.row_no,
       m.identifiers,
       m.attributes
  FROM public.audience_export e
  JOIN public.audience_export_reader r ON r.export_id = e.export_id
  JOIN public.audience_export_member m ON m.export_id = e.export_id
 WHERE outbound.require_read_committed()
   AND e.status = 'READY'
   AND e.expires_at > (SELECT clock_timestamp())
   AND r.reader = session_user
   AND r.reader_oid = (SELECT p.oid FROM pg_catalog.pg_roles p WHERE p.rolname = session_user AND p.rolcanlogin)
   AND NOT EXISTS (SELECT 1 FROM public.suppression s
                    WHERE s.target_type = 'PROFILE' AND s.target_value = m.profile_id AND s.lifted_at IS NULL)
   AND NOT EXISTS (SELECT 1 FROM public.profile_identifier i
                     JOIN public.suppression s
                       ON s.target_type = i.id_type AND s.target_value = i.id_value AND s.lifted_at IS NULL
                    WHERE i.profile_id = m.profile_id);

GRANT SELECT ON outbound.list, outbound.list_member TO cdp_outbound_reader;
