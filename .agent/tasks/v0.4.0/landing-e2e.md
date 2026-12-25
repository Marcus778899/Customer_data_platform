# 派工單 landing-e2e

- **類型**：feat
- **負責**：backend
- **目標**：提供送件方範例（純 SQL、dbt 專案、Airflow DAG、送件指南），並以端到端驗收證明用 dbt 或 SQL 寫入收件區後，幾秒內出現在客戶頁與軌跡頁
- **背景**：
  - 收件區的客戶列與事件列吸收都已合併（PR #327、#334）；收件區沒有畫面，本單是整合單，不另開前後端整合
  - 需調查 2 沒有結論（`docs/research/landing-design.md`）：dbt 只有欄位級 `INSERT`、沒有目標表 `SELECT` 時 append 能不能寫，要靠本單驗收實測。寫不進去就照設計「風險」改兩段式（dbt 寫自己的 schema，再以 `INSERT … SELECT` 送件），契約不變；不可為此放寬送件帳號權限，回報寫明實測結果
  - Airflow DAG 只執行它引用的同一批 SQL，不在驗收裡跑 Airflow；本機 Docker 驗收會被 hook 擋，以 PR CI 為準，回報照實寫
- **設計依據**：`docs/design/landing.md`（派工順序 landing-e2e、威脅與對策、風險）；`docs/contracts/landing.md`；`docs/domain/rules.md`「收件區」；縮減版場景一（D-046、D-085）；D-097
- **相依**：landing-event-import
- **負責檔案**：
  - `examples/landing/`
- **禁區**：`api/src/main/`；`tools/landing/`；送件帳號權限；`docs/`；`.github/`；不可讀 .env；新增相依或容器映像要固定版本並在回報列出
- **驗收測試**：`api/src/test/java/com/cdp/acceptance/landing-e2e/`
- **驗收條件**（對應布告欄 v0.4.0 驗收條件 1、2、5）：
  - [ ] 以 `tools/landing` 建的送件帳號，用純 SQL 寫入客戶與事件，`batch_summary` 完成，客戶 API 與軌跡 API 幾秒內看得到，縮減版場景一被觸發
  - [ ] 以同一帳號用 dbt 專案寫入，結果同上
  - [ ] 同一批重送不重複建立
  - [ ] 送件指南寫清楚欄位、批次、重送、回填與查結果的方式，範例裡沒有寫死的帳密或主機
- **驗證指令**：`make lint`；`make coverage`；`docker compose --env-file .env -f .worktrees/landing-e2e/compose.yaml run --rm test`
- **回報檔**：`.agent/reports/landing-e2e.json`

## 執行資訊（ae task 產生）

- Issue：#342
- 分支：`feat/landing-e2e`（從 develop 開出）
- 工作目錄：`.worktrees/landing-e2e`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝

## 追加 2026-12-18

### .agent/reports/drafts/landing-e2e-note.md

### manager：開工前補充

- **負責檔案**（補列）：
  - `compose.yaml`（只限 test 服務加一行唯讀掛載 `./examples:/workspace/examples:ro`，照現有 `./tools/landing` 的寫法；CI 直接在 repo 跑 Maven 不受影響）
- 範例檔約定照驗收測試 `LandingE2eBase` 的 Javadoc（字面值 `amy.sample@example.com`、`order_completed`；amount 1580 與 300 各一筆；`occurred_at` 用相對現在的時間；dbt 根在 `examples/landing/dbt/`，連線只讀 `DBT_HOST`、`DBT_PORT`、`DBT_DBNAME`、`DBT_USER`、`DBT_PASSWORD`；不依賴 `dbt deps`）
- 容器映像 `ghcr.io/dbt-labs/dbt-postgres:1.9.0` 由 qa 選定、未驗證是否存在；CI 拉不到就在回報寫明，不要自行換映像或改驗收測試，回報由 manager 安排

## 追加 2026-12-18

### .agent/reports/landing-e2e.qa.md

FAIL ac8606e

# landing-e2e 驗證（PR #344，head ac8606e = gh 回報的 CI head）

本機限制：Docker 驗收被 hook 擋、sandbox 內 make/mvnw 不能跑（`make lint` 在 sandbox 報 Operation not permitted，工作目錄也沒裝 node_modules），依指示以 PR CI（run 50209100316，head_sha 與工作目錄 HEAD 都是 ac8606e0e596da47f1b99f494ed6d96bb03564a7）為準。log 是我自己用 `gh api .../jobs/154852635352/logs` 取回後讀的。

## CI 結果（`gh pr checks 344`）
- Changes pass；Security pass（重跑後，osv-scanner 429 已消失）；Check fail。
- Check 的步驟：Lint success；Test with coverage failure（Coverage of changed lines 因此 skipped，沒有證據）。
- `Tests run: 895, Failures: 1, Errors: 0, Skipped: 0`（無 skip）。
- `ExamplesContentAcceptanceTest` 3 個通過；`DbtExampleAcceptanceTest` 1 個通過（20.20 s，dbt-postgres:1.9.0 映像拉得到）；`SqlExamplesAcceptanceTest` 2 個中 1 個失敗。

## 問題 1（唯一）：SqlExamplesAcceptanceTest 第 39 行是測試的問題，不是範例程式

log 原文：

