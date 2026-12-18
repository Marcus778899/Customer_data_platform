-- V14：事件列的連續處理失敗次數（docs/spec/07-database-schema.md §12「V14」、docs/contracts/landing.md §3）。
-- expand 型變更：只加欄位，不回填、不改 attempts；升級時仍是 PENDING 的列 failures = 0，從完整重試次數起算。
-- 舊版程式不讀此欄、可並存。不授權給送件角色（V12 的欄位級 INSERT 不含此欄）、不加進結果 view。
--
-- down（會失去失敗次數）：
--   ALTER TABLE landing.event_import DROP CONSTRAINT ck_event_import_failures;
--   ALTER TABLE landing.event_import DROP COLUMN failures;

ALTER TABLE landing.event_import
    ADD COLUMN failures INT NOT NULL DEFAULT 0,
    ADD CONSTRAINT ck_event_import_failures CHECK (failures >= 0);
