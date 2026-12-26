-- V18：旅程固定的受眾版本（docs/spec/07-database-schema.md §12「V18」、docs/contracts/journeys.md §4.2；journey-audience-api，v0.5.0）。
-- expand 型變更：兩欄都有預設值，舊版程式照常寫入；既有列為 {}。內容 { "<segment_id>": <version> }，含間接引用。
-- 常數預設值，PostgreSQL 只改系統目錄、不重寫表。
--
-- down（另開 migration 時使用；用到受眾的旅程會失去固定版本，退版前須先停止這些旅程）：
--   ALTER TABLE journey_review DROP COLUMN audience_versions;
--   ALTER TABLE journey_definition DROP COLUMN audience_versions;

ALTER TABLE journey_definition ADD COLUMN audience_versions JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE journey_review ADD COLUMN audience_versions JSONB NOT NULL DEFAULT '{}'::jsonb;
