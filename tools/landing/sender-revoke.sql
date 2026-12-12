-- 撤銷送件帳號（landing.md §5）：NOLOGIN 並中斷該帳號現有連線；已寫入的列照常吸收，之後連線失敗。
--   psql -X -v ON_ERROR_STOP=1 -v sender=etl_crm -d <資料庫> -f tools/landing/sender-revoke.sql
-- 只處理 cdp_landing_sender 的成員（不會誤撤其他帳號）。執行者須能中斷該帳號的連線（超級使用者或 pg_signal_backend）。
-- 撤銷後帳號仍在（保留 source_id 對應）；要重用名稱須由維運先 DROP ROLE（先確認該帳號的列已吸收完）。
\set ON_ERROR_STOP on
SELECT set_config('landing.sender', :'sender', false) \gset

DO $$
DECLARE
    v_sender text := current_setting('landing.sender');
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_sender)
       OR NOT pg_has_role(v_sender, 'cdp_landing_sender', 'MEMBER') THEN
        RAISE EXCEPTION 'not a landing sender account';
    END IF;
    EXECUTE format('ALTER ROLE %I NOLOGIN', v_sender);
    PERFORM pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = v_sender;
    RAISE NOTICE 'sender=% revoked', v_sender;
END
$$;
