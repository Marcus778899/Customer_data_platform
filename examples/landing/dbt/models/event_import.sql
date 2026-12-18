{{ config(
    alias='event_import',
    columns=['batch_id', 'external_key', 'name', 'occurred_at', 'identifiers', 'properties']
) }}

-- 事件列。external_key 是來源自然鍵，重跑時必須不變；occurred_at 用事件原本的發生時間（帶時區）。
-- 回填歷史資料：加上 backfill 欄位（columns 與 select 各加一欄，值為 true）即可，回填事件不觸發旅程。
select
    '{{ var("batch_id", "dbt-example") }}'::text as batch_id,
    v.external_key,
    'order_completed'::text as name,
    v.occurred_at,
    jsonb_build_array(jsonb_build_object('type', 'EMAIL', 'value', 'amy.sample@example.com')) as identifiers,
    jsonb_build_object('amount', v.amount) as properties
from (
    values
        ('ORD-1001'::text, now() - interval '2 minutes', 1580),
        ('ORD-1002'::text, now() - interval '1 minute', 300)
) as v (external_key, occurred_at, amount)
