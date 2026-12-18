-- 範例 3：查批次結果。complete = true（沒有 PENDING）之後，再看 rejected 與 conflict 是否為 0。
-- 明細在 landing.profile_upsert_result、landing.event_import_result 的 status、reason、errors。
SELECT kind, total, applied, duplicate, rejected, conflict, complete
FROM landing.batch_summary
WHERE batch_id = 'sql-example';
