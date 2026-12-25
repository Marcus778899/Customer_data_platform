APPROVE 7113e51

# login-return-flaky-fix review（PR #345）

這次比對的範圍是 `639f2e7..7113e51`，共改 3 個檔：
- `web/src/api/client.ts`：只加註解
- `web/tests/acceptance/login-return-flaky-fix/login-return.test.tsx`：新增
- `web/tests/acceptance/trace-plain-rewrite/advanced-states.test.tsx`：只改 mock

CI 在 run 50209122789 跑 7113e51，三個 job 都通過：Changes、Check、Security。

## 1. 根因分析成立

我自己對照了程式碼，結論和 worker、qa 一樣。

- `mockApi`（`web/tests/acceptance/shell/helpers.tsx:83-139`）只看一個 session 狀態，就是 `api.me`。它的預設路由這樣處理：
  - `POST /auth/login`：把 `api.me` 設成 `loginAs`
  - 其他 `GET /api/v1/*`：`api.me` 有值回 200 空清單，沒有值回 401
- 舊測試把 `/auth/me` 和 `/auth/login` 覆寫成自己的區域變數 `loggedIn`，結果登入後 `api.me` 一直是 null。所以：
  - `GET ${VER}`：沒有路由，走預設，回 401
  - `GET /profiles/...`：同樣走預設，回 401
- 401 經 `client.ts` 的 `notifyUnauthorized`（setTimeout 0）交給 `App.tsx:80` 的 handler，把畫面送回登入頁。這照的是契約 auth.md §3。
- 結果看誰先到：「標題渲染」先到就通過，「401 導向」先到就停在登入頁，等滿 15 秒也等不到標題。這和 CI 現象一致。
- qa 的證據：
  - 「登入後還有請求回 401」能 3/3 穩定重現：舊 mock 加 300ms 等待，每次都失敗
  - 間歇失敗在負載下 4 輪裡重現 1 次
- 判定沒有產品競態：真實後端登入後所有請求都帶 session，不會有「只有 /me 認得 session」的情況。登入後還收到 401 就回登入頁，是契約要的行為。所以不改程式是對的。

## 2. 修正與驗收條件

| 驗收條件 | 判定 |
|---|---|
| 根因與重現條件 | 成立，見 §1；qa 證據 §2 |
| 同樣的重現條件下不再失敗 | 成立。新測試加了穩定性斷言：等 profiles 請求發出後再等 100ms，確認標題還在、沒有登入表單、路徑沒變 |
| 深層連結、一般登入都回原頁 | 兩案都有測試。`queryByRole('form', { name: '登入' })` 對得到 `LoginPage.tsx:134` 的 `aria-label="登入"`，斷言不是空轉 |
| 沒放寬逾時、沒加重試、沒跳過 | 成立。`slow`（15 秒）在 develop 上就有，不是這次加的；advanced-states 的斷言沒有改；沒有 skip、only、retry |
| 負責檔案 | worker 只改 `web/src/api/client.ts`，在負責範圍內；兩個測試檔是 qa 的驗收測試範圍 |

## 3. 同類缺口會不會再出現

- `mockApi` 的預設路由本來就看 `api.me`，設計沒錯。缺口只在一種寫法：測試用自己的變數覆寫 `/auth/me` 或 `/auth/login`，造成兩份 session 狀態。
- 其他用到 `mockApi` 又覆寫 auth 路由的測試，我都看過了，沒有同樣問題：
  - `shell/login.test.tsx:183`、`:255`：覆寫 login，但有設 `api.me = api.loginAs`
  - `shell/csrf.test.tsx`：一開始就是已登入（`me: user()`），沒有切換
- 另外三個檔有類似的 `loggedIn` 寫法：`trace-page`、`integration`、`session-expired`。它們用自己的 fetch stub，沒有路由的請求回 404，不會回 401，不會觸發導向，也不受影響。
- qa 建議「me 有值時預設回 200 或 404」，但這個預設現在就是這樣。真正的風險是 session 狀態有兩份，方向要修正，見 backlog 建議 1。

## 4. 401 合併計時器是模組層級狀態（建議進 backlog，不擴大本單）

`client.ts` 的 `unauthorizedTimer` 是模組變數，`setUnauthorizedHandler(null)` 不會清掉還沒觸發的計時器。可能的影響有兩種：

- (a) 測試結束時還有一個 0ms 計時器沒觸發，下一個測試就在同一輪 macrotask 前掛上新的 App。舊計時器觸發時會呼叫新測試的 handler，把畫面送回登入頁。這是另一種偶發來源。
- (b) 測試用 `vi.useFakeTimers()`（全部假計時器）時觸發 401，接著 `vi.useRealTimers()` 把這個計時器丟掉。`unauthorizedTimer` 就永遠不是 null，同一個檔接下來的 401 都不會導向。

目前影響有限：vitest 預設每個檔案隔離；`freezeNow` 只假造 `Date`；用全部假計時器的只有 `tests/unit/save-delete.test.tsx`，它沒有經過 client。所以這次不會發生，屬於 minor。

## backlog 建議

1. **mockApi 只認一份 session**（qa 負責的 helper）：`opts.routes` 覆寫 `GET /api/v1/auth/me` 或 `POST /api/v1/auth/login` 時直接 throw，或在 dev 下警告，要求改用 `api.me` 或 `api.loginAs` 控制登入狀態。這樣本單的寫法就不會再出現。
2. **401 計時器跟著 handler 清除**（frontend，`web/src/api/client.ts`）：`setUnauthorizedHandler` 換掉或清空 handler 時，`clearTimeout` 還沒觸發的 `unauthorizedTimer` 並設回 null。另外補一個單元測試：「卸載後才到的 401 不會叫到下一個 handler」。

## 其他

- 新增的驗收測試對 `GET /profiles/...` 回的是 mockApi 預設的空清單，形狀和客戶資料不同。斷言只看請求有沒有發出、畫面有沒有留在原頁，不受影響，不需要改。
