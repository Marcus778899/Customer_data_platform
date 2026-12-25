# 派工單 user-audit-api

- **類型**：feat
- **負責**：backend
- **目標**：實作使用者帳號稽核紀錄與查詢 API（#269）：建立、角色變更、停用／啟用、管理員重設密碼都留紀錄，不擋任何操作
- **背景**：
  - 設計已合併（PR #333）；D-098 只留紀錄、不擋核准；沒有畫面
  - 稽核表不設外鍵（既有 `LastAdminAcceptanceTest` 會清空 `app_user`）；不回填舊帳號
  - V13 的 DDL 還沒在 PostgreSQL 實跑過，本單要驗證，含 CHECK 的 NULL 分支；V13 若已被用掉就改用下一號並回報
  - 本機環境限制：`docker compose … run --rm test` 可能被 hook 擋、Mockito 可能無法 self-attach；不要繞過。回報的 verification 只寫實際跑完且通過的指令，沒跑成的如實寫明「以 PR CI 為準」
  - 回報檔格式照 `.claude/skills/agent-engineering/contracts/report.schema.json`，交件前逐欄核對
- **設計依據**：`docs/design/user-audit.md`；`docs/contracts/auth.md` §2、§4、§4.1；`docs/contracts/journeys.md`（`Review`、`UserRef`）；spec 07 §12「V13」；`docs/domain/rules.md`「帳號稽核」；D-098
- **相依**：user-audit-design
- **負責檔案**：
  - `api/src/main/resources/db/migration/V13__app_user_audit.sql`
  - `api/src/main/java/com/cdp/user/`
  - `api/src/main/java/com/cdp/security/SecurityConfig.java`
  - `api/src/test/java/com/cdp/user/`
- **禁區**：`ReviewPolicy`；既有 migration；`api/src/main/java/com/cdp/landing/`、`api/src/main/java/com/cdp/ingest/`；`docs/`；`.github/`；不可讀 .env；要改其他既有測試檔先回報
- **驗收測試**：`api/src/test/java/com/cdp/acceptance/user-audit-api/`
- **驗收條件**（對應布告欄「列入範圍的 backlog 全部修好」#269）：
  - [ ] 四種動作各寫一筆且前後值正確；一次 `PATCH` 多項變更的筆數與順序照契約 §4.1
  - [ ] 沒有變更、只改名稱、`400`／`404`／`EMAIL_TAKEN`／`LAST_ADMIN` 都不寫紀錄
  - [ ] 操作者：登入者記其 `user_id`，管理金鑰記 null
  - [ ] `GET /api/v1/user-audit` 只有 `ADMIN`（含管理金鑰）可查，其他角色 `403`、未登入 `401`；篩選、分頁與 `400` 照契約
  - [ ] 回應與資料表都不含 email、密碼、雜湊
  - [ ] 端到端三案例（分身送審本人核准、本人送審分身核准、兩個都是分身）核准都仍 `200`，且依契約 §4.1 步驟查得到關聯
- **驗證指令**：`make lint`；`make coverage`；`docker compose --env-file .env -f .worktrees/user-audit-api/compose.yaml run --rm test`
- **回報檔**：`.agent/reports/user-audit-api.json`

## 執行資訊（ae task 產生）

- Issue：#335
- 分支：`feat/user-audit-api`（從 develop 開出）
- 工作目錄：`.worktrees/user-audit-api`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝

## 追加 2026-12-17

### .agent/reports/user-audit-api.qa.md

FAIL c9afa91

# user-audit-api 驗證（PR #337，commit c9afa91）

本機限制（Docker 驗收被 hook 擋、Mockito 無法 self-attach）不繞過；證據以 PR CI run 50088174962 的原始 log 為準（`gh run view 50088174962 --repo Marcus778899/Customer_data_platform --log-failed`），再加上原始碼逐行閱讀。

## CI 結果

- Lint 步驟 success；Test with coverage failure；「Coverage of changed lines」因前一步失敗被 skipped（覆蓋率沒有驗證到）。
- `Tests run: 855, Failures: 1, Errors: 0, Skipped: 0`
- 新增測試類別：
  - UserAuditServiceTest 3 通過
  - JourneyApprovalTraceAcceptanceTest 4 通過
  - SchemaV13AcceptanceTest 6 通過（V13 DDL 與 CHECK 的 NULL 分支在 PostgreSQL 實跑通過）
  - UserAuditQueryAcceptanceTest 11 通過
  - UserAuditRecordingAcceptanceTest 13 中 1 失敗
- 失敗：`UserAuditRecordingAcceptanceTest.response_has_exactly_the_contract_fields_and_no_email_or_secret`（第 252 行 `doesNotContain("password")`）
- 測試沒有 skip／Disabled／xfail（grep 驗證為 0）。

