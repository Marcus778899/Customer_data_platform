# 收件區送件指南

把客戶與事件資料送進平台，只需要對 PostgreSQL 的 `landing` schema 寫入（`INSERT` 或 `COPY FROM`）。
沒有 HTTP API、不直接寫平台的核心表。欄位與狀態的完整定義見 `docs/contracts/landing.md`。

本目錄的範例：

| 路徑 | 內容 |
|---|---|
| `sql/` | 純 SQL：客戶列、事件列、查批次結果（依檔名順序執行） |
| `dbt/` | dbt 專案：同一批資料用 dbt 寫入 |
| `airflow/` | Airflow DAG：依序執行 `sql/` 的同一批 SQL，再等批次完成 |

## 1. 連線

代管方會給你一組送件帳號（帳號名稱就是 `source_id`）、密碼、主機、port 與資料庫名稱。
範例一律從環境變數或連線設定讀取，不把帳密或主機寫進檔案：

- dbt：`DBT_HOST`、`DBT_PORT`、`DBT_DBNAME`、`DBT_USER`、`DBT_PASSWORD`
- Airflow：Connection `landing_sender`
- psql：自行填入代管方給的連線資訊

### 加密與憑證

一律使用 `sslmode=verify-full`：連線加密，並驗證伺服器憑證與主機名。libpq 的預設值 `prefer` 不驗證憑證、
還可能退回明文，送出的個資會被中間人讀取或竄改。

憑證位置：把代管方給的 CA 憑證存成 `~/.postgresql/root.crt`（Windows：`%APPDATA%\postgresql\root.crt`），
psql 與 dbt 會自動讀取；放在別處就用 `PGSSLROOTCERT`（或連線參數 `sslrootcert`）指向它。
主機要填憑證上的名稱，不能改填 IP。

| 工具 | 寫法 |
|---|---|
| psql | `PGSSLMODE=verify-full PGSSLROOTCERT=/path/to/root.crt psql -h <主機> -p <port> -d <資料庫> -U <帳號>` |
| dbt | `dbt/profiles.yml` 的 `sslmode` 讀 `DBT_SSLMODE`，沒設就是 `verify-full`；`disable` 只用在沒開 TLS 的本機測試庫 |
| Airflow | Connection `landing_sender` 的 Extra：`{"sslmode": "verify-full", "sslrootcert": "/path/to/root.crt"}`（路徑是 worker 上的檔案） |

送件帳號只能：對下列兩張表 `INSERT` 指定的欄位、`SELECT` 自己寫的列的結果 view。
不能 `UPDATE`、`DELETE`、讀底表或讀平台其他資料；要修正資料，就再寫一列新的。

## 2. 寫什麼

### 客戶列：`landing.profile_upsert`

| 欄位 | 必填 | 說明 |
|---|---|---|
| `batch_id` | 是 | 一次送件的代號（1 到 200 字），例 `dbt-2026-12-01T02` |
| `identifiers` | 是 | JSON 陣列，1 到 20 個 `{"type","value"}`；type 為 `EMAIL`、`PHONE`、`MEMBER_ID`、`LINE_USER_ID`、`DEVICE_ID` |
| `attributes` | 否 | JSON 物件；給的鍵覆寫、值為 `null` 刪除該鍵、沒給的保留；鍵名為小寫英數與底線 |
| `source_payload` | 否 | 原始資料備查，核心不讀 |

識別碼全部不屬於任何客戶就建立新客戶；有的屬於同一位客戶就合併屬性並補上新識別碼；
識別碼分屬兩位以上客戶不會合併，該列標為 `CONFLICT`。客戶頁與 API 會依個資規則遮罩 email 等欄位，送件結果請以 `landing` 的 view 對帳。

### 事件列：`landing.event_import`

| 欄位 | 必填 | 說明 |
|---|---|---|
| `batch_id` | 是 | 同上 |
| `external_key` | 是 | 來源的自然鍵（例：訂單編號），1 到 200 字、區分大小寫；同一送件帳號的同一 `external_key` 就是同一筆事件 |
| `name` | 是 | 事件名稱，小寫英文開頭，其後小寫英數與底線（例 `order_completed`） |
| `occurred_at` | 是 | 事件原本發生的時間，帶時區（例 `2026-12-01T08:00:00+08:00`）；不要填匯入時間，也不能比寫入時間晚超過 5 分鐘 |
| `identifiers` | 是 | 同客戶列；事件只掛已認得的客戶，認不到會等一段時間再放棄 |
| `properties` | 否 | JSON 物件（例 `{"amount": 1580}`），旅程的事件篩選會讀這裡 |
| `backfill` | 否 | 預設 `false`；`true` 表示回填歷史資料 |
| `source_payload` | 否 | 同上 |

