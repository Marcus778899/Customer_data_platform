{{ config(
    alias='profile_upsert',
    columns=['batch_id', 'identifiers', 'attributes']
) }}

-- 客戶列。batch_id 預設固定，同一批重跑會得到同一位客戶；每次執行要新批次時：dbt build --vars '{batch_id: dbt-2026-12-01T02}'
select
    '{{ var("batch_id", "dbt-example") }}'::text as batch_id,
    jsonb_build_array(jsonb_build_object('type', 'EMAIL', 'value', 'amy.sample@example.com')) as identifiers,
    jsonb_build_object('name', 'Amy', 'tier', 'gold') as attributes
