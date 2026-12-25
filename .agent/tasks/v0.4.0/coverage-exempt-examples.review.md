APPROVE 9a201d6
甲方決策：無（不屬決策分級④；理由見下方「決策分級判斷」）

## 檢查範圍
- `gh pr diff 349`：只改 `.coverage-exempt`，+4 行（2 行理由、`examples/*`、空行）；沒有改到負責檔案以外的檔（派工單負責檔案只有 `.coverage-exempt`）
- 對照：派工單 `.agent/tasks/coverage-exempt-examples.md`、`.coverage-exempt` 檔頭原則、`docs/design/INIT-01.md`「覆蓋率」、`docs/design/landing.md` 第 42 行（landing-e2e 的 `examples/landing/**` 定義）、閘門程式 `coverage_gate.py`（樣式用 `fnmatch.fnmatch`，`*` 也比對 `/`，只套在 `CODE_EXT` 結尾的檔）
- PR #344（本機 `origin/feat/landing-e2e` ref）的 `examples/` 內容：10 檔全在 `examples/landing/`；唯一會被閘門量的是 `airflow/landing_example_dag.py`

## 是否符合檔頭原則與 INIT-01「覆蓋率」
| 項目 | 判定 |
|---|---|
| 檔案性質 | `landing_example_dag.py` 是 Airflow DAG 宣告：建 4 個 operator 並串起來，沒有分支或商業邏輯；SQL 在 `examples/landing/sql/`（SQL 不在 CODE_EXT，本來就不量） |
| 測試會不會執行 | 不會：產品的測試套件只有 api（JaCoCo，`COVERAGE_SRC_ROOTS=api/src/main/java`）與 web（v8，`include: src/**`），沒有 Python 執行環境，也不會裝 airflow；`ExamplesContentAcceptanceTest` 只檢查內容。符合「測試不會執行」那一類 |
| 是不是產品程式 | 不是：不隨產品部署，產品程式依 INIT-01「目錄結構與檔案分工」只在 `api/src/main/`、`web/src/`；`landing.md` 把 `examples/landing/**` 定義為送件方範例 |
| 前例 | 跟已審過的 `tools/*`（非產品、沒有測試套件）同一類、同一寫法 |
| 理由 | 寫清楚：是什麼（送件方 dbt／SQL／Airflow 樣板）、為何不量（不部署、不在 api／web 測試套件）、正確性另由誰保證（landing-e2e 驗收實跑 SQL／dbt、DAG 內容檢查）、目錄約束（不放產品程式） |

## 樣式範圍
- `examples/*` 而非 `examples/landing/*` 或 `examples/*.py`：可接受。整個 `examples/` 頂層目錄的用途就是給外部照抄的範例，跟 `tools/*` 一致；之後新增別的範例（例：名單出口 v0.5.0）不必再改受保護檔
- 不會誤吞現有產品程式：`examples/*` 只匹配以 `examples/` 開頭的路徑（fnmatch 從頭比對），`api/`、`web/`、`tools/` 不受影響；qa 以 develop 與 #344 檔案清單實測，非 examples 命中 0
- 「以後誤放進 examples/ 的產品程式逃過閘門」的風險低：放在 `examples/` 的程式不會被 api 的 Maven 建置或 web 的 Vite 建置收進產品；真要被產品使用必須搬進 `api/src/main`／`web/src`，那時就回到閘門內。剩下的風險只是「有邏輯的範例程式沒有單元測試」，那屬範例品質，由 landing-e2e 類驗收測試與 review 把關，檔頭已寫「不放產品程式」

## 決策分級判斷（④ 降低防護？）
不屬④。理由：
1. ④ 的「降低防護」指資安掃描排除整個路徑、關掉規則這類安全防護；覆蓋率閘門是測試品質閘門，INIT-01「覆蓋率」明訂「加進清單要 architect review」，`.coverage-exempt` 檔頭也寫「加一條要 architect review」，不是甲方關卡
2. 這次排除的檔原本就不可能被量（沒有對應的測試執行環境），沒有讓任何原本受檢的產品程式少被檢查；閘門對 `api/`、`web/` 的強度不變
3. 符合既有原則與 `tools/*` 前例，沒有改原則本身

## 驗證
- 作者因 guard 擋 ae 沒跑 `ae ci coverage-gate --self-test`；qa 以 PR #349 CI run 50212630281 為證（self-test「閘門設定正確」、Check pass），可接受。develop 尚無 `examples/`，排除 DAG 的實際效果要等 #344 sync develop 後重跑 CI 才是最終證據（manager 留意）

## 非阻擋建議
- `docs/design/INIT-01.md`「覆蓋率」的「不量的檔」一列尚未列 `examples/*`（本單負責檔案不含 docs），下一張 architect 設計單順手補一句「`examples/*` 送件方範例」，保持兩處一致
