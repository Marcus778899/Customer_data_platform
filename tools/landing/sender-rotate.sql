-- 換送件帳號密碼（landing.md §5）：舊密碼立即失效（新連線）；新密碼只在下方 NOTICE 顯示一次。
--   psql -X -v ON_ERROR_STOP=1 -v sender=etl_crm -d <資料庫> -f tools/landing/sender-rotate.sql
-- 帳號名稱須是 cdp_landing_sender 的成員，否則失敗。既有連線不中斷；懷疑外洩請先執行 sender-revoke.sql。已撤銷（NOLOGIN）的帳號不會被重新啟用。
\set ON_ERROR_STOP on
SELECT set_config('landing.sender', :'sender', false) \gset

DO $$
DECLARE
    v_sender   text := current_setting('landing.sender');
    v_password text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_sender)
       OR NOT pg_has_role(v_sender, 'cdp_landing_sender', 'MEMBER') THEN
        RAISE EXCEPTION 'not a landing sender account';
    END IF;
    EXECUTE format('ALTER ROLE %I PASSWORD %L', v_sender, v_password);
    RAISE NOTICE 'sender=% password=% (shown once)', v_sender, v_password;
END
$$;
