# 契約：收件區（landing，v1，v0.4.0）

<!-- 送件方（ETL／轉接器）與核心之間唯一的真相：介面是 PostgreSQL 的表與 view，不是 HTTP。設計取捨見 docs/design/landing.md；DDL 正本 V12__landing.sql、V14__landing_event_failures.sql、V15__landing_limits.sql（v0.5.0），語意 spec 07 §12「V12」「V14」「V15」；規則 docs/domain/rules.md「收件區」 -->

- 連線：核心同一個 PostgreSQL 資料庫（主機、port、資料庫名由代管方給送件方；連線方式見設計「需調查」3）；schema `landing`
- 認證：每個送件方一個 DB 登入帳號（送件帳號），為群組角色 `cdp_landing_sender` 的成員；帳號名稱 = `source_id`（符合 `^[a-z][a-z0-9_]{2,62}$`）。建立與撤銷見 §5
- 時間：`TIMESTAMPTZ`；送件方填 `occurred_at` 一律帶時區（例 `2026-12-01T08:00:00+08:00`）
- 不帶 `tenant_id`（D-063）

## §1 送件方寫入的表（只有 `INSERT`／`COPY FROM`，只能指定下列欄位）

### `landing.profile_upsert`（客戶列）

| 欄位 | 型別 | 必填 | 規則（DB 擋 = 整個 INSERT／COPY 失敗；吸收擋 = 該列 `REJECTED`，見 §3） |
|---|---|---|---|
| `batch_id` | text | 是 | 送件方一次執行的代號（例 `dbt-2026-12-01T02`）；DB 擋：1–200 字 |
| `identifiers` | jsonb | 是 | 陣列，1–20 個 `{"type","value"}`；`type` 為 `EMAIL` `PHONE` `MEMBER_ID` `LINE_USER_ID` `DEVICE_ID`；`value` 依 `profiles.md` §1.1 正規化；吸收擋：不是陣列、0 個或超過 20 個、型別或格式不合 |
| `attributes` | jsonb | 否 | 物件；語意同 `profiles.md` §2 淺層合併（給的鍵覆寫、值 `null` 刪鍵、未給保留）；管理員把某個鍵指定為退訂欄位後，值變成退訂值就封鎖該客戶（v0.5.0，`suppression.md` §5；送件格式不變）；鍵 `^[a-z][a-z0-9_]*$`；合併後 ≤ 32 KB |
| `source_payload` | jsonb | 否 | 原始資料（轉接器用，核心不讀）；隨列一起清除 |

### `landing.event_import`（事件列）

| 欄位 | 型別 | 必填 | 規則 |
|---|---|---|---|
| `batch_id` | text | 是 | 同上 |
| `external_key` | text | 是 | 來源的自然鍵（例 `order_id`）；1–200 字、不可全空白、區分大小寫、不 trim；同一送件帳號的同一 `external_key` = 同一事件（§4） |
| `name` | text | 是 | `^[a-z][a-z0-9_]*$`（同 journey-engine §3.2） |
| `occurred_at` | timestamptz | 是 | 原始發生時間（spec 01 §6），不可填匯入時間；不得晚於 `submitted_at` + 5 分鐘 |
| `identifiers` | jsonb | 是 | 同客戶列 |
| `properties` | jsonb | 否 | 物件；序列化 ≤ 32 KB；不可含 U+0000 |
| `backfill` | boolean | 否（預設 `false`） | `true` = 回填歷史資料：寫入但不觸發旅程（§4） |
| `source_payload` | jsonb | 否 | 同上 |

- 其他欄位（`seq`、`source_id`、`submitted_at`、狀態欄位）送件方不可指定，指定即 `permission denied`：`seq` 自動遞增（處理順序）、`source_id` = 登入帳號名（`session_user`，`SET ROLE` 改不了）、`submitted_at` = 寫入交易開始時間
- 大小與字元（v0.5.0，#362、#364；DB 擋，以 `octet_length(<欄位>::text)` 計）：`identifiers` ≤ 32 KB、`attributes`／`properties` ≤ 64 KB、`source_payload` ≤ 256 KB、`external_key`／`name` ≤ 1 KB；`batch_id` 不可含控制字元。上表較嚴的內容規則仍在吸收時逐列 `REJECTED`
- 送件方沒有 `UPDATE`、`DELETE`、底表 `SELECT`；修正資料 = 再寫一列新的

## §2 送件方讀取的 view（只看得到自己帳號寫的列）

