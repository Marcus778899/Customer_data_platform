PASS 7d809aa

# QA auth-password-limit-api（PR #326，head 7d809aa）

本機 Docker 驗收被 hook 擋、Mockito 在 sandbox 無法 self-attach，後端測試以 PR CI 為準（manager 指示）。我自己用 gh 取得 CI 原始輸出，並確認 CI 跑的 head 與工作目錄 HEAD 相同（7d809aa）。

## CI（gh pr checks 326）
- Changes pass、Check pass（6m10s）、Security pass（重跑後；第一次 Maven 429）。
- Check job 的 make coverage 日誌（`gh run view 49001318091 --log --job 150720933755`）：
  - `Tests run: 11, Failures: 0, Errors: 0, Skipped: 0 -- com.cdp.user.UserServiceTest`
  - `Tests run: 12, ... Skipped: 0 -- com.cdp.acceptance.userauth.LoginRateLimitAcceptanceTest`
  - `Tests run: 13, ... Skipped: 0 -- com.cdp.acceptance.authpasswordlimitapi.PasswordRateLimitAcceptanceTest`
  - `Tests run: 17, ... Skipped: 0 -- com.cdp.security.LoginRateLimiterTest`
  - 全部：`Tests run: 767, Failures: 0, Errors: 0, Skipped: 0`，`BUILD SUCCESS`；覆蓋率閘門步驟（ae ci coverage-gate）有執行並通過。
- 沒有 skip、@Disabled。

## 驗收條件對照
1. 舊密碼連錯達門檻後 429 LOGIN_RATE_LIMITED、鎖定時間同登入：`locks_after_max_failures_even_with_correct_current_password_and_does_not_change_password`、`retry_after_is_remaining_seconds_rounded_up`、`lock_expires_after_the_lockout_period`、`attempts_while_locked_do_not_extend_the_lock`、`counter_restarts_...`、`success_resets_the_counter`、`validation_errors_do_not_count`；程式用同一組 `maxFailures`、`lockout`（`byPasswordChange` Table），先於 BCrypt 檢查。與 auth.md §3「改密碼限速」逐列相符。通過。
2. 計數與登入分開：`password_failures_do_not_affect_login_counter`、`login_lock_does_not_affect_password_change`、`login_failures_do_not_count_toward_password_lock`、`successful_login_does_not_reset_password_counter`、`other_users_are_not_affected`；程式為獨立 Table，以 user_id 為鍵。通過。
3. 鎖定期間 session 不登出：`lock_does_not_log_out_existing_sessions`（鎖定路徑只丟 ApiException，不動 session）。通過。
4. 關閉 #155：合併後由 manager 處理（不是 qa 範圍）。

舊測試 `LoginRateLimitAcceptanceTest.password_endpoint_does_not_count` 已改成新契約，同檔 12 個測試全綠。

## 程式審讀
- `LoginRateLimiter.tryBeginPasswordChange/finishPasswordChange`：與登入共用全域併發 Semaphore，鎖定時釋放名額，finally 中 finish，結果 ABORTED 不計數（例外情況）。
- `UserService.changePassword`：鎖定檢查在 BCrypt 之前；密碼錯 → FAILURE；成功 → SUCCESS；Retry-After 經 RequestContextHolder 設標頭。
- 搜尋寫死設定：新增程式沒有 port、網址、token；沿用既有設定，沒有新增環境變數。

## 建議（不列 FAIL）
- worker 回報的 open question：鎖定中若同時送無效 body，先回 400（驗證在鎖定前、不計數），契約寫「鎖定中任何 POST」→ 429。邊界極小，review 時決定是否要在契約註明或調整順序。
- Retry-After 靠 RequestContextHolder 設標頭，較乾淨的做法是 ApiException 支援標頭（common/web 在這張單的禁區），可排 backlog。
- 併發（門檻數個同時進行）的改密碼路徑只有 LoginRateLimiterTest 單元層面覆蓋，沒有整合層測試；非本單驗收條件。
- 本機未能執行測試與 lint（sandbox 限制），結論僅依 CI 輸出與程式審讀。
