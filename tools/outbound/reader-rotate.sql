-- 換出件區帳號密碼（export.md §6）：舊密碼立即失效（新連線）；新密碼只在下方 NOTICE 顯示一次。
--   psql -X -v ON_ERROR_STOP=1 -v reader=agency_a -d <資料庫> -f tools/outbound/reader-rotate.sql
-- 用跑 V22 的同一個帳號執行。只接受出件區帳號（cdp_outbound_reader 的直接成員、不帶 ADMIN、非超級使用者、
-- 非執行者本身）。既有連線不中斷；懷疑外洩請先執行 reader-revoke.sql。已撤銷（NOLOGIN）的帳號不會被重新啟用。
\set ON_ERROR_STOP on
SELECT set_config('outbound.reader', :'reader', false) \gset

DO $$
DECLARE
    v_reader   text := current_setting('outbound.reader');
    v_password text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
BEGIN
    -- 資料庫預設 md5 時，PostgreSQL 18 的警告會帶整句 SQL（含明文密碼）；只影響這個交易
    SET LOCAL password_encryption = 'scram-sha-256';
    -- 密碼只靠下面的 NOTICE 顯示：設成 warning 時用戶端收不到
    SET LOCAL client_min_messages = notice;
    -- 只認直接成員且不帶 ADMIN（建立群組的帳號帶 ADMIN）；pg_has_role 對超級使用者一律成立，不可用
    IF v_reader = current_user OR v_reader = session_user OR NOT EXISTS (
        SELECT 1
        FROM pg_roles r
        JOIN pg_auth_members a ON a.member = r.oid
        WHERE r.rolname = v_reader
          AND NOT r.rolsuper
          AND a.roleid = 'cdp_outbound_reader'::regrole
        HAVING NOT bool_or(a.admin_option)
    ) THEN
        RAISE EXCEPTION 'not an outbound reader account';
    END IF;
    BEGIN
        EXECUTE format('ALTER ROLE %I PASSWORD %L', v_reader, v_password);
    EXCEPTION WHEN OTHERS THEN
        -- 原始錯誤的 CONTEXT 會帶整句 SQL（含密碼）
        RAISE EXCEPTION 'could not change password (SQLSTATE %): %', SQLSTATE, SQLERRM;
    END;
    RAISE NOTICE 'reader=% password=% (shown once)', v_reader, v_password;
END
$$;
