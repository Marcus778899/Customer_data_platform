# 派工單 landing-retry-api

- **類型**：fix
- **負責**：backend
- **目標**：事件列「等客戶」與「處理錯誤重試」分開計數（V14 `failures`），等多久都不減少出錯後的重試次數
- **背景**：
  - 設計已合併（PR #339）；V13 已由 user-audit-api 使用，本單用 V14
  - 驗收測試的造錯方式（review 建議 2）：`event` 的 INSERT trigger 要認到客戶後才會觸發。主案例＝等待次數超過上限 → 客戶到 → 寫 `event` 失敗一次 → 仍 `PENDING` → 重試 `APPLIED`；「失敗後又等一次 → 重新計」放 `JdbcLandingStoreIntegrationTest`，或在驗收中暫時移除客戶識別碼
  - 本機 Docker 驗收會被 hook 擋、Mockito 可能無法 self-attach；verification 只寫實際跑完且 exit 0 的指令，其餘寫明以 PR CI 為準
- **設計依據**：`docs/design/landing.md`（做法 #4、#8、派工順序 landing-retry-api、自行決定「等待與失敗計數」）；`docs/contracts/landing.md` §3、§4；spec 07 §12「V14」；`docs/domain/rules.md`「收件區」#10
- **相依**：landing-event-import、user-audit-api、landing-retry-design
- **負責檔案**：
  - `api/src/main/resources/db/migration/V14__landing_event_failures.sql`
  - `api/src/main/java/com/cdp/landing/LandingStore.java`
  - `api/src/main/java/com/cdp/landing/LandingImporter.java`
  - `api/src/main/java/com/cdp/persistence/JdbcLandingStore.java`
  - `.env.example`
  - `api/src/test/java/com/cdp/landing/`
  - `api/src/test/java/com/cdp/persistence/JdbcLandingStoreIntegrationTest.java`
- **禁區**：既有 migration；`EventDispatcher`；`docs/`；`.github/`；不可讀 .env
- **驗收測試**：`api/src/test/java/com/cdp/acceptance/landing-retry-api/`
- **驗收條件**：
  - [ ] 等待次數已超過上限的事件列，遇一次暫時錯誤仍 `PENDING`，之後成功 `APPLIED`
  - [ ] 連續處理失敗達 `CDP_LANDING_MAX_ATTEMPTS` → `PROCESSING_FAILED`；中間成功認人一次即重新計
  - [ ] 等滿仍 `PROFILE_NOT_FOUND`；升級前 `attempts` 已大於上限的 `PENDING` 列仍有完整重試次數
  - [ ] V14 欄位、預設、CHECK 在 PostgreSQL 實跑；送件帳號指定 `failures` → `permission denied`，結果 view 不含 `failures`
- **驗證指令**：`make lint`；`make coverage`；`docker compose --env-file .env -f .worktrees/landing-retry-api/compose.yaml run --rm test`
- **回報檔**：`.agent/reports/landing-retry-api.json`

## 執行資訊（ae task 產生）

- Issue：#343
- 分支：`fix/landing-retry-api`（從 develop 開出）
- 工作目錄：`.worktrees/landing-retry-api`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝

## 追加 2026-12-18

### .agent/reports/landing-retry-api.qa.md

FAIL 61661a0

# landing-retry-api 驗證（PR #346、commit 61661a0）

本機 Docker 驗收被 hook 擋、Mockito 無法 self-attach，依指示不繞過，以 PR CI 為證。CI run 50209157437（headSha 61661a0c0b1ef4f87aaeaede2860eea6f1080a4b）：Changes success、Security success、Check failure。

重跑指令與輸出：
- `gh run view 50209157437 --repo Marcus778899/Customer_data_platform --json status,conclusion,headSha,jobs`：completed／failure，Check failure。
- `gh run view ... --log-failed` 摘要：`Tests run: 898, Failures: 1, Errors: 1, Skipped: 0`；驗收與整合類別都沒有 skip。

## 問題 1：FailureResetAcceptanceTest（測試的問題，TEST_WRONG）

CI 輸出：
`FailureResetAcceptanceTest.failureThenWaitAgain_resetsConsecutiveFailures:48 » DataIntegrityViolation ... insert into profile_identifier (id_type, id_value, profile_id) values (?, ?, ?)  ERROR: null value in column "created_at" of relation "profile_identifier" violates not-null constraint`

判定：
- `profile_identifier.created_at` 是 `TIMESTAMPTZ NOT NULL` 且沒有 default（V7__profile_store.sql:17）。測試第 48 行還原識別碼時沒給 created_at，造不出情境。
- 實作沒有問題：測試在第 48 行以前的步驟（第 1 輪 failures=1、第 2 輪拿掉識別碼後 failures 歸零、attempts 增加）都通過了。
- 這是驗收測試的錯，驗收測試已鎖定，worker 不可改；需 manager 派 A 修正（還原時補 created_at，例如 `now()`，或改用查出來的 created_at 欄位一併還原）。

## 問題 2：JdbcLandingStoreIntegrationTest.eventRows_nonBackfillFirst_deferAndComplete（worker 單元測試自己算錯，實作沒錯）

CI 輸出：`JdbcLandingStoreIntegrationTest.java:123  expected: 4  but was: 5`

判定：
- 第 123 行是 worker 這次新增的 `attempts` 斷言。依序呼叫 `deferEvent`（attempts 1）、`recordEventFailure`（2）、`recordEventFailure`（3）、`deferEvent`（4）、`recordEventFailure`（5），attempts 應為 5。
- 同一測試中 118–121 行（「等了一次，失敗從 1 起算」、第二次回 2、defer 後 failures 為 0、再失敗回 1）都通過，這幾項符合設計。
- 設計要求的「從 2 改成 1」已改（第 118 行通過）；只有 worker 新加的 attempts 期待值寫錯。
- 屬於本單負責檔案，由 worker 把 123 行的期待值改成 5。

## 驗收條件逐條（CI log 為證）

| 條件 | 結果 |
|---|---|
| 等待次數超過上限遇一次暫時錯誤仍 PENDING，之後 APPLIED | `RetryAfterWaitAcceptanceTest` 4 個測試 0 failure（`waitedBeyondMax_thenOneTransientError_staysPending_thenApplied`）通過 |
| 連續失敗達上限 → PROCESSING_FAILED；中間成功認人一次即重新計 | 達上限：`waitedBeyondMax_thenConsecutiveFailuresReachMax_isProcessingFailed` 通過。「重新計」的驗收測試是問題 1 的那個，因測試資料錯沒跑完，驗收層未驗證到；`JdbcLandingStoreIntegrationTest` 的 failures 歸零斷言（第 119–121 行）通過，但整體測試仍紅 |
| 等滿仍 PROFILE_NOT_FOUND；升級前 attempts 大於上限的 PENDING 列有完整重試 | `RetryWaitExpiryAcceptanceTest` 通過；`legacyPendingRow_withAttemptsAlreadyAboveMax_stillGetsFullRetries` 通過 |
| V14 欄位、預設、CHECK 實跑；送件帳號指定 failures → permission denied；結果 view 不含 failures | `FailuresColumnAcceptanceTest` 3 個測試通過（含 `sender_cannotInsertFailures_andResultViewHasNoFailuresColumn`） |

其他檢查：
- `make lint`／`make coverage`／docker compose 驗證指令本機沒跑成，以 CI 為準；CI 的 Check 失敗只有上列 2 項，沒有 spotless／lint 失敗。
- 實作 diff 已讀：V14（`failures INT NOT NULL DEFAULT 0` 加 CHECK `>= 0`，沒給送件角色、不進 view）、`deferEvent` 歸零 failures、`recordEventFailure` 比對 failures、客戶列仍用 attempts。沒有寫死設定值，`.env.example` 只加註解。

## 結論

實作本身沒有發現問題；FAIL 的原因是兩個測試錯誤，共 2 項：
1. 驗收測試 `FailureResetAcceptanceTest` 第 48 行的 insert 少 created_at（派 A 修；修好後要在 CI 看它綠，這條「重新計」才算驗證到）。
2. worker 的 `JdbcLandingStoreIntegrationTest` 第 123 行期待值 4 應為 5（派 worker 改）。

重現：兩項都以 CI run 50209157437 的 log 為準；本機重現需要 Docker 的 `docker compose --env-file .env -f .worktrees/landing-retry-api/compose.yaml run --rm test`（本機被 hook 擋）。

## 建議

- 兩項修好後兩條都要重跑 CI。

## 追加 2026-12-18

### .agent/reports/landing-retry-api.review.md

REQUEST_CHANGES 8c6bc24

# landing-retry-api code review（PR #346，head 8c6bc24）

對照：派工單 `.agent/tasks/landing-retry-api.md`（含追加）、`docs/design/landing.md` 做法 #4、#8、自行決定「等待與失敗計數」、`docs/contracts/landing.md` §3、spec 07 §12「V14」、`docs/domain/rules.md` 收件區 #10；qa 證據 PASS 8c6bc24（CI run 50212081279，898 tests 0 failure、改到的行覆蓋率 100%）。

## 要改

1. `.env.example:74` — 註解寫「認到客戶一次就重新計」，跟實作和 spec 07 §12 V14「寫入」列相反：認到客戶後處理失敗是 `failures + 1`；歸零的時機是「這一輪認人正常跑完、仍認不到客戶、繼續等」（`deferEvent`，`failures = 0`）。維運照這行理解會判斷錯。改法：把後半句改成像「等客戶不算；中間有一輪正常跑完、繼續等客戶，就重新計」（只改註解，不動變數與值）。

## 檢查過、沒問題

| 項目 | 結果 |
|---|---|
| V14 對既有資料 | `ADD COLUMN failures INT NOT NULL DEFAULT 0`：PG 11+ 不重寫表，既有列（含 `PENDING`）都是 0；`CHECK (failures >= 0)` 只掃表驗證，既有值都是 0 必過；不回填、不改 `attempts`，符合 spec 07 §12 V14「既有列」。驗收 `legacyPendingRow_withAttemptsAlreadyAboveMax_stillGetsFullRetries` 在 CI 實跑通過 |
| expand／down | 只加欄位，舊版程式不讀可並存；down 寫在檔頭，與 spec 一致 |
| 送件帳號權限 | V12 是欄位級 `GRANT INSERT (…)`，沒有底表 SELECT／UPDATE；V14 沒加任何 GRANT，`failures` 不在 INSERT 欄位清單 → 42501；`event_import_result` 是明列欄位的 view，不會自動帶進新欄位。`FailuresColumnAcceptanceTest` 三項實跑通過 |
| 計數邏輯（設計 #8） | `deferEvent`：`attempts + 1, failures = 0`；`recordEventFailure`：`attempts + 1, failures + 1` 回傳 `failures`；客戶列照舊 `attempts`；`LandingImporter` 判斷未改，只改 log 欄名。與設計、spec 一致 |
| 交易回滾 | `deferEvent` 在持有 `FOR UPDATE SKIP LOCKED` 的列交易內：處理丟例外時 defer 連同歸零一起回滾，不會「先歸零再記失敗」；失敗在另一交易用單一 `UPDATE … RETURNING`，遞增與讀回在同一列鎖下，不會漏算 |
| 並行取件 | 回滾到記失敗之間，另一實例可能取到同一列（`next_attempt_at` 尚未延後）：兩邊都失敗就各記一次（確實失敗兩次）；對方 defer 則先歸零再 +1，順序一致；對方完成則 `status = 'PENDING'` 條件讓更新落空，`.single()` 丟例外交給 tick——這是本單之前就有的行為，本單沒有讓它變差 |
| SQL 拼接 | `failure()` 拼的 `table`、`returned` 都是程式內常數，值用參數綁定 |
| 設定 | 沒有新變數；`.env.example` 只加一行註解，沒寫值以外的東西；程式沒寫死設定 |
| 範圍 | 改動都在負責檔案與驗收測試目錄；禁區（既有 migration、`EventDispatcher`、`docs/`、`.github/`）未動 |
| 測試 | 驗收覆蓋四條驗收條件：等待超過上限後一次錯誤仍 `PENDING` → `APPLIED`、連續達上限 → `PROCESSING_FAILED`、等一輪後重新計（`FailureResetAcceptanceTest`，用 sequence 記觸發次數、不隨回滾消失）、等滿 `PROFILE_NOT_FOUND`、舊列完整重試、欄位／CHECK／權限；`JdbcLandingStoreIntegrationTest` 依設計改成等一次後回 1，並驗歸零與 attempts 合計 |

## 給 manager（非本單要改）

- 設計 `docs/design/landing.md` 自行決定表「認人成功執行一次即歸零」和派工單驗收條件「中間成功認人一次即重新計」有歧義（容易讀成「認到客戶」），本單 `.env.example` 的錯就是這樣來的；spec 07 §12 V14 寫得清楚。建議下一張 architect 單改成「有一輪正常跑完、繼續等客戶就歸零」。