## 問題 1（測試錯誤，不是實作問題）

- 契約 auth.md §4.1 規定 `action` 為 `USER_CREATED`／`ROLE_CHANGED`／`STATUS_CHANGED`／`PASSWORD_RESET`。該測試先對該帳號做了 `password` 重設，回應必然含 `"action":"PASSWORD_RESET"`。
- 第 248 行把整個回應轉小寫，第 252 行再斷言不含 `"password"`，所以必定失敗，與實作是否洩漏密碼無關。
- 這條斷言比契約嚴：契約只要求不含 email、密碼、雜湊。
- 實作端確認：`UserAuditEntry` 只有 audit_id、at、action、user、actor、old_value、new_value；PASSWORD_RESET 的 old／new 為 null，V13 CHECK 也要求如此。沒有洩漏。
- 修法：測試改成檢查欄位名稱（第 242–246 行 `containsExactlyInAnyOrder` 已涵蓋），並拿掉 `"password"` 子字串斷言，或先把 `PASSWORD_RESET` 從文字移除再比對。`"hash"`、`"email"` 兩個子字串斷言可留。

## 同一測試其他斷言是否有效

- 第 248 行轉小寫，第 249、250 行 email 也轉小寫，比對有效。
- 第 251 行：`NEW_PASSWORD = "another-long-password-9"`、`PASSWORD = "correct-horse-battery"` 都是全小寫常數，轉小寫比對沒有失效。
- 第 252 行：`"hash"`、`"email"` 兩項能真的比到。`"password"` 是上述必然失敗項。
- `table_has_no_email_password_or_hash_column...` 測試：`uniqueEmail()` 是 `...@Example.com`（大寫 E），該測試先把列轉小寫再比 `@example.com`，有效。`$2a$`、`$2b$` 為小寫，OK。該測試在 CI 通過。
- 結論：只有 `"password"` 這一項有問題，其餘斷言有效，沒有永遠通過的假斷言。

## 驗收條件逐條（依 CI 結果與程式碼閱讀）

1. 四種動作各寫一筆、一次 PATCH 順序：`UserService.update` 依 ROLE、STATUS、PASSWORD 寫入（seq 遞增）；查詢 `at desc, seq desc`，回應順序為 PASSWORD_RESET、STATUS_CHANGED、ROLE_CHANGED，與契約相符。CI 的 Recording 測試中除上述 1 項外全過。通過。
2. 無變更、只改名稱、400／404／EMAIL_TAKEN／LAST_ADMIN 不寫紀錄：create 在 `tx.execute` 內，EMAIL_TAKEN 會 rollback；update 驗證與 LAST_ADMIN 在寫入前。CI 測試通過。通過。
3. 操作者：`Caller.of(auth).userId()`，管理金鑰為 null。CI 通過。通過。
4. `GET /api/v1/user-audit` 權限、篩選、分頁、400：`SecurityConfig` 設 `GET /user-audit` 為 admin；`UserAuditService` 驗 user_id／actor_id／limit／cursor。Query 測試 11 項全過。通過。
5. 回應與資料表不含 email、密碼、雜湊：資料表欄位與回應欄位實測無此類內容（資料表測試 CI 通過；回應測試因問題 1 的錯誤斷言而失敗，欄位集合斷言在失敗行之前已通過）。實作符合；該測試待修正後才算驗證完成。
6. 端到端三案例：JourneyApprovalTraceAcceptanceTest 4 項通過。通過。

## 其他檢查

- Lint：CI 的 Lint 步驟 success（本機未重跑）。
- 覆蓋率：`make coverage` 對應的 CI 步驟被 skipped，沒有證據，這張單的 `make coverage` 驗收指令未被驗證。測試修好後必須再跑一次 CI。
- 寫死設定值：新增程式與 migration 中沒有 port、網址、token。
- 回報檔：`verification.command` 只寫 `./mvnw -o test-compile`，並如實註明其他以 PR CI 為準，格式沒有問題。

## 結論與下一步（問題數：1）

- 實作符合契約，唯一失敗來自測試的過嚴斷言（問題 1）。
- 重現：以 CI log 為準，或在能跑 Docker 的環境執行 `docker compose --env-file .env -f .worktrees/user-audit-api/compose.yaml run --rm test`，`UserAuditRecordingAcceptanceTest` 第 252 行失敗。
- 請 manager 派 qa A 修正該斷言並 lock（驗收測試目錄 `api/src/test/java/com/cdp/acceptance/user-audit-api/`），之後由 CI 確認 855 全過且 coverage 步驟有跑。

## 建議（不列 FAIL）

- 驗收測試資料夾 `user-audit-api` 與 package `com.cdp.acceptance.useraudit` 名稱不一致，可留意但不影響執行。
