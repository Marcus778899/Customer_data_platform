-- 換送件帳號密碼（landing.md §5）：舊密碼立即失效（新連線）；新密碼只在下方 NOTICE 顯示一次。
--   psql -X -v ON_ERROR_STOP=1 -v sender=etl_crm -d <資料庫> -f tools/landing/sender-rotate.sql
-- 帳號須是送件帳號（cdp_landing_sender 的直接成員、不帶 ADMIN、非超級使用者、非執行者本身），否則失敗。
-- 既有連線不中斷；懷疑外洩請先執行 sender-revoke.sql。已撤銷（NOLOGIN）的帳號不會被重新啟用。
\set ON_ERROR_STOP on
SELECT set_config('landing.sender', :'sender', false) \gset

DO $$
DECLARE
    v_sender   text := current_setting('landing.sender');
    v_password text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
BEGIN
    -- 只認直接成員且不帶 ADMIN（建立群組的帳號帶 ADMIN）；pg_has_role 對超級使用者一律成立，不可用
    IF v_sender = current_user OR NOT EXISTS (
        SELECT 1
        FROM pg_roles r
        JOIN pg_auth_members a ON a.member = r.oid
        WHERE r.rolname = v_sender
          AND NOT r.rolsuper
          AND a.roleid = 'cdp_landing_sender'::regrole
        HAVING NOT bool_or(a.admin_option)
    ) THEN
        RAISE EXCEPTION 'not a landing sender account';
    END IF;
    EXECUTE format('ALTER ROLE %I PASSWORD %L', v_sender, v_password);
    RAISE NOTICE 'sender=% password=% (shown once)', v_sender, v_password;
END
$$;
