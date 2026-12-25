PASS ff8585d

# landing-e2e 驗證（PR #344，head ff8585d）

本機限制：Docker 驗收被 hook 擋、sandbox 內不能跑 make／mvnw，依指示以 PR CI 為準：run 50212131364（head ff8585d，工作目錄 HEAD 相同）。log 以 `gh run view 50212131364 --job 154859077776 --log` 自己取回。

## CI（`gh pr checks 344`）
- Changes pass；Security pass；Check fail，唯一失敗的步驟是 Coverage of changed lines，其餘（Lint、Test with coverage）success。
- Coverage 步驟原文：`錯誤：這些程式檔不在覆蓋率報告裡，改到它們的 PR 會被擋：examples/landing/airflow/landing_example_dag.py`。這是 Airflow 範例 DAG（Python）不在 JaCoCo／覆蓋率報告內，由另一張單 coverage-exempt-examples 處理，不算本單問題；該單合併前 Check 會是紅的，合併本 PR 需等它或由 manager 處置。

## 測試（Test with coverage，原文）
```
Tests run: 3, Failures: 0, Errors: 0, Skipped: 0 -- in com.cdp.acceptance.landinge2e.ExamplesContentAcceptanceTest
Tests run: 2, Failures: 0, Errors: 0, Skipped: 0 -- in com.cdp.acceptance.landinge2e.SqlExamplesAcceptanceTest
Tests run: 1, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 20.22 s -- in com.cdp.acceptance.landinge2e.DbtExampleAcceptanceTest
Tests run: 895, Failures: 0, Errors: 0, Skipped: 0
```
無 skip／xfail／only。SqlExamplesAcceptanceTest 通過代表第 39 行（已改為依 profiles 契約斷言 EMAIL 識別碼 masked=true）之後的斷言都跑到：事件 2 筆、name 相符、backfill=false、amount 300 與 1580、軌跡 API 恰好 1 筆 WAITING、dispatcher.runOnce() 後仍 1 筆。上一輪的唯一問題（測試斷言比契約嚴）已解。

## 驗收條件逐條
1. 純 SQL 寫入、batch_summary 完成、客戶／軌跡 API 看得到、場景一被觸發：通過（SqlExamplesAcceptanceTest.sqlExamples_landCustomerAndEvents_andTriggerScenarioOne）。
2. 同一帳號用 dbt 寫入，結果同上：通過（DbtExampleAcceptanceTest，用 `ghcr.io/dbt-labs/dbt-postgres:1.9.0`）。
3. 同一批重送不重複建立：通過（sqlExamples_resendSameBatch_doesNotDuplicate；dbt 重跑不重複）。
4. 送件指南寫清楚欄位、批次、重送、回填、查結果，無寫死帳密或主機：通過（ExamplesContentAcceptanceTest 3 個綠；上一輪已讀 README 與 grep `examples/`，ff8585d 相對 ac8606e 範例只多 README 一句遮罩／對帳說明，無新增寫死值；dbt profiles.yml 全用 `env_var('DBT_*')`，Airflow 用 Connection `landing_sender`）。

## open_questions 三項
- dbt 只靠欄位級 INSERT：實測可行。`DbtExampleAcceptanceTest` 以 `tools/landing` 建的送件帳號執行 dbt，成功寫入客戶與事件，靠 `examples/landing/dbt/macros/landing_insert.sql` 自訂 materialization 只執行 `INSERT INTO landing.<表> (<欄位>) SELECT …`；不需改兩段式。`git diff develop...HEAD --stat` 未動 `tools/landing`、`api/src/main`、`docs/`、`.github/`，送件帳號權限沒放寬。
- dbt-postgres 映像：`ghcr.io/dbt-labs/dbt-postgres:1.9.0` 在 CI 拉得到（`Pull complete. 10 layers ... 203 MB`）、容器啟動，不需換。
- Airflow DAG import 路徑：對照官方文件（context7，apache-airflow-providers-common-sql／postgres 文件）確認 `from airflow.providers.common.sql.operators.sql import SQLExecuteQueryOperator`、`from airflow.providers.common.sql.sensors.sql import SqlSensor` 都正確；`SQLExecuteQueryOperator(conn_id=…, sql="檔名.sql")` 搭配 `template_searchpath` 是文件範例的用法（`.sql` 是 template_ext）；SqlSensor 以第一格真值判定，`bool_and(complete)` 合用，`mode="reschedule"`、`poke_interval`、`timeout` 為合法參數；`DAG(schedule=None, …)` 為 Airflow 2.4+ 寫法。DAG 不在 CI 執行（派工單本就不要求），我另用 py_compile 確認語法（上一輪）。

## 其他
- 範圍：變更只在 `examples/landing/**`、驗收測試、`compose.yaml` 一行唯讀掛載（派工單追加有授權）。
- 問題數量：0。

## 建議（不列 FAIL）
- `dbt_project.yml` 的 target-path／log-path 寫死 `/tmp/landing-example/...`，Windows 本機執行 dbt 需改；指南可提一句。
- SqlSensor 與 `03_check_batch.sql` 綁 `batch_id = 'sql-example'`，使用者改 batch_id 時要同步改，指南可加一句。
- 範例 DAG 因不在覆蓋率報告被擋，見 coverage-exempt-examples。
