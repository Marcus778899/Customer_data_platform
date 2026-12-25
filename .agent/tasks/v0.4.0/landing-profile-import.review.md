APPROVE 0c0b112

# Review landing-profile-import（PR #327）

依據：派工單（含兩段追加）、`docs/design/landing.md` 做法 #1～#5、#8～#10、設定、威脅與對策；`docs/contracts/landing.md` §1～§6；`docs/domain/rules.md`「收件區」；D-096、D-097。CI run 49003426366（Changes、Check、Security）全綠，以它為準（本機不能跑後端測試）。

## 檢查項目

| 項目 | 結果 |
|---|---|
| 負責檔案 | 改到的檔案都在派工單列的範圍內（含追加的 `compose.yaml` 一行唯讀掛載、`JdbcLandingStoreIntegrationTest.java`）；`EventImportProcessor` 只有介面，沒有事件處理器或 `EventIdDeriver` 的實作；沒碰禁區（`ingest/**`、`EventDispatcher`、`docs/`、`.github/`） |
| 驗收測試沒被 worker 改 | `git diff f928511..HEAD -- api/src/test/java/com/cdp/acceptance/` 只有 `LandingBase.java` 一行，是 qa 的 commit 06970af |
| 做法 #3 迴圈 | `LandingImporter.tick`：每輪先客戶列再事件列，滿批就續做到 `loop.maxDrain()`；每列一個交易；`FOR UPDATE SKIP LOCKED`；事件列依 `order by backfill, seq`（非回填優先，§4） |
| 做法 #4 介面 | `LandingStore` 的方法與簽名都跟設計一致；`ProfileResolver.owners → SortedSet<String>`；`ProfileUpsertProcessor.process(row, Instant)` |
| 做法 #5 客戶列 | 0 位擁有者：用 `IdGenerator.newId()` 建新客戶；1 位：合併；2 位以上：`CONFLICT`；寫入只走 `ProfileWriter.upsert`，包在 `PROPAGATION_NESTED` 裡（savepoint 回滾會 reset rollback-only，所以狀態寫回不受影響）；`IDENTIFIER_CONFLICT` 且擁有者不超過 1 位時重新認人一次，再衝突才判 `CONFLICT`；`VALIDATION_FAILED` 轉成 `REJECTED`，欄位路徑沿用 `ProfileWriter` 的（例 `attributes.Name`），跟契約 §3 一致 |
| 契約 §1、§3 驗證 | `identifiers`：檢查是不是陣列、數量 1–20、型別列舉、正規化；錯誤路徑 `identifiers[i].type`／`.value`；message 不含輸入值。`attributes` 的鍵規則、32 KB 上限、NUL 都由 `ProfileWriter` 檢查（規則只寫在一個地方） |
| 做法 #8 失敗處理 | 該列交易回滾，另開交易用 `record*Failure` 記錄；達 `maxAttempts` 就寫 `PROCESSING_FAILED`（`errors = []`）並記 `log.error`。log 只帶 table、seq、source_id、batch_id、attempts；datasource 設了 `logServerErrorDetail=false`，例外的 stack 不會帶出 PG 的 DETAIL 鍵值，不會洩漏識別碼 |
| 做法 #9 清理、§6 | `deleteExpired`：`APPLIED`／`DUPLICATE` 看 `retention`，`REJECTED`／`CONFLICT` 看 `failedRetention`，`PENDING` 不刪；每張表每次最多 1000 列，tick 結尾續刪到 drain 期限 |
| SQL 安全 | 全部用參數綁定；字串拼接只出現在 `failure()`／`expire()` 的表名，而表名是程式內的常數，不是外部輸入 |
| 做法 #10 腳本、D-097 | create／revoke／rotate 都用 `format(%I, %L)`，名稱照 regex 檢查；密碼由兩個 `gen_random_uuid()` 產生，只用 NOTICE 顯示一次；`CONNECTION LIMIT 5`、`statement_timeout 5min`；撤銷 = `NOLOGIN` 加 `pg_terminate_backend`；rotate 不會重新啟用已撤銷的帳號 |
| 設定 | 7 個 `CDP_LANDING_*` 都寫進 `.env.example`（附說明，保留期 `P7D`／`P30D` 符合 D-096）和 `application.yml`；沒有寫死的值；`LandingProperties` 啟動時檢查設定，訊息不帶值；`CDP_SCHEDULER_POOL_SIZE` 建議值改成 5，符合設計「自行決定」 |
| 測試真的測到驗收條件 | 驗收測試逐條對應派工單 5 項條件（qa 證據表）；`SenderPermissionAcceptanceTest` 逐項驗 `permission denied`、`SET ROLE` 改不了身分、view 只看到自己的列；`unexpectedFailure_…` 用 trigger 製造錯誤，驗 attempts、`PROCESSING_FAILED` 和核心沒有寫入；coverage gate 新增行 100% |

## 不擋合併的備註（交給 manager）

1. **（交給 landing-event-import）** `deferEvent` 和 `recordEventFailure` 共用同一個 `attempts` 欄位。照設計 #4 的寫法，事件列等客戶時每等一次就 +1，所以等過 `MAX_ATTEMPTS` 次以後只要出一次暫時性錯誤，就會直接變成 `PROCESSING_FAILED`。這跟契約 §3「核心處理錯誤重試 N 次仍失敗」不符。本單沒有事件處理器，這條路徑還不會走到，但 `LandingImporter.recordFailure` 是本單的程式。下一張單開單時要寫進背景，由 architect 決定修法：失敗另外計數，或改成以「這次取件時的 attempts」為基準重算，契約 §3 的 `attempts` 語意也要一起寫清楚。
2. `sender-revoke.sql`／`sender-rotate.sql` 用 `pg_has_role(v_sender, 'cdp_landing_sender', 'MEMBER')` 判斷，但這個函式對超級使用者一律回傳 true。維運打錯名稱（例 `postgres`）時，腳本會改到超級使用者的密碼，或把它設成 NOLOGIN。影響只限持有擁有者權限的人操作失誤，不算安全漏洞。可以排 backlog，改查 `pg_auth_members` 並排除 `rolsuper`。
3. 既有環境的 `.env` 要補 7 個 `CDP_LANDING_*`，否則後端起不來（worker 回報已提到）。合併後請通知甲方或用 `ae check-env` 處理。
4. `LandingProperties` 允許 `retry-interval = PT0S`。設成 0 時，失敗或等待中的列會在同一輪被重複取出，不過有 batchSize 和 maxAttempts 當上限，不會無限迴圈。可以考慮改成要求正值，屬於自行決定的範圍。
