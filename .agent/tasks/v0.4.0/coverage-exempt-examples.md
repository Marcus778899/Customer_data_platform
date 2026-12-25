# 派工單 coverage-exempt-examples

- **類型**：chore
- **負責**：architect
- **目標**：讓 CI 覆蓋率檢查不量 `examples/` 底下給客戶參考的範例程式，解除 landing-e2e（PR #344）被擋
- **背景**：
  - PR #344 的 CI（run 50210957009）測試全過，但 Coverage of changed lines 擋下：「這些程式檔不在覆蓋率報告裡：examples/landing/airflow/landing_example_dag.py」
  - `examples/landing/` 是送件方參考用的 dbt／SQL／Airflow 範例，不是產品程式；dbt 與 SQL 範例由 landing-e2e 的驗收測試實際執行，Airflow DAG 只做內容檢查
  - 依 `.coverage-exempt` 檔頭原則與 `docs/design/INIT-01.md`「覆蓋率」判斷樣式要寫多寬（整個 `examples/*` 或只限 `examples/*.py`），附一行理由；不可順手排除產品程式
- **設計依據**：`docs/design/INIT-01.md`（覆蓋率）；`.coverage-exempt` 檔頭原則
- **相依**：無
- **負責檔案**：
  - `.coverage-exempt`
- **禁區**：`api/`；`web/`；`examples/`；`.github/`；不可讀 .env
- **驗收測試**：無
- **驗收條件**：
  - [ ] `.coverage-exempt` 加上範例目錄的樣式與理由，產品程式不受影響
  - [ ] `ae ci coverage-gate --self-test` 通過
- **驗證指令**：`.claude/skills/agent-engineering/bin/ae ci coverage-gate --self-test`
- **回報檔**：`.agent/reports/coverage-exempt-examples.json`

## 執行資訊（ae task 產生）

- Issue：#348
- 分支：`chore/coverage-exempt-examples`（從 develop 開出）
- 工作目錄：`.worktrees/coverage-exempt-examples`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝
