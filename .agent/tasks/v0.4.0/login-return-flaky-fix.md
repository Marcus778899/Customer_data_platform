# 派工單 login-return-flaky-fix

- **類型**：fix
- **負責**：frontend
- **目標**：查出「深層連結 401 → 登入 → 回原軌跡頁」測試在 CI 失敗的根本原因並修好，解除所有 PR 被擋
- **背景**：
  - `web/tests/acceptance/trace-plain-rewrite/advanced-states.test.tsx` 最後一個測試在 2026-12-17 連續兩個不相干的後端 PR 失敗：#334（run 50089517615 第 1 次）、#337（run 50090356856）；錯誤是找不到標題 `/旅程的進度/`，當下畫面還停在登入頁。同一測試在 #334 前一個 commit（run 50086965719）與本機完整跑都通過
  - 這段已經為了 CI 慢把等待放寬到 15 秒：不可以再只放寬時間、加重試或跳過測試；要先說清楚為什麼 15 秒後還停在登入頁（例：測試凍結時間與計時器、送出登入時表單被重新掛載、401 處理與登入成功的先後）
  - 若是產品的競態（真實使用者也可能登入後留在登入頁），修程式並補測試；若只是測試寫法造成，由 qa 修測試，斷言不可放寬
- **設計依據**：`docs/contracts/auth.md` §1、§3；`docs/ui/journey-platform.md`（登入後回原頁）
- **相依**：無
- **負責檔案**：
  - `web/src/App.tsx`
  - `web/src/auth.ts`
  - `web/src/router.ts`
  - `web/src/sessionFlag.ts`
  - `web/src/useFetch.ts`
  - `web/src/pages/LoginPage.tsx`
  - `web/src/api/client.ts`
  - `web/tests/unit/`
- **禁區**：`api/`；`docs/`；`.github/`；測試逾時設定；不可讀 .env
- **驗收測試**：`web/tests/acceptance/login-return-flaky-fix/`、`web/tests/acceptance/trace-plain-rewrite/advanced-states.test.tsx`
- **驗收條件**：
  - [ ] 寫明根本原因與證據（能穩定重現失敗的步驟或條件）
  - [ ] 修好後，同樣的重現條件下不再失敗
  - [ ] 登入後回到原本的頁面：深層連結、一般登入都成立
  - [ ] 沒有放寬逾時、加重試或跳過測試
- **驗證指令**：`npm run lint -w web`；`npm test -w web`；`npm test -w web -- --coverage`
- **回報檔**：`.agent/reports/login-return-flaky-fix.json`

## 執行資訊（ae task 產生）

- Issue：#341
- 分支：`fix/login-return-flaky-fix`（從 develop 開出）
- 工作目錄：`.worktrees/login-return-flaky-fix`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝
