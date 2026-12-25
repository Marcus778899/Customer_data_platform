# 派工單 landing-event-import

- **類型**：feat
- **負責**：backend
- **目標**：實作收件區事件列吸收：只掛已認得的客戶、認不到先等再放棄、重送不重複、回填不觸發旅程（landing-design 派工順序第 2 張）
- **背景**：
  - landing-profile-import 已合併（PR #327）：取件迴圈、`LandingStore`、`ProfileResolver` 已在，`EventImportProcessor` 目前只有介面；本單補實作與 `EventIdDeriver`
  - 回填事件完全不派發，也不喚醒等待中的旅程進度（設計做法 #7）；`EventDispatcher` 不改
  - 本機環境限制：`docker compose … run --rm test` 可能被 hook 擋、Mockito 可能無法 self-attach；回報的 verification 只寫實際跑完且通過的指令，其餘寫明「以 PR CI 為準」
- **設計依據**：`docs/design/landing.md`（做法 #3、#4、#6～#8）；`docs/contracts/landing.md`（§1、§3、§4 含 `event_id` 向量）；spec 07 §12「V12」；`docs/domain/rules.md`「收件區」；D-058
- **相依**：landing-profile-import
- **負責檔案**：
  - `api/src/main/java/com/cdp/landing/`
  - `api/src/main/java/com/cdp/ingest/EventStore.java`
  - `api/src/main/java/com/cdp/ingest/NormalizedEvent.java`
  - `api/src/main/java/com/cdp/persistence/JdbcEventStore.java`
  - `api/src/main/java/com/cdp/persistence/JdbcLandingStore.java`
  - `api/src/test/java/com/cdp/landing/`
  - `api/src/test/java/com/cdp/persistence/JdbcLandingStoreIntegrationTest.java`
- **禁區**：`EventDispatcher`；`docs/`；`.github/`；已合併的 migration；`api/src/test/java/com/cdp/acceptance/landing-profile-import/`；不可讀 .env；要改其他既有測試檔先回報
- **驗收測試**：`api/src/test/java/com/cdp/acceptance/landing-event-import/`
- **驗收條件**（對應布告欄 v0.4.0 驗收條件 1～4）：
  - [ ] 已認得客戶的事件列數秒內 `APPLIED`，軌跡 API 看得到它觸發的旅程進度
  - [ ] 同 `external_key` 重送 → `DUPLICATE`，`event_id` 相同、不重複建立；`event_id` 符合契約 §4 向量
  - [ ] 先到事件、後到客戶 → 等待後 `APPLIED`；等滿 → `PROFILE_NOT_FOUND`，不寫入核心
  - [ ] 識別碼分屬多人 → `CONFLICT`；格式錯誤 → `REJECTED` 附原因代碼與欄位路徑；都不寫入核心
  - [ ] 回填事件寫入 `event`，但不建立旅程進度、不喚醒等待中的旅程進度
  - [ ] 遲到判定以 `submitted_at` 為準，等客戶期間不會變成遲到
- **驗證指令**：`make lint`；`make coverage`；`docker compose --env-file .env -f .worktrees/landing-event-import/compose.yaml run --rm test`
- **回報檔**：`.agent/reports/landing-event-import.json`

## 執行資訊（ae task 產生）

- Issue：#332
- 分支：`feat/landing-event-import`（從 develop 開出）
- 工作目錄：`.worktrees/landing-event-import`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝

## 追加 2026-12-17

### .agent/reports/landing-event-import.qa.md

FAIL 3a7825f

# landing-event-import 驗證（PR #334）

依指示不在本機跑 Docker 驗收，以 PR #334 CI（run 50084862416，head 3a7825fb36d83978bbc51eb5893fdb4650c4327d，與工作目錄 HEAD 相同）為準。

## CI 結果

- Changes：pass；Security：pass
- Check（Test with coverage，job 154415213083）：fail。`Tests run: 846, Failures: 1, Errors: 0, Skipped: 0`，BUILD FAILURE
- 因測試失敗，後續 coverage 也沒跑成

## landing-event-import 驗收測試實際執行（CI log）

    [INFO]  Tests run: 11, Failures: 0 -- com.cdp.acceptance.landingeventimport.EventImportAcceptanceTest
    [INFO]  Tests run: 2,  Failures: 0 -- com.cdp.acceptance.landingeventimport.EventIdVectorAcceptanceTest
    [INFO]  Tests run: 2,  Failures: 0 -- com.cdp.acceptance.landingeventimport.ProfileWaitExpiryAcceptanceTest
    [ERROR] Tests run: 3,  Failures: 1 <<< FAILURE! -- com.cdp.acceptance.landingeventimport.BackfillAcceptanceTest

另 JdbcLandingStoreIntegrationTest（6 個）通過。

## 問題（共 1 個）

### 1. BackfillAcceptanceTest.backfillEvent_doesNotWakeWaitingEnrollment_butNormalEventDoes 失敗

驗收條件「回填事件寫入 event，但不建立旅程進度、不喚醒等待中的旅程進度」中「不喚醒等待中的旅程進度」這一條沒有驗證通過。

失敗原文：

    BackfillAcceptanceTest.backfillEvent_doesNotWakeWaitingEnrollment_butNormalEventDoes:45
      ->LandingEventBase.createWaitForEventJourney:348->LandingEventBase.postJourney:331
    {"status":400,"code":"VALIDATION_FAILED","detail":"旅程定義驗證失敗。",
     "errors":[{"field":"nodes[2].type","message":"不支援的節點型別；v0.1.0 只接受 StartNode、EventSourceNode、WaitDelayNode、SendMessageNode、EndNode"}]}
    expected: 201

判斷：失敗發生在測試準備階段。`LandingEventBase.createWaitForEventJourney` 用管理金鑰 `POST /api/v1/journeys` 建立含 `WaitForEventNode` 的旅程，被 API 以 400 拒絕。這是測試 fixture 造不出要測的情境，還沒測到實作。屬測試問題（疑似 TEST_WRONG），不是 landing 實作缺陷，但因此沒有任何測試或手動操作碰到「回填不喚醒等待中進度」這一句，依規則判 FAIL。

重現步驟：

1. 看 PR #334 的 CI run 50084862416，Check job 的 log，搜尋 `BackfillAcceptanceTest`。
2. 或本機 Docker 可用時：`docker compose --env-file .env -f .worktrees/landing-event-import/compose.yaml run --rm test`，只跑 `BackfillAcceptanceTest`。

修正方向（交 manager 派 A 處理）：

- 測試改用 API 實際接受的方式建出 WaitForEventNode 旅程（例如走草稿、審核核准的流程；先看 `docs/contracts` 與既有 `event_filter`／WaitForEventNode 相關驗收測試怎麼建）。
- 或改以 `WaitDelayNode` 之外可驗證「不喚醒」的等待型旅程；必須保證測到的是被喚醒與不被喚醒的差別。
- 建好後讀回旅程，斷言它真的含等事件節點。

## 其他驗收條件（只以 CI 為證據）

- 已認得客戶 APPLIED、重送 DUPLICATE、`event_id` 向量、先到事件後到客戶、等滿 PROFILE_NOT_FOUND、CONFLICT／REJECTED、遲到判定：EventImportAcceptanceTest（11）、EventIdVectorAcceptanceTest（2）、ProfileWaitExpiryAcceptanceTest（2）CI 通過。
- 回填「不建立旅程進度」另外兩個 BackfillAcceptanceTest 測試通過（3 個中失敗 1 個）；「不喚醒等待中進度」未驗證。
- make lint 未在本機跑；CI 的 Check job 在測試步驟失敗，無法確認 lint／coverage 後續步驟，修正後須再看一次 CI。

## 建議

- 修好上面的測試後，重新確認 CI 中 lint 與 coverage 步驟。

## 追加 2026-12-17

### .agent/reports/landing-event-import.review.md

REQUEST_CHANGES ff4913f

# landing-event-import review（PR #334）

## 要改（1 項）

1. `api/src/main/java/com/cdp/landing/LandingEventImporter.java:72-75` — 只檢查 `external_key` 就先查 `events.exists` 回 `DUPLICATE`，其他欄位還沒驗證。
   - 依據：設計 `landing.md` 做法 #6 的順序是「檢查契約 §1 → `derive` → `event` 已有 → `DUPLICATE`；否則 `owners`」；`docs/domain/rules.md`「收件區」#2 要求與事件 API 同一套檢查與去重，`EventIngestionService.ingest` 也是先驗證、後去重。契約 §4 #4 只說去重先於「認人」，沒有說先於格式檢查。
   - 影響：重送同一 `external_key` 但格式錯誤的列（例：`name`、`identifiers` 壞掉）得到 `DUPLICATE`，`errors` 為 null，送件方看不到格式錯誤。核心資料不受影響。回報沒有說明這個偏離。
   - 怎麼改：把 `exists` 檢查移到 `if (!errors.isEmpty()) return rejected(errors)` 之後、`resolver.owners` 之前；類別 Javadoc 的順序一併改。
   - 單元測試：`api/src/test/java/com/cdp/landing/LandingEventImporterTest.java` 的 `existingEvent_isDuplicate_beforeAnyOtherCheck` 把偏離的順序寫成預期，要改成兩個案例：格式正確且已存在 → `DUPLICATE`（不認人）；格式錯誤且已存在 → `REJECTED`。
   - 已鎖定的驗收測試不用改：重送案例的欄位都合格（讀程式判斷，未實跑）。

## 同一輪順手改（minor，單獨不擋）

- `LandingEventImporter.java:67` — `key.length()` 算的是 UTF-16 單位，含 emoji 等字元的鍵不到 200 字就被拒；契約是「1–200 字」，DB 的 `batch_id` 用 `char_length`。改用 `codePointCount`。
- `LandingEventImporter.java` `parseProperties` — 32 KB 量的是 PostgreSQL `jsonb` 轉出的文字（冒號、逗號後有空白），比 `ProfileWriter` 量的緊湊序列化大，接近上限的合格資料會被誤拒。改量 `json.writeValueAsString(...)` 的位元組數。

## 契約／設計問題（不擋本單，建議 v0.4.0 發版前處理）

1. **等客戶與處理錯誤共用 `attempts`**：`deferEvent` 每次等待都 `attempts + 1`（設計做法 #4 如此寫），`LandingImporter.recordFailure` 又用同一欄跟 `CDP_LANDING_MAX_ATTEMPTS` 比。
   - 依 `.env.example` 的值（每 1 分鐘再認、上限 5 次），事件列等客戶約 4 分鐘後，只要一次暫時性錯誤就直接 `REJECTED`（`PROCESSING_FAILED`），沒有重試；與契約 §3「重試 N 次仍失敗」不符。送件方重送可以補回。
   - worker 照設計做，修法可能要加欄位（新 migration，不在本單負責檔案）。建議 architect 單定做法（例：分開計數）再交 backend；不屬四類決策，不開 D-編號。
2. **`event_id` 向量（qa 提問）**：需要補，不擋本單。
   - 契約 §4 的演算法足以唯一決定結果；派工單寫「§4 含 `event_id` 向量」，但契約實際沒有列。
   - 我用 Python 依 §4 文字獨立計算，測試裡 6 組（`source_id` = `etl_vector`）全部相符，測試值可信。
   - 建議下一張動到 `docs/contracts/landing.md` 的 architect 單補一個小表，至少放這 4 組：

| `external_key` | `event_id` | 用途 |
|---|---|---|
| `ORD-1001` | `473ETG24R77FPK9RRYNWSV353N` | 基本 |
| `ord-1001` | `1CRBMTQ0ZR8EK81DF4J76Z5Y78` | 區分大小寫 |
| ` ORD-1001`（前有一個空白） | `4QJT18QYMC4HHDJ2S74D3V4JTW` | 不 trim |
| `訂單-001` | `4YJF90AZ50PY9TSYGM6QBVTH9Q` | UTF-8 |

## 檢查了什麼

- PR head 為 ff4913f，與工作目錄相同；CI 的 Changes、Security、Check 都是 SUCCESS。本機沒有重跑測試
- 範圍：13 個檔案都在負責檔案或驗收測試目錄內；`EventDispatcher`、migration、`docs/` 沒有動
- 回填：同一個 `INSERT` 寫 `backfill`、`dispatched_at`、`BACKFILL`，符合 V12 的 CHECK 與做法 #7；驗收測試有一般事件會喚醒的對照組
- 等待與遲到：`received_at = submitted_at`；等滿 `PROFILE_WAIT` → `PROFILE_NOT_FOUND`；log 不含識別碼
- 衝突、事件列不新增識別碼、不建客戶；並行插入由 `on conflict do nothing` 轉成 `DUPLICATE`
- 安全：SQL 全部參數綁定；`errors` 不含輸入值或其他客戶 ID；沒有寫死設定值
- 驗收測試涵蓋派工單 6 項條件；第 1 項列出的順序偏離沒有測試涵蓋

### .agent/reports/drafts/landing-event-import-note.md

### manager：這一輪的範圍

- 做「要改」1 項與「同一輪順手改」2 項，都要有單元測試
- 「契約／設計問題」2 項不在本單，另開 architect 單 landing-retry-design 處理，這裡不要改