```
SqlExamplesAcceptanceTest.sqlExamples_landCustomerAndEvents_andTriggerScenarioOne
java.lang.AssertionError:
Expecting actual:
  "{"profile_id":"01MA3FMQZSRXBBNMN98EJ9VRF1","identifiers":[{"type":"EMAIL","value":"e***@example.com","masked":true}],... "attributes":{"name":"***","tier":"***"},"masked_paths":["attributes.name","attributes.tier","identifiers[0].value"],...}"
to contain:
  "e2e-07fac18a944f@example.com"
	at ...SqlExamplesAcceptanceTest.sqlExamples_landCustomerAndEvents_andTriggerScenarioOne(SqlExamplesAcceptanceTest.java:39)
```

第 39 行：`assertThat(profile(found.get(0)).toString()).contains(email.toLowerCase());`

判斷：測試錯。`GET /api/v1/profiles/{id}` 依 `docs/contracts/profiles.md`（Identifier `masked` 欄、`masked_paths`、範例 `a***@example.com`）本來就把 EMAIL 識別碼遮罩，回應不可能含完整 email。資料實際上已正確寫入：同一個回應的 `profile_id` 存在、`identifiers[0]` 是 `e***@example.com`（`masked:true`）；同一支測試前一行 `searchProfileIds(email)` 以完整 email 找到恰好一位客戶、`resultProfileIds` 相符（兩者都通過，才跑到第 39 行）。第 39 行的斷言比契約嚴（契約沒有說客戶 API 回明文 email）。範例程式（`examples/landing/sql/`）沒有問題。

後果：第 39 行之後的斷言在這個測試裡沒跑到——事件兩筆的 name／backfill=false／amount 300 與 1580、軌跡 API 恰好 1 筆 WAITING、再 `dispatcher.runOnce()` 後仍 1 筆。同檔的重送測試（通過）只驗了「事件 2 筆、旅程進度 1 筆、不重複」，沒驗 name、backfill、amount 與 WAITING 狀態。所以驗收條件 1（縮減版場景一被觸發、事件非回填）目前沒有完整通過的證據。

重現：`gh api repos/Marcus778899/Customer_data_platform/actions/jobs/154852635352/logs` 搜尋 `SqlExamplesAcceptanceTest.java:39`；或 CI／Docker 跑 `-Dtest=SqlExamplesAcceptanceTest`。

建議修法（交 A 補測試／仲裁 TEST_WRONG）：第 39 行改成斷言契約有的東西，例如 `profile(id).path("profile_id")` 等於 id 且 `identifiers[0].type` 為 `EMAIL`、`masked` 為 true（或 value 以 `@example.com` 結尾）；不要期待明文 email。改完後第 39 行以後的斷言才會真的被執行，需要再跑一次 CI 確認它們也綠。

## 驗收條件逐條

1. 純 SQL 寫入、batch_summary 完成、客戶／軌跡 API 看得到、場景一被觸發：FAIL（見問題 1；前半段 awaitComplete、搜尋恰好一位、view 的 profile_id 都過了，但事件內容與 WAITING 斷言沒跑到）。
2. 同一帳號用 dbt 寫入，結果同上：通過（`DbtExampleAcceptanceTest` 綠，含 batch_summary、搜尋、事件金額 300／1580、非回填、1 筆 WAITING、再跑一次 dbt 不重複）。
3. 同一批重送不重複建立：通過（SQL 的 `sqlExamples_resendSameBatch_doesNotDuplicate` 與 dbt 的重跑都綠）。
4. 送件指南寫清楚欄位、批次、重送、回填與查結果，且無寫死帳密或主機：通過。讀過 `examples/landing/README.md`（欄位表、批次、重送 DUPLICATE、回填 backfill、查 batch_summary／_result、狀態表、保留 7／30 天符合 D-096）；對 `examples/` grep password／localhost／IP／token／secret，只剩 `DBT_PASSWORD`／`env_var` 與 DAG 註解說「不寫進這個檔案」，沒有寫死值；dbt `profiles.yml` 全用 `env_var('DBT_*')`；Airflow 用 Connection `landing_sender`。`ExamplesContentAcceptanceTest` 3 個通過。`landing_example_dag.py` 我用 `python3 -m py_compile` 確認語法正確（Airflow 本身不在驗收內跑）。

## 送件帳號權限沒被放寬
`git diff develop...HEAD --stat` 只有：4 個驗收測試檔、`compose.yaml`（test 服務加一行唯讀 `./examples:/workspace/examples:ro`，派工單追加有授權）、`examples/landing/**`。沒動 `tools/landing`、`api/src/main`（含 migration）、`docs/`、`.github/`。因此 dbt 能寫入是靠 `examples/landing/dbt/macros/landing_insert.sql` 自訂 materialization，只執行 `INSERT INTO landing.<表> (<欄位>) SELECT …`，沒有靠額外權限；實測結論：dbt 在只有欄位級 INSERT、沒有目標表 SELECT 與 CREATE 時，用自訂 materialization 可寫入（不用改兩段式）。

## 其他檢查
- 無 skip、xfail、only；CI 中這 3 個測試類別沒有 mock 掉被驗的部分。
- 範圍外變動：無。
- 容器映像：`ghcr.io/dbt-labs/dbt-postgres:1.9.0` CI 拉得到（log 有 Pulling image layers），不需換映像。
- Coverage of changed lines 因 Test 步驟失敗被跳過，修好測試後要看這一步。

## 建議（不列 FAIL）
- `dbt_project.yml` 的 `target-path`／`log-path` 寫死 `/tmp/landing-example/...`（檔內有註解說明可改）；Windows 本機執行 dbt 時要改，可考慮在指南提一句。
- SqlSensor 與 `03_check_batch.sql` 都綁 `batch_id = 'sql-example'`，使用者改 batch_id 時要同步改，指南 §5 可加一句。
