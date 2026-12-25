PASS 3917ccb

# user-audit-api 驗證（PR #337，第 2 輪，commit 3917ccb）

本機限制（Docker 驗收被 hook 擋、Mockito 無法 self-attach）不繞過；證據取自 PR CI run 50090356856 的原始 log（`gh run view 50090356856 --repo Marcus778899/Customer_data_platform --attempt 2 --log`）與原始碼閱讀。run headSha = 3917ccb734e6d19...，與工作目錄 HEAD 一致。

## CI 結果

第 1 次（attempt 1）失敗，照實記錄：
- Test with coverage 失敗，原因是前端 `web/tests/acceptance/trace-plain-rewrite/advanced-states.test.tsx`「深層連結 401 → 登入 → 回原軌跡頁並顯示白話畫面」（`Unable to find role="heading" and name /旅程的進度/`，逾時 15268ms）。
- 本單沒動前端（`git diff develop...3917ccb --stat -- web` 無變動），該失敗與本單無關，另開單處理。
- 同一 log 中 user-audit-api 的後端測試在第 1 次已不是失敗項（第 1 次失敗的只有該前端測試）。

第 2 次（attempt 2）全部成功：
- Lint：success（`make lint`）
- Test with coverage：success（`make coverage`），後端 `Tests run: 855, Failures: 0, Errors: 0, Skipped: 0`、`BUILD SUCCESS`；前端 `Test Files 107 passed (107)`
- Coverage of changed lines：success，「改到的程式碼覆蓋率 100.0%（95 行），門檻 80%」
- Security、Changes 工作：success
- 本單測試實際有跑且通過（log 原文）：
  - com.cdp.user.UserAuditServiceTest：3 通過
  - com.cdp.user.UserServiceTest：14 通過
  - com.cdp.acceptance.useraudit.JourneyApprovalTraceAcceptanceTest：4 通過
  - com.cdp.acceptance.useraudit.UserAuditRecordingAcceptanceTest：13 通過
  - com.cdp.acceptance.useraudit.SchemaV13AcceptanceTest：6 通過（V13 DDL 與 CHECK 的 NULL 分支在 PostgreSQL 18.7 實跑）
  - com.cdp.acceptance.useraudit.UserAuditQueryAcceptanceTest：11 通過
- 這張單的測試目錄與 user 套件下 `@Disabled`／`@Ignore`／`assumeTrue` 計數為 0；Skipped: 0。

## 上一輪問題的修正是否讓防洩漏檢查變弱

`git diff c9afa91 3917ccb`：測試只改一處。
- 舊：`assertThat(text).doesNotContain("password").doesNotContain("hash").doesNotContain("email")`
- 新：先 `text.replace("password_reset", "")`，再對剩餘文字 `doesNotContain("password")`、`"hash"`、`"email"`。
- 只移除契約規定的合法 action 值 `PASSWORD_RESET`（text 已轉小寫）；其他任何含 password 的文字（欄位名、密碼值）仍會被抓到。同一測試另有 `doesNotContain(NEW_PASSWORD)`、`doesNotContain(PASSWORD)`、email 兩項、欄位集合 `containsExactlyInAnyOrder`，皆未動。沒有變弱。
- 另一個檔案變動：`UserAuditService.java` 只加一行 Javadoc，無行為變動。

## 驗收條件逐條

1. 四種動作各一筆、PATCH 多項順序（ROLE、STATUS、PASSWORD，查詢 `at desc, seq desc`）：UserAuditRecordingAcceptanceTest 13 項、UserServiceTest 14 項通過。通過。
2. 無變更、只改名稱、400／404／EMAIL_TAKEN／LAST_ADMIN 不寫紀錄：同上測試通過（create 在交易內，EMAIL_TAKEN rollback）。通過。
3. 操作者登入者記 user_id、管理金鑰記 null：Recording 測試通過。通過。
4. `GET /api/v1/user-audit` ADMIN（含管理金鑰）才可查、其他角色 403、未登入 401、篩選、分頁、400：UserAuditQueryAcceptanceTest 11 項、UserAuditServiceTest 3 項通過。通過。
5. 回應與資料表不含 email、密碼、雜湊：回應測試（第 2 次通過）與資料表欄位測試通過，斷言未變弱（見上）。通過。
6. 端到端三案例核准仍 200 且查得到關聯：JourneyApprovalTraceAcceptanceTest 4 項通過。通過。

## 其他檢查

- 驗收指令 `make lint`、`make coverage` 對應 CI 步驟皆有跑且成功；`docker compose … run --rm test` 本機不可跑，以 CI 的 Testcontainers 全量測試（855 通過）為準。
- 寫死設定值：新增程式與 migration 無 port、網址、token。
- 無測試被 skip／xfail／only。

## 問題數：0

## 建議（不列 FAIL）

- 前端 `advanced-states.test.tsx`「深層連結 401 → 登入」在 CI 偶發失敗（第 1 次失敗、重跑通過），疑似 flaky，另開單處理。
- 驗收測試資料夾 `user-audit-api` 與 package `com.cdp.acceptance.useraudit` 名稱不一致，不影響執行。
