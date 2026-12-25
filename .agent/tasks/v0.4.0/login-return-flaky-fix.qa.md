PASS 7113e51

# login-return-flaky-fix 驗證（PR #345）

## 1. 自己重跑（最新 commit 7113e51，在 .worktrees/login-return-flaky-fix）
- `npm run lint -w web`：eslint . && tsc --noEmit，無輸出、無錯誤
- `npm test -w web`：Test Files 117 passed (117)；Tests 1255 passed (1255)
- 新驗收測試加修正後的 advanced-states 連跑 5 次：每次 Tests 23 passed (23)

## 2. 根本原因獨立確認
重現方式：把修正前（develop）的 mock 寫法複製到 repo 外暫存目錄的測試，登入後等標題出現，再多等 300ms，看畫面。
- 修正前 mock（只讓 /me 與 enrollment detail 帶 session，旅程版本沒有路由）連跑 3 次，3 次都在標題出現後被送回登入頁：`AssertionError: expected <form class="login-form"> to be null`。
- 這 3 次的呼叫紀錄都有 `GET /journeys/.../versions/3` 與 `GET /profiles/...`。這些請求落到預設模擬，回 401。
- client.ts 對 401 在 setTimeout 0 後導向登入頁（契約 auth.md §3）。所以結果取決於「標題出現」與「401 導向」誰先到：
  - 先看到標題時，測試通過。
  - 負載下 401 導向先到時，畫面停在登入頁，`findByRole` 等 15 秒也等不到標題。這就是 CI 的失敗。
- 修正前的失敗是間歇的。我把舊測試與同目錄其他檔案一起在 CPU 負載下跑，4 輪裡有 1 輪失敗：第一輪（3 個忙碌程序）舊測試等滿 15185ms 後失敗。其餘 3 輪只跑新測試，都通過（6 + 6 + 12 次）。
- 舊測試單獨跑（整檔 8 次、-t 6 次、加 8 個忙碌程序）都通過。負載與前一個測試這兩個條件，我沒能穩定重現間歇失敗。
- 根因本身（登入後版本與客戶請求回 401）則能 3/3 穩定重現。
- 結論：產品沒有競態。登入後仍有請求回 401 就回登入頁，是契約的設計。問題在測試的 mock 不完整。與 worker、qa 的結論一致，不改行為。

## 3. 修正後
- 修正後的 mock 讓登入後所有請求（detail、versions）都用同一份 `api.me` 判斷 session，不再有 401。
- 新增的 `login-return.test.tsx` 另外加了一道穩定性斷言：等版本與客戶請求都回來，再等 100ms，確認標題仍在、沒有登入表單、路徑未變。
- 我在修正前的 mock 上加同樣的 300ms 等待，必定失敗。修正後的測試同樣條件下穩定通過。
- 驗收條件「深層連結、一般登入」兩種都有測試，且都通過。

## 4. 沒放寬、沒重試、沒跳過
- advanced-states.test.tsx 的 diff：只改 mock（改用 `api.me`、補 `VER` 路由、`installPolyfills`）與 import，斷言一條都沒動。
- 15 秒的 `slow` 在 develop 上就有（第 239 行），不是這次新增。測試逾時設定沒改。
- 在 login-return-flaky-fix 目錄與 advanced-states.test.tsx 搜尋 `.skip`、`.only`、`retry`、`xfail`：無結果。
- 程式變動只有 `web/src/api/client.ts` 的註解（5 行加、1 行減）。

## 5. 覆蓋率與 CI
- PR #345 的 CI（run 50209122789，headSha 7113e51，與 PR head 相同）：Changes pass、Check pass（6m53s）、Security pass。
- 我自己沒跑 `npm test -w web -- --coverage`。覆蓋率閘門以 Check job 為準，它在 7113e51 上通過。

## 建議
- 這類「mock 只帶部分路由」的測試，預設模擬回 401 會讓畫面被送回登入頁。可考慮讓 `mockApi` 的預設路由在 `me` 有值時回 200 或 404，避免類似的靜默 401。這超出本單範圍。
- 我留在 repo 外暫存目錄的測試副本已刪除。
