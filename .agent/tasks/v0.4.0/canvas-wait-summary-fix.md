# 派工單 canvas-wait-summary-fix

- **類型**：fix
- **負責**：frontend
- **目標**：編輯頁「等事件」節點卡的等待上限（例：最多 1 天）不再被截斷看不到（uat v0.4.0 F-9，major）
- **背景**：
  - 重現見 `docs/uat/v0.4.0.md` F-9：編輯 Demo cart recovery（scenario one）草稿，「Wait for order (1 day)」節點卡第三行 `.n-sum` 以省略號截斷，看不到「最多 1 天」，也沒有全文提示；事件名稱長一點就會發生
  - 規格 `docs/ui/journey-builder.md`：畫布文字不得被截斷（「原則」段）；事件篩選節點卡摘要單行截斷時「數字要在截斷點之前」、等事件寫「24 小時・N 項條件」——等待上限屬於這類關鍵資訊，應排在截斷點之前，或依規格完整顯示
  - 照現有規格修；若規格沒有涵蓋這個情況、必須改變卡片外觀或版型才能解決，停下來在回報寫明，由 designer 先補規格，不要自己定新設計
- **設計依據**：`docs/ui/journey-builder.md`（原則、事件篩選節點卡）；`docs/ui/backlog-ui.md`
- **相依**：無
- **負責檔案**：
  - `web/src/canvas/`
  - `web/src/styles/app.css`
  - `web/tests/unit/canvas/`
- **禁區**：`api/`；`docs/`；`.github/`；`web/src/pages/trace/`；測試逾時設定；不可讀 .env
- **驗收測試**：`web/tests/acceptance/canvas-wait-summary-fix/`
- **驗收條件**：
  - [ ] 等事件節點卡在事件名稱很長時，等待上限仍完整可見（有篩選與無篩選兩種）
  - [ ] 卡片等高、其他節點卡的摘要顯示不受影響，連線接點位置不變
  - [ ] 1440、1024、375 都成立（改 CSS 要附截圖）
- **驗證指令**：`npm run lint -w web`；`npm test -w web`
- **回報檔**：`.agent/reports/canvas-wait-summary-fix.json`

## 執行資訊（ae task 產生）

- Issue：#358
- 分支：`fix/canvas-wait-summary-fix`（從 develop 開出）
- 工作目錄：`.worktrees/canvas-wait-summary-fix`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝
