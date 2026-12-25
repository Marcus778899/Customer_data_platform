# 派工單 trace-customer-name-fix

- **類型**：fix
- **負責**：frontend
- **目標**：旅程進度頁在訊息已取消的情境下，標頭客戶名稱不再顯示「未具名客戶」（uat v0.4.0 F-6，major）
- **背景**：
  - 重現見 `docs/uat/v0.4.0.md` F-6：停在發送訊息時停止旅程（訊息卡在 outbox 後停止），開 Alice 的旅程進度頁，標頭與副標顯示「未具名客戶」；但同頁請求 `GET /api/v1/profiles/<id>` 回 `attributes.name = "Alice"`，列表頁、麵包屑與同旅程正常送出的頁面都顯示 Alice
  - 先查清楚頁面標頭的名稱從哪個欄位、哪個請求取，為什麼只在這個情境取不到（例：取名稱的步驟或欄位跟訊息取消、旅程停止的資料有關）；寫進回報
  - 若是後端回的資料不一致（不是前端的問題），停下來在回報寫契約不足，不要改後端
- **設計依據**：`docs/contracts/journey-engine.md`（軌跡）；`docs/contracts/profiles.md`；D-082、D-083（姓名不遮罩）
- **相依**：無
- **負責檔案**：
  - `web/src/pages/trace/`
  - `web/src/format.ts`
  - `web/tests/unit/trace/`
- **禁區**：`api/`；`docs/`；`.github/`；`web/src/canvas/`；測試逾時設定；不可讀 .env
- **驗收測試**：`web/tests/acceptance/trace-customer-name-fix/`
- **驗收條件**：
  - [ ] 寫明根本原因
  - [ ] 訊息已取消、旅程被停止的旅程進度頁，標頭與副標顯示客戶姓名，與客戶頁一致
  - [ ] 一般情境（正常送出、等待中、已中止）的客戶名稱顯示不受影響；真的沒有姓名的客戶仍顯示「未具名客戶」
- **驗證指令**：`npm run lint -w web`；`npm test -w web`
- **回報檔**：`.agent/reports/trace-customer-name-fix.json`

## 執行資訊（ae task 產生）

- Issue：#357
- 分支：`fix/trace-customer-name-fix`（從 develop 開出）
- 工作目錄：`.worktrees/trace-customer-name-fix`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝

## 追加 2026-12-18

### .agent/reports/drafts/trace-customer-name-fix-note.md

仲裁（.agent/reports/trace-customer-name-fix.ruling.md，TEST_WRONG）點名的既有驗收測試加進本單範圍，由 qa「A」依仲裁改寫（只改斷言與註解，fixture 不動）：

- **驗收測試**：`web/tests/acceptance/journey-customer-ui/trace-graph.test.tsx`、`web/tests/acceptance/journey-customer-ui/fixtures.tsx`

## 追加 2026-12-18

### .agent/reports/drafts/trace-customer-name-fix-note.md

開單時漏列：旅程進度頁主檔不在 `web/src/pages/trace/` 底下，修法（detail 已有姓名時不再發 GET /profiles）必須改它，加進負責檔案：

- **負責檔案**：`web/src/pages/TracePage.tsx`
