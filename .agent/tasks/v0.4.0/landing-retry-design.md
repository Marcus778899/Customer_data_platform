# 派工單 landing-retry-design

- **類型**：docs
- **負責**：architect
- **甲方決策**：無
- **目標**：修正收件區設計：事件列「等客戶」與「處理錯誤重試」分開計數，並把 `event_id` 向量補進契約
- **背景**：
  - landing-event-import 的 review（`.agent/reports/landing-event-import.review.md`「契約／設計問題」）發現：`deferEvent` 每次等待都 `attempts + 1`，`recordFailure` 又用同一欄跟 `CDP_LANDING_MAX_ATTEMPTS` 比；等客戶約 4 分鐘後遇到一次暫時性錯誤就直接 `PROCESSING_FAILED`，與契約 §3「重試 N 次仍失敗」不符
  - 契約 §4 只有演算法、沒有向量；review 已獨立算出 4 組，驗收測試另有 6 組相符
  - V12 已合併不可改；V13 由 user-audit-api（PR #337）使用，若需 migration 用 V14
- **設計依據**：`docs/design/landing.md`（做法 #4、#6、#8）；`docs/contracts/landing.md` §3、§4；spec 07 §12「V12」；`docs/domain/rules.md`「收件區」
- **相依**：無
- **負責檔案**：
  - `docs/design/landing.md`
  - `docs/contracts/landing.md`
  - `docs/domain/`
  - `docs/spec/07-database-schema.md`
- **禁區**：程式碼；`.github/`；不可讀 .env
- **驗收測試**：無（設計單）；設計內寫實作單的驗收測試目錄與「受影響的既有驗收測試」
- **驗收條件**：
  - [ ] 寫明等待與處理錯誤各自怎麼計數、升級時既有 `PENDING` 列怎麼處理；等多久都不減少處理錯誤的重試次數
  - [ ] 契約 §4 有 `event_id` 向量表，含區分大小寫、不 trim、UTF-8
  - [ ] 派工順序列出實作單（task_id、負責檔案、驗收重點）與「自行決定」表的更新
- **驗證指令**：`make lint`
- **回報檔**：`.agent/reports/landing-retry-design.json`

## 執行資訊（ae task 產生）

- Issue：#338
- 分支：`docs/landing-retry-design`（從 develop 開出）
- 工作目錄：`.worktrees/landing-retry-design`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝
