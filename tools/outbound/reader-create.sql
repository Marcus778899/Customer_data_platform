-- 建立出件區帳號（export.md §6）。維運操作，不開 API；用跑 V22 的同一個帳號（核心資料庫擁有者）執行：
--   psql -X -v ON_ERROR_STOP=1 -v reader=agency_a -d <資料庫> -f tools/outbound/reader-create.sql
-- reader = 帳號名稱，須符合 ^[a-z][a-z0-9_]{2,62}$。名稱已存在（含送件帳號）、或資料庫仍對 PUBLIC 開放
-- TEMPORARY 時失敗、什麼都不建。
-- 密碼由兩個 gen_random_uuid() 串接（64 個十六進位字元），只在下方 NOTICE 顯示一次，請立即交給讀取方保管。
-- 帳號：LOGIN、cdp_outbound_reader 成員、連線數上限 5；statement_timeout 與 idle_in_transaction_session_timeout
-- 各 5min、預設唯讀交易、default_transaction_isolation = read committed、enable_nestloop = off。一開始讀不到任何名單。
-- enable_nestloop = off：資料庫會以為按人封鎖幾乎沒有列，view 可能選逐一比對，大名單用 cursor 或分段讀要幾十秒以上。
-- client_min_messages 固定 notice：執行者或資料庫設成 warning 時，密碼那行否則不會顯示。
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
    IF v_reader !~ '^[a-z][a-z0-9_]{2,62}$' THEN
        RAISE EXCEPTION 'reader name must match ^[a-z][a-z0-9_]{2,62}$';
    END IF;
    IF has_database_privilege('public', current_database(), 'TEMPORARY') THEN
        RAISE EXCEPTION 'PUBLIC still has TEMPORARY on this database; revoke it first (see README)';
    END IF;
    -- 失敗時另丟一次：原始錯誤的 CONTEXT 會帶整句 SQL（含密碼）
    BEGIN
        EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L CONNECTION LIMIT 5 IN ROLE cdp_outbound_reader',
                       v_reader, v_password);
        EXECUTE format('ALTER ROLE %I SET statement_timeout = %L', v_reader, '5min');
        EXECUTE format('ALTER ROLE %I SET idle_in_transaction_session_timeout = %L', v_reader, '5min');
        EXECUTE format('ALTER ROLE %I SET default_transaction_read_only = on', v_reader);
        EXECUTE format('ALTER ROLE %I SET default_transaction_isolation = %L', v_reader, 'read committed');
        EXECUTE format('ALTER ROLE %I SET enable_nestloop = off', v_reader);
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'could not create reader account (SQLSTATE %): %', SQLSTATE, SQLERRM;
    END;
    RAISE NOTICE 'reader=% password=% (shown once)', v_reader, v_password;
END
$$;
