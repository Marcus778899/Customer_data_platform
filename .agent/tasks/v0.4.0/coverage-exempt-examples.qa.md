PASS 9a201d6

## 驗收條件

1. `.coverage-exempt` 加上範例目錄樣式與理由，產品程式不受影響：PASS
   - `git diff develop...HEAD`：只改 `.coverage-exempt`，新增 4 行（2 行理由註解＋`examples/*`＋空行）。
   - fnmatch（fnmatchcase，* 也比對 /）對 worktree 的 `git ls-files`：`examples/*` 命中 0 個檔（develop 上沒有 examples/ 目錄），不會排除任何現有產品程式。
   - 對 origin/feat/landing-e2e（PR #344）的檔案清單：`examples/*` 命中的全在 `examples/landing/` 底下（README、airflow DAG、dbt、sql 共 10 檔），其中不在 `examples/landing` 下的 0 個；`api/`、`web/` 底下命中 0 個。含被擋的 `examples/landing/airflow/landing_example_dag.py`。
   - 理由符合 `.coverage-exempt` 檔頭原則（「沒有可執行的行」或「測試不會執行的進入點」，範例樣板不隨產品部署，不在 api／web 測試套件）與 INIT-01「覆蓋率」之「不量的檔」（手動工具／非產品程式，加進清單要 architect review）；寫法與既有 `tools/*` 並列一致。
2. `ae ci coverage-gate --self-test` 通過：PASS（以 PR CI 為證，本機指令在 subagent 內被擋，未繞過）
   - PR #349 CI run 50212630281，Check job pass（6m23s），Changes pass、Security pass。
   - Check／Coverage of changed lines 步驟（先 `--self-test` 再 `coverage-gate`）原文：
     - `覆蓋率報告涵蓋 repo 裡所有程式檔：閘門設定正確`
     - `沒有改到程式碼（只有測試、文件或設定），略過覆蓋率檢查`

## 備註（不影響判定）
- 本 PR 時 develop 沒有 examples/ 檔，所以 CI 的 self-test 無法證明「#344 的 DAG 檔已被排除」；該效果由上面對 origin/feat/landing-e2e 檔案清單的 fnmatch 比對確認，PR #344 sync develop 後重跑 CI 才是最終證據。

## 建議
- 範例目錄若將來放 .py 以外的產品程式（例如 api 用的工具），應移出 examples/；檔頭註解已寫「不放產品程式」。
