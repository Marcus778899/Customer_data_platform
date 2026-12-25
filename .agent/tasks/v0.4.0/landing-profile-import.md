# 派工單 landing-profile-import

- **類型**：feat
- **負責**：backend
- **目標**：實作收件區取件迴圈與客戶列吸收、歸戶、清理，以及送件帳號維運腳本（landing-design 派工順序第 1 張）
- **背景**：
  - 設計已核可（PR #322）；D-096 保留期成功 7 天、失敗 30 天（`.env.example` 的 `CDP_LANDING_RETENTION`、`CDP_LANDING_FAILED_RETENTION` 建議值照此）；D-097 送件帳號用 `tools/landing/` 腳本建立、撤銷、換密碼，不開 API
  - 事件列吸收是下一張 landing-event-import；本單的取件迴圈要留事件列的接點（設計做法 #3、#4），事件處理器與 `EventIdDeriver` 實作不在本單
- **設計依據**：`docs/design/landing.md`（做法 #1～#5、#8～#10、設定、威脅與對策）；`docs/contracts/landing.md`；`docs/contracts/profiles.md`；spec 07 §12「V12」；`docs/domain/rules.md`「收件區」；D-096、D-097
- **相依**：無
- **負責檔案**：
  - `api/src/main/java/com/cdp/landing/**`（除事件處理器與 `EventIdDeriver` 實作）
  - `api/src/main/java/com/cdp/persistence/JdbcLandingStore.java`
  - `api/src/main/resources/db/migration/V13__*.sql`（V12 已合併，若需修 schema 開新 V13）
  - `api/src/main/resources/application.yml`、`api/src/test/resources/application-test.yml`、`.env.example`
  - `tools/landing/**`
  - 上列程式的單元測試（`api/src/test/java/com/cdp/landing/**` 等）
- **禁區**：`api/src/main/java/com/cdp/ingest/**`、`EventDispatcher`；`docs/`；`.github/`；不可讀 .env
- **驗收測試**：`api/src/test/java/com/cdp/acceptance/landing-profile-import/`
- **驗收條件**（對應布告欄 v0.4.0 驗收條件 1、2、3、5）：
  - [ ] 客戶列寫入收件區後數秒內 `APPLIED`，客戶 API 查得到（新客戶、同一人合併補識別碼）
  - [ ] 同一批重送不建新客戶
  - [ ] 識別碼分屬多人 → `CONFLICT`；格式錯誤 → `REJECTED` 附原因代碼；都不寫入核心
  - [ ] 送件帳號對核心表、他人結果逐項 `permission denied`；結果 view 只看得到自己的列；撤銷後無法登入
  - [ ] 過期列依保留期清理；非預期錯誤重試達上限 → `PROCESSING_FAILED`
- **驗證指令**：`make lint`；`make coverage`；`docker compose --env-file .env -f .worktrees/landing-profile-import/compose.yaml run --rm test`
- **回報檔**：`.agent/reports/landing-profile-import.json`

## 執行資訊（ae task 產生）

- Issue：#323
- 分支：`feat/landing-profile-import`（從 develop 開出）
- 工作目錄：`.worktrees/landing-profile-import`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝

## 追加 2026-12-12

### .agent/reports/drafts/landing-profile-import-note.md

### manager：開工前補充

- **負責檔案**（補列）：
  - `compose.yaml`（只限 test 服務加一行唯讀掛載 `./tools/landing:/workspace/tools/landing:ro`，讓容器內的 `SenderScriptsAcceptanceTest` 找得到腳本；CI 直接在 repo 跑 Maven 不受影響）
  - 單元測試只放在 `api/src/test/java/com/cdp/landing/**`、`api/src/test/java/com/cdp/persistence/JdbcLandingStoreTest.java`；要改其他既有測試檔先回報
- qa 寫測試時推得的設定名稱：`cdp.landing.poll-interval`、`batch-size`、`retry-interval`、`max-attempts`；保留期預設照 D-096（成功 7 天、失敗 30 天）
- 送件帳號腳本：psql 變數 `:sender`、輸出 NOTICE、`ON_ERROR_STOP=1` 下成功離開碼 0、密碼用 `gen_random_uuid()`
- 本機環境限制：`docker compose … run --rm test` 被 hook 擋、Mockito 無法 self-attach；回報的 verification 只寫本機實際跑完且通過的指令，其餘寫明「以 PR CI 為準」，不宣稱沒跑過的測試通過

## 追加 2026-12-12

### .agent/reports/drafts/landing-profile-import-note.md

### manager：負責檔案改用工具認得的寫法

原派工單用了 `**` 萬用字元，工具只認完整檔名或以 / 結尾的目錄，補列（程式不用改；事件處理器實作仍屬 landing-event-import，`EventImportProcessor` 只放介面）：

- **負責檔案**：
  - `api/src/main/java/com/cdp/landing/`
  - `api/src/test/java/com/cdp/landing/`
  - `api/src/test/java/com/cdp/persistence/JdbcLandingStoreIntegrationTest.java`
  - `tools/landing/`