| view | 欄位 |
|---|---|
| `landing.profile_upsert_result` | `seq` `batch_id` `submitted_at` `status` `reason` `errors` `profile_id` `attempts` `processed_at` |
| `landing.event_import_result` | `seq` `batch_id` `external_key` `backfill` `submitted_at` `status` `reason` `errors` `profile_id` `event_id` `attempts` `processed_at` |
| `landing.batch_summary` | 每個 (`kind`, `batch_id`) 一列：`kind`（`PROFILE`／`EVENT`）、`total` `pending` `applied` `duplicate`（客戶列恆 0）`rejected` `conflict`（bigint）、`complete`（`pending = 0`）、`first_submitted_at`、`last_processed_at`、`min_occurred_at` `max_occurred_at`（只有 `EVENT`） |

- 判斷成敗：`complete = true` 後看 `rejected + conflict`；明細查 `*_result` 的 `reason`、`errors`。超過保留期的列已刪除，不再出現在任何 view（§6）
- `profile_id`、`event_id` 為核心產生的 ULID，送件方只用來對帳

## §3 狀態與原因

| `status` | 意義 | `reason` | 其他欄位 |
|---|---|---|---|
| `PENDING` | 尚未吸收，或事件列等客戶中 | null | `attempts` = 已嘗試次數。事件列：等客戶與處理失敗合計，只供參考，不拿來判斷放棄；客戶列沒有等待，`attempts` 就是連續處理失敗次數，達上限即放棄 |
| `APPLIED` | 已寫入核心 | null | `profile_id`；事件列另有 `event_id` |
| `DUPLICATE` | 事件列：同一事件已存在，未重複寫入 | null | `event_id`（`profile_id` 可為 null） |
| `REJECTED` | 未寫入 | `VALIDATION_FAILED`：欄位不合 §1；`PROFILE_NOT_FOUND`：事件列等滿 `CDP_LANDING_PROFILE_WAIT` 仍認不到客戶；`PROCESSING_FAILED`：核心處理錯誤**連續**失敗達 `CDP_LANDING_MAX_ATTEMPTS` 次（含第一次；間隔 `CDP_LANDING_RETRY_INTERVAL`）。等客戶不算失敗，等多久都不減少可重試次數 | `errors` |
| `CONFLICT` | 未寫入：識別碼分屬兩位以上客戶，不合併 | `IDENTIFIER_CONFLICT` | `errors` |

- `errors`：`FieldError[]`（`[{"field","message"}]`，同 journey-engine §5）；`field` 用本契約欄位路徑（例 `identifiers[1].value`、`attributes.Name`、`occurred_at`、`properties`）；`message` 不含輸入值、不含其他客戶的 ID；`PROFILE_NOT_FOUND`、`PROCESSING_FAILED` 為 `[]`
- 終態（非 `PENDING`）不再改變；`processed_at` = 進入終態的時間

## §4 吸收規則（核心每 `CDP_LANDING_POLL_INTERVAL` 取件；同一輪先客戶列、後事件列，各依 `seq`；事件列非回填優先）

| # | 情況 | 結果 |
|---|---|---|
| 1 | 客戶列：識別碼正規化後全部不屬於任何客戶 | 建新客戶（核心產生 `profile_id`），寫屬性與全部識別碼 → `APPLIED` |
| 2 | 客戶列：有的識別碼屬於同一位客戶、其餘不屬於任何人 | 合併屬性、補上新識別碼 → `APPLIED`（內容沒變也是 `APPLIED`，不推進 `updated_at`） |
| 3 | 客戶列或事件列：識別碼分屬兩位以上客戶 | `CONFLICT`，核心不寫入任何東西 |
| 4 | 事件列：同一 `source_id` ＋ `external_key` 的事件已存在 | `DUPLICATE`（先於認人判斷；`occurred_at`、內容不同也算重複） |
| 5 | 事件列：識別碼屬於一位客戶（其他識別碼不屬於任何人） | 寫入事件（不新增識別碼）→ `APPLIED`；`source_type = EXTERNAL_SYSTEM`、`context.trust_level = VERIFIED`、`received_at = submitted_at` |
| 6 | 事件列：識別碼都不屬於任何客戶 | 留 `PENDING`，每 `CDP_LANDING_RETRY_INTERVAL` 再認；自 `submitted_at` 起滿 `CDP_LANDING_PROFILE_WAIT` 仍認不到 → `REJECTED`（`PROFILE_NOT_FOUND`）。期間遇到處理錯誤另計（§3），等滿時仍在重試就先重試完。事件列不建客戶 |
| 7 | 事件列 `backfill = false` 寫入後 | 同 HTTP 攝取：照常觸發旅程；`occurred_at` 早於 `received_at` 超過 24 小時 = 遲到，只喚醒既有等待、不建旅程進度（spec 01 §6） |
| 8 | 事件列 `backfill = true` 寫入後 | 不建旅程進度、不喚醒等待中的旅程進度、不觸發目標與提前離開；事件留在資料層（客戶頁、之後的受眾） |