`seq`、`source_id`、`submitted_at` 與狀態欄位由系統填，指定會被拒絕（`permission denied`）。

### 大小與字元上限

超過下列任一項，寫入當下就被資料庫拒絕（check constraint），同一句 `INSERT`／`COPY` 的列全部不寫入。
大小以該欄轉成文字後的 UTF-8 位元組數計。

| 欄位 | 上限 |
|---|---|
| `identifiers` | 32 KB |
| `attributes`、`properties` | 64 KB |
| `source_payload` | 256 KB |
| `external_key`、`name` | 1 KB |
| `batch_id` | 不可含換行、tab 等控制字元 |

這只是寫入的上限；上表各欄較嚴的內容規則仍在處理時逐列檢查，不合的列標為 `REJECTED`。

## 3. 批次、重送與回填

- 批次：同一次執行寫入的列用同一個 `batch_id`；之後用批次查成敗。
- 重送：同一批資料可以放心重跑或再送。事件列用 `external_key` 去重，重複的列結果是 `DUPLICATE`、不會重複寫入、也不會再觸發旅程；
  客戶列重送是 `APPLIED`，仍是同一位客戶。所以 `external_key` 必須是穩定的來源自然鍵，不要用亂數或時間產生。
- 回填：歷史資料補進來時，事件列設 `backfill = true`。回填的事件會寫入、出現在客戶頁，但不會觸發旅程、不喚醒等待中的旅程進度。
  沒有設回填的事件會照常觸發旅程。
- 大批回填要一次送完：同一次執行連續寫完，不要拆成多次、隔一段時間分送。平台之後讓受眾觸發旅程時，
  是以單次重算新進受眾的人數判斷要不要暫停、等管理員確認；分散送可能每次都低於門檻而不暫停，客戶就直接進入旅程。
- 順序：客戶列先於事件列處理；事件列若暫時認不到客戶會留在 `PENDING` 等待，所以客戶列與事件列放在同一批送也可以。
  等太久仍認不到會被標為 `REJECTED`（`PROFILE_NOT_FOUND`）。

## 4. 查結果

寫入後核心會在幾秒內取件處理。只看得到自己帳號寫的列。

```sql
-- 批次彙整：complete = true（沒有 PENDING）之後再看 rejected 與 conflict
SELECT kind, total, applied, duplicate, rejected, conflict, complete
FROM landing.batch_summary WHERE batch_id = 'my-batch';

-- 明細：沒成功的列與原因
SELECT seq, status, reason, errors FROM landing.event_import_result
WHERE batch_id = 'my-batch' AND status <> 'APPLIED';
SELECT seq, status, reason, errors FROM landing.profile_upsert_result
WHERE batch_id = 'my-batch' AND status <> 'APPLIED';
```

| `status` | 意思 |
|---|---|
| `PENDING` | 還沒處理，或事件列在等客戶 |
| `APPLIED` | 已寫入 |
| `DUPLICATE` | 事件已存在，未重複寫入 |
| `REJECTED` | 未寫入：`reason` 為 `VALIDATION_FAILED`（欄位不合規則，`errors` 指出哪個欄位）、`PROFILE_NOT_FOUND`、`PROCESSING_FAILED` |
| `CONFLICT` | 未寫入：識別碼分屬兩位以上客戶 |

處理完的列（終態）不會再改變。成功的列保留 7 天、失敗的列保留 30 天後刪除，刪除不影響已寫入平台的資料。

## 5. 範例怎麼用

- 純 SQL：把 `sql/` 的檔案依序在送件帳號連線上執行；範例資料（`amy.sample@example.com`、`order_completed`）換成自己的。
- dbt：`dbt build --project-dir dbt --profiles-dir dbt`（先設好 `DBT_*` 環境變數，不需要 `dbt deps`）。
  送件帳號沒有建表權限，所以專案用自訂 materialization `landing_insert`（`dbt/macros/`），
  只執行 `INSERT INTO landing.<表> (<欄位>) SELECT …`。一般的 table、view、incremental 不能用。
  再跑一次就是同一批重送；要新批次：`--vars '{batch_id: dbt-2026-12-01T02}'`。
- Airflow：`airflow/landing_example_dag.py` 依序執行 `sql/` 的三個檔案（寫客戶、寫事件、查批次）；
  Connection `landing_sender` 在 Airflow 裡設定，DAG 不含帳密或主機。
