APPROVE ff8585d

# landing-e2e review（PR #344，head ff8585d）

對照：派工單 `.agent/tasks/landing-e2e.md`（含兩段追加）、`docs/contracts/landing.md` §1–§7、`docs/design/landing.md`、`V12__landing.sql` 的 GRANT、`tools/landing/sender-create.sql`、worker 回報、qa 證據（PASS ff8585d，CI run 50212131364：895 tests、0 失敗）。
CI 的 Coverage of changed lines 因 `examples/landing/airflow/landing_example_dag.py` 失敗，照 manager 說明由 coverage-exempt-examples（PR #349）處理，不算本單問題。

## 範圍
- 變更：`examples/landing/**`、`compose.yaml`、qa 的驗收測試 4 檔。沒動 `api/src/main`、`tools/landing`、`docs/`、`.github/`。
- `compose.yaml`：test 服務只多一行 `./examples:/workspace/examples:ro` 和一行註解，跟追加段授權的一樣，寫法同 `./tools/landing`。沒有可寫掛載、socket 或 privileged。

## 送件帳號權限（沒放寬）
- `dbt/macros/landing_insert.sql`：只執行 `insert into {{ this }} (<config 指定的欄位>) <模型 SELECT>`，接著 commit，回傳空 relations。沒有 CREATE、暫存表、底表 SELECT、MERGE、DELETE，跟 V12 的欄位級 `GRANT INSERT` 對得上。兩個模型列的欄位都在 §1 可寫欄位內（沒有 `seq`、`source_id`、`submitted_at`）。
- 驗收用的帳號是 `CREATE ROLE … LOGIN … IN ROLE cdp_landing_sender`（LandingE2eBase:137），權限跟 `sender-create.sql` 一樣，只有群組角色。所以 dbt 測試是用最小權限通過的，需調查 2 的實測結論是「用自訂 materialization，dbt 只靠欄位級 INSERT 就能寫入，不用改兩段式」。
- README §1 寫明送件帳號不能 UPDATE、DELETE、讀底表，也寫了 materialization 為什麼存在，以及一般的 table、view、incremental 不能用。客戶不會被誤導去要建表權限。

## 沒有寫死連線資訊
- `dbt/profiles.yml` 全部用 `env_var('DBT_HOST'|'DBT_PORT'|'DBT_DBNAME'|'DBT_USER'|'DBT_PASSWORD')`。
- Airflow 只引用 Connection `landing_sender`，SQL 檔裡也沒有連線資訊。
- 範例裡的 email 是 `example.com` 示範值，沒有密碼、主機或 IP。

## 跟契約一致
- 欄位、必填、格式、`occurred_at` 不能晚於寫入時間超過 5 分鐘、系統欄位寫了會 `permission denied`：跟 §1 一致。
- 查結果：`batch_summary` 的欄位、`complete` 的意思、先看 complete 再看 rejected＋conflict、`*_result` 的 `seq status reason errors`：跟 §2、§7 一致。
- 狀態與原因：README 狀態表的 PENDING、APPLIED、DUPLICATE、REJECTED（VALIDATION_FAILED、PROFILE_NOT_FOUND、PROCESSING_FAILED）、CONFLICT，跟 §3 一致。
- 重送：事件列以 `external_key` 去重、結果 DUPLICATE、不再觸發旅程；客戶列結果 APPLIED、仍是同一位客戶。並提醒 `external_key` 要用穩定的自然鍵。跟 §4 #2、#4 一致。
- 回填不觸發旅程、不喚醒等待：跟 §4 #8 一致。同批先處理客戶列、事件列可以等客戶：跟 §4 本文、#6 一致。保留 7／30 天：跟 §6、D-096 一致。
- 範例跟驗收測試約定一致（追加段：字面值、1580／300、相對時間、dbt 根目錄、不依賴 `dbt deps`）。
- 3 條驗收條件 CI 全綠（SqlExamples 2、DbtExample 1、ExamplesContent 3）。qa 第 1 輪的 FAIL 是測試第 39 行斷言比 profiles 契約嚴，已改成照契約斷言，沒動到範例。

## Airflow DAG
- import 路徑與用法（`SQLExecuteQueryOperator` 加 `template_searchpath`、`SqlSensor` 加 `bool_and(complete)`、`mode="reschedule"`）qa 已經用官方文件核對過。批次還沒有列時，`bool_and` 是 NULL，sensor 會繼續等，不會誤判完成。

## qa 兩點建議：本單不修
| 建議 | 判斷 | 理由 |
|---|---|---|
| `dbt_project.yml` 的 `target-path`／`log-path` 寫死 `/tmp/landing-example/…` | 不修 | 驗收測試把專案複製進非 root 映像的 `/dbt` 後直接 `dbt build`，沒有帶 `--target-path`。改掉這兩行要動 lock 的測試，或冒險讓 CI 寫入失敗。檔裡已經註明可以改。在 Windows 上這個路徑會落在磁碟根目錄的 `\tmp`，dbt 仍然能跑，不算錯 |
| SqlSensor 與 `03_check_batch.sql` 綁死 `batch_id = 'sql-example'` | 不修 | 純 SQL 範例要能直接用 psql 執行，所以不能用 Jinja 樣板。只改 01／02、忘了改 sensor 的話，sensor 會等到 600 秒逾時然後失敗，看得到錯誤，不會誤報成功。README §5 已經說範例值要換成自己的 |

建議 manager 開一張 minor backlog（只改 README）：(1) §5 說明 dbt 可以用 `--target-path`／`--log-path` 或 `DBT_TARGET_PATH`／`DBT_LOG_PATH` 改產出位置；(2) §5 說明改 `batch_id` 時 01、02、03 和 DAG 的 sensor 要一起改，正式排程可以改用 Airflow 樣板，例如 `{{ ds }}`；(3) README 開頭引用 repo 內部路徑 `docs/contracts/landing.md`，客戶手上可能沒有這份 repo，可以改成「詳細定義向代管方索取」，或者讓本指南自己就夠完整（現在其實已經夠了）。

## 問題數：0
