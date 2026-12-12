-- 建立送件帳號（landing.md §5；設計做法 #10）。維運操作，以核心資料庫擁有者執行，不開 API：
--   psql -X -v ON_ERROR_STOP=1 -v sender=etl_crm -d <資料庫> -f tools/landing/sender-create.sql
-- sender = 帳號名稱 = source_id，須符合 ^[a-z][a-z0-9_]{2,62}$。帳號已存在時失敗。
-- 密碼由兩個 gen_random_uuid() 串接（64 個十六進位字元），只在下方 NOTICE 顯示一次，請立即交給送件方保管。
-- 帳號：LOGIN、cdp_landing_sender 成員、連線數上限 5、statement_timeout 5min。
\set ON_ERROR_STOP on
SELECT set_config('landing.sender', :'sender', false) \gset

DO $$
DECLARE
    v_sender   text := current_setting('landing.sender');
    v_password text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
BEGIN
    IF v_sender !~ '^[a-z][a-z0-9_]{2,62}$' THEN
        RAISE EXCEPTION 'sender name must match ^[a-z][a-z0-9_]{2,62}$';
    END IF;
    EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L CONNECTION LIMIT 5 IN ROLE cdp_landing_sender',
                   v_sender, v_password);
    EXECUTE format('ALTER ROLE %I SET statement_timeout = %L', v_sender, '5min');
    RAISE NOTICE 'sender=% password=% (shown once)', v_sender, v_password;
END
$$;
