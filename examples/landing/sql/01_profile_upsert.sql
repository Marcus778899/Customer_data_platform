-- 範例 1：寫入客戶列（landing.profile_upsert）
-- 以送件帳號連線執行；同一批重送會得到同一位客戶（不建新客戶）。
INSERT INTO landing.profile_upsert (batch_id, identifiers, attributes)
VALUES (
    'sql-example',
    '[{"type":"EMAIL","value":"amy.sample@example.com"}]',
    '{"name":"Amy","tier":"gold"}'
);
