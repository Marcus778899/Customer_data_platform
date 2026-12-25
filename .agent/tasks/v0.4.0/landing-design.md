# 派工單 landing-design

- **類型**：docs
- **負責**：architect
- **甲方決策**：有（收件區的保留期、重試上限等參數與送件帳號權限屬④，可能需甲方決定）
- **目標**：把 DESIGN-04 方案 A 細化成 v0.4.0 可實作的收件區設計、契約、骨架與派工順序；同時規劃本版 backlog 修正單的派工順序
- **背景**：
  - 甲方 2026-12-12 確認 v0.4.0 範圍（布告欄「目標與範圍」）：客戶列可建新客戶、同一人合併、識別碼分屬不同客戶 → CONFLICT 不合併；事件列只掛已認得的客戶，認不到留待處理、達上限放棄並寫原因（PROFILE_NOT_FOUND）；回填（backfill）事件不觸發旅程；送件方從批次結果（batch_summary）查成敗；附 dbt／Airflow 範例端到端
  - 不做：廠商轉接器（§3）、匯入狀態畫面（受眾分頁維持「規劃中」）、HTTP 事件攝取改用識別碼認人（維持 v0.2.0 行為）、名單出口（v0.5.0）
  - 術語：收件區（landing）、送件方／送件帳號（每個 ETL 一個 DB 帳號，只能 INSERT 收件區）、批次（batch_id）、回填；請整理進 `docs/domain/`
  - 本版 backlog（一起排進派工順序，屬 UI 外觀改變的請標出要不要先由 designer 補規格）：#155 改密碼無次數限制、#156 demo-seed 在任何環境建立 ADMIN、#269 ADMIN 自建分身繞過不可核准自己送的、#270 CI coverage 先跑 PR 程式後用 AE_TOKEN（security 重審判定已由 48c8839 修掉，請確認後註明結案即可）、#311 seed.py 缺 __main__、#312 列表全部檢視看不出送審中／已退回、#263 送審對話框句子不完整（F-22）、#264 被取消的發送步驟仍綠色「已完成」
- **設計依據**：`docs/design/DESIGN-04.md`（§2 方案 A、§5、§6）；`docs/contracts/`（profiles.md、事件攝取）；`docs/domain/`；D-052、D-058、D-059、D-063
- **相依**：無
- **負責檔案**：
  - `docs/design/landing.md`（新）
  - `docs/contracts/landing.md`（新）與受影響的既有契約
  - `docs/domain/`
  - `docs/spec/`（若需新增收件區 spec）
  - 骨架：`api/src/main/java/com/cdp/landing/`（只放介面與空實作）、`api/src/main/resources/db/migration/`（收件區 schema 的 migration 草案可放骨架）
- **禁區**：其他實作程式；`.github/`、Makefile；不可讀 .env
- **驗收測試**：無（設計單）；設計內寫驗收測試目錄與「受影響的既有驗收測試」
- **驗收條件**：
  - [ ] 設計寫明：收件區兩張表欄位與狀態機、吸收流程與歸戶規則、回填處理、batch_summary、送件帳號權限與撤銷、保留與清理、錯誤原因代碼、與既有攝取的關係
  - [ ] 契約可讓 qa 直接寫驗收測試，對應本版 6 條驗收條件
  - [ ] 派工順序：每張單 task_id（`<功能>-<動作>`）、負責、負責檔案、可否平行；backlog 修正單一併排入
  - [ ] 需要甲方決定的列「待決定」（附建議）、需要查的列「需調查」；其餘寫「自行決定」表
- **驗證指令**：`make lint`；`make check`（骨架可編譯、既有測試不壞）
- **回報檔**：`.agent/reports/landing-design.json`

## 執行資訊（ae task 產生）

- Issue：#321
- 分支：`docs/landing-design`（從 develop 開出）
- 工作目錄：`.worktrees/landing-design`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝

## 追加 2026-12-12

### .agent/reports/drafts/landing-design-note.md

### manager：負責檔案補列明確路徑

原派工單「受影響的既有契約」沒列路徑；architect 改到的三份都在本單意圖範圍內，補列：

- **負責檔案**：
  - `docs/contracts/auth.md`（§3 改密碼限速，#155）
  - `docs/contracts/profiles.md`（收件區入口關係）
  - `docs/contracts/journey-engine.md`（§3.2 收件區入口關係）
