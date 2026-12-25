# 派工單 auth-password-limit-api

- **類型**：fix
- **負責**：backend
- **目標**：改密碼 API 加嘗試次數限制（#155，資安 v0.2.0 L-2）
- **背景**：設計 landing-design 做法 #11：`LoginRateLimiter` 加以 `user_id` 為鍵的改密碼計數（同門檻、同鎖定時間，與登入計數分開），`UserService` 改密碼前檢查、錯誤時計數；鎖定期間不登出既有 session（D-071 不變）；沿用既有設定，不新增變數
- **設計依據**：`docs/design/landing.md`（做法 #11、受影響的既有驗收測試）；`docs/contracts/auth.md` §2 `POST /auth/password`、§3「改密碼限速」；`docs/domain/rules.md`「登入限速」；D-071
- **相依**：無
- **負責檔案**：
  - `api/src/main/java/com/cdp/security/LoginRateLimiter.java`
  - `api/src/main/java/com/cdp/user/UserService.java`
  - 上列的單元測試
- **禁區**：其他 `api/src/main/`；`docs/`；`.github/`；不可讀 .env
- **驗收測試**：
  - `api/src/test/java/com/cdp/acceptance/auth-password-limit-api/`
  - `api/src/test/java/com/cdp/acceptance/user-auth-api/LoginRateLimitAcceptanceTest.java`（`password_endpoint_does_not_count` 依新契約改寫：第 4 次起 `429`，登入不受影響的斷言保留）
- **驗收條件**：
  - [ ] 舊密碼連錯達門檻後 `429` `LOGIN_RATE_LIMITED`，鎖定時間同登入
  - [ ] 改密碼計數與登入計數分開，互不影響
  - [ ] 鎖定期間既有 session 不被登出
  - [ ] 完成後關閉 #155
- **驗證指令**：`make lint`；`make coverage`；`docker compose --env-file .env -f .worktrees/auth-password-limit-api/compose.yaml run --rm test`
- **回報檔**：`.agent/reports/auth-password-limit-api.json`

## 執行資訊（ae task 產生）

- Issue：#324
- 分支：`fix/auth-password-limit-api`（從 develop 開出）
- 工作目錄：`.worktrees/auth-password-limit-api`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝

## 追加 2026-12-12

### .agent/reports/drafts/auth-password-limit-api-note.md

### manager：負責檔案補列單元測試路徑

原派工單寫「上列的單元測試」沒列路徑，補列（程式不用改）：

- **負責檔案**：
  - `api/src/test/java/com/cdp/security/LoginRateLimiterTest.java`
  - `api/src/test/java/com/cdp/user/UserServiceTest.java`
