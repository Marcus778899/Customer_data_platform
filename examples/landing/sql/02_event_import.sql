-- 範例 2：寫入事件列（landing.event_import）
-- external_key 是來源的自然鍵（例：訂單編號），重送時必須維持不變，核心才認得是同一筆事件。
-- occurred_at 是事件原本發生的時間（帶時區），不是匯入時間；這裡用相對現在的時間只為了示範。
INSERT INTO landing.event_import (batch_id, external_key, name, occurred_at, identifiers, properties)
VALUES
    ('sql-example', 'ORD-1001', 'order_completed', now() - interval '2 minutes',
     '[{"type":"EMAIL","value":"amy.sample@example.com"}]', '{"amount": 1580}'),
    ('sql-example', 'ORD-1002', 'order_completed', now() - interval '1 minute',
     '[{"type":"EMAIL","value":"amy.sample@example.com"}]', '{"amount": 300}');

-- 回填歷史資料：backfill = true 只寫入資料、不觸發旅程（事件留在客戶頁）。
-- INSERT INTO landing.event_import (batch_id, external_key, name, occurred_at, identifiers, backfill)
-- VALUES ('sql-example-backfill', 'ORD-0001', 'order_completed', '2026-01-05T10:00:00+08:00',
--         '[{"type":"EMAIL","value":"amy.sample@example.com"}]', true);
