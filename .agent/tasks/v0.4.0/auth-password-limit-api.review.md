APPROVE 7d809aa

# Review auth-password-limit-api（PR #326，head 7d809aa）

## 檢查範圍
- `gh pr diff 326`：6 個檔，都在負責檔案或驗收測試範圍內（`LoginRateLimiter.java`、`UserService.java`、`LoginRateLimiterTest.java`、`UserServiceTest.java`、驗收 `auth-password-limit-api/`、`user-auth-api/LoginRateLimitAcceptanceTest.java`）。沒有改到禁區（其他 `api/src/main/`、`docs/`、`.github/`）
- 對照：派工單、`docs/design/landing.md` 做法 #11、`docs/contracts/auth.md` §2 `POST /auth/password`、§3「改密碼限速」、D-071
- CI（`gh pr checks 326`）：Changes、Check（make coverage 767 tests 0 failure，含覆蓋率閘門）、Security 全部 pass；head 與工作目錄 HEAD 相同

## 對照契約 §3「改密碼限速」
| 條文 | 實作 | 結果 |
|---|---|---|
| 計算維度 user_id、與登入分開 | 獨立 `byPasswordChange` Table，鍵是 session 的 `userId`；登入用 `byAccount`／`bySource` | 符合 |
| 舊密碼錯才 +1、逾 lockout 歸零、成功歸零、達門檻鎖到最後失敗 + lockout、鎖定中不計數不延長 | 沿用既有 `Table`（`resetOnSuccess=true`、`maxFailures`、`lockout`）；只有 `hasher.matches` 失敗設 `FAILURE`，其他例外 `ABORTED` 不計 | 符合 |
| 鎖定中含正確舊密碼 → 429 `LOGIN_RATE_LIMITED`、Retry-After、不跑 BCrypt、不改密碼、不登出 | `tryBeginPasswordChange` 在 `hasher.matches` 前；鎖定路徑只丟 `ApiException`，未碰 session epoch；Retry-After 用既有 `retryAfterSeconds` | 符合 |
| 併發同上表（user_id 取代 email）、記憶體 | 同一 Table 的 inFlight 規則（Retry-After 1）＋共用全域 `concurrency` Semaphore；LRU 上限沿用 `capacity` | 符合 |
| 不新增設定 | 沒有新環境變數、沒有寫死值 | 符合 |

名額釋放：鎖定時立即 `release()`；取得名額後一律在 `finally` 呼叫 `finishPasswordChange`，沒有洩漏路徑。

## 測試
- 驗收 `PasswordRateLimitAcceptanceTest` 13 項涵蓋三條驗收條件（門檻與 Retry-After 進位、到期、不延長、歸零、400 不計、雙向分開計數、session 不登出、其他使用者不受影響）；`LoginRateLimitAcceptanceTest.password_endpoint_*` 依派工單改寫為第 4 次 429、登入不受影響
- 單元：`LoginRateLimiterTest` 2 項、`UserServiceTest` 3 項（含鎖定時不呼叫 `hasher.matches`、不 update），成功／失敗／邊界都有

## 非阻擋意見（不要求本單修改）
1. 鎖定中送無效 body 先回 400（驗證在鎖定前、不計數）：與登入端點（`AuthController` 先驗證再 `tryBegin`）同一順序，契約「任何 POST（含正確舊密碼）」的重點是不論舊密碼對錯；判定不算偏離契約。若要明文化，下一張動 auth.md 的設計單補一句「`400` 先於限速檢查」
2. Retry-After 經 `RequestContextHolder` 設在回應上：可用（驗收測試有斷言標頭存在且值正確）；`ApiException` 支援 headers 屬 `common/web`，可排 backlog
3. 改密碼與登入共用全域併發 Semaphore：符合契約「同上表併發」；大量改密碼請求會佔登入名額，但每次都需有效 session，風險低

甲方決策：無