- 事件 ID：`event_id` = ULID 編碼（Crockford Base32、26 字、首字 0–7）的 SHA-256(UTF-8(`source_id` ＋ U+0000 ＋ `external_key`)) 前 16 位元組（大端序 128 位元整數）。與 HTTP 攝取共用去重（journey-engine §3.2）。向量（`source_id` = `etl_vector`）：

| `external_key` | `event_id` | 驗證 |
|---|---|---|
| `ORD-1001` | `473ETG24R77FPK9RRYNWSV353N` | 基本 |
| `ord-1001` | `1CRBMTQ0ZR8EK81DF4J76Z5Y78` | 區分大小寫 |
| U+0020 ＋ `ORD-1001`（前有一個空白） | `4QJT18QYMC4HHDJ2S74D3V4JTW` | 不 trim |
| `訂單-001` | `4YJF90AZ50PY9TSYGM6QBVTH9Q` | UTF-8 |
| `x` | `1P2QM7KMQRP8FBY2W3CEEWDA0V` | 最短 |
| `a` 重複 200 次 | `3MHZFB109HTKSJ0T25F2D6XHA5` | 長度上限 |

- 同一位客戶的寫入照 `seq` 生效；同批內同一客戶出現多列，後列覆寫前列的同名屬性

## §5 送件帳號（代管方維運操作，不提供 API 或畫面）

| 動作 | 做法 | 效果 |
|---|---|---|
| 建立 | `tools/landing/` 的腳本，以核心資料庫擁有者執行，給帳號名稱；產生隨機密碼只顯示一次 | `LOGIN`、成員 `cdp_landing_sender`、連線數上限與 `statement_timeout`（見設計「自行決定」） |
| 撤銷 | 同目錄腳本 | `NOLOGIN` 並中斷該帳號現有連線；已寫入的列照常吸收；之後連線失敗 |
| 換密碼 | 同目錄腳本 | 舊密碼立即失效 |

- 連線（v0.5.0，#363）：送件方一律 `sslmode=verify-full`；代管方以 `hostssl` 與 `pg_hba.conf` 限定送件帳號只能連核心資料庫（同叢集其他資料庫的 `CONNECT` 不由本契約的 migration 管）
- 送件帳號不能建暫存表（v0.5.0，#365）：`CREATE TEMP TABLE` → `permission denied`
- 送件帳號只有 §1 的欄位級 `INSERT` 與 §2 的 `SELECT`；`public` 與其他 schema 的資料表、`landing` 底表的 `SELECT`、`UPDATE`、`DELETE`、`CREATE` 一律 `permission denied`

## §6 保留與清理

| 列 | 刪除時機 |
|---|---|
| `APPLIED`、`DUPLICATE` | `processed_at` 超過 `CDP_LANDING_RETENTION` |
| `REJECTED`、`CONFLICT` | `processed_at` 超過 `CDP_LANDING_FAILED_RETENTION` |
| `PENDING` | 不刪 |

- 刪除只影響收件區；已寫入核心的客戶與事件不受影響

## §7 範例

```sql
-- 以送件帳號 etl_crm 連線
INSERT INTO landing.profile_upsert (batch_id, identifiers, attributes)
VALUES ('crm-20261201', '[{"type":"EMAIL","value":" Amy@Example.com "}]', '{"name":"Amy","tier":"gold"}');
INSERT INTO landing.event_import (batch_id, external_key, name, occurred_at, identifiers, properties)
VALUES ('crm-20261201', 'ORD-1001', 'order_completed', '2026-12-01T10:00:00+08:00',
        '[{"type":"EMAIL","value":"amy@example.com"}]', '{"amount": 1580}');
SELECT kind, total, applied, duplicate, rejected, conflict, complete
FROM landing.batch_summary WHERE batch_id = 'crm-20261201';
--  PROFILE | 1 | 1 | 0 | 0 | 0 | t
--  EVENT   | 1 | 1 | 0 | 0 | 0 | t
-- 同一批重送 → 客戶列 APPLIED（同一 profile_id、不建新客戶），事件列 DUPLICATE（同一 event_id）
SELECT seq, status, reason, errors FROM landing.event_import_result WHERE batch_id = 'crm-20261201' AND status <> 'APPLIED';
--  12 | REJECTED | VALIDATION_FAILED | [{"field": "identifiers[0].value", "message": "格式不正確"}]
```
