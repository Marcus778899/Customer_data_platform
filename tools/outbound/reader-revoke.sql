-- 撤銷出件區帳號（export.md §6）。用跑 V22 的同一個帳號執行，不可加 -1（--single-transaction）：
--   psql -X -v ON_ERROR_STOP=1 -v reader=agency_a -d <資料庫> -f tools/outbound/reader-revoke.sql
-- 前提：執行者能中斷該帳號的連線。核心帳號不是超級使用者時，先由超級使用者執行一次
--   GRANT pg_signal_backend TO <核心帳號>;
-- 分兩步、各自提交：(1) NOLOGIN：從這一刻起不能再登入，還連著的之後查詢讀到 0 列；(2) 中斷全部連線並確認沒有剩下。
-- (2) 失敗時明確報錯、結束碼非 0，(1) 照樣有效，補好權限後可以重跑。
-- 只處理出件區帳號（cdp_outbound_reader 的直接成員、不帶 ADMIN、非超級使用者、非執行者本身），其他一律失敗。
-- 撤銷後帳號仍在；要重用名稱須由維運先 DROP ROLE（重建的是另一個帳號，名單要重新放）。
\set ON_ERROR_STOP on
SELECT set_config('outbound.reader', :'reader', false) \gset

DO $$
DECLARE
    v_reader text := current_setting('outbound.reader');
BEGIN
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
    EXECUTE format('ALTER ROLE %I NOLOGIN', v_reader);
END
$$;

DO $$
DECLARE
    v_reader text := current_setting('outbound.reader');
    v_empty  int := 0;
BEGIN
    -- 中斷只是送訊號，且 NOLOGIN 提交前正在登入的連線可能稍後才出現：連續幾次都沒有才算清完（最多約 15 秒）
    FOR i IN 1..150 LOOP
        -- 交易內第一次讀的結果會被快取，要清掉才看得到現況
        PERFORM pg_stat_clear_snapshot();
        IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE usename = v_reader) THEN
            v_empty := 0;
            BEGIN
                PERFORM pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = v_reader;
            EXCEPTION WHEN insufficient_privilege THEN
                RAISE EXCEPTION 'account is NOLOGIN, but its connections could not be terminated: % (grant pg_signal_backend to the executing role, then run this script again)', SQLERRM;
            END;
        ELSE
            v_empty := v_empty + 1;
            EXIT WHEN v_empty >= 5;
        END IF;
        PERFORM pg_sleep(0.1);
    END LOOP;
    IF v_empty < 5 THEN
        RAISE EXCEPTION 'account is NOLOGIN, but some connections are still open; run this script again';
    END IF;
    RAISE NOTICE 'reader=% revoked', v_reader;
END
$$;
