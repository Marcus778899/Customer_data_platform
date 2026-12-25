PASS 5a268b3

# trace-customer-name-fix 驗證（PR #360，head 5a268b3）

## 指令與輸出
- `npm run lint -w web`：eslint 與 tsc 都無輸出，通過。
- `npm test -w web`：`Test Files 123 passed (123)`、`Tests 1298 passed (1298)`。
- 驗收測試目錄 `web/tests/acceptance/trace-customer-name-fix/`、`web/tests/acceptance/journey-customer-ui/` 與 `web/tests/unit/trace/` 沒有 skip、.only、xfail（grep 確認）。
- CI（`gh pr checks 360`，run 50253686977）：Changes pass、Check pass（6m56s）、Security pass。

## 驗收條件
1. 根本原因：成立。回報寫明 TracePage 的 `customerLabel` 只看 `profile_snapshot` 的 name 與額外的 `GET /profiles/{id}`，沒用契約 EnrollmentDetail 已帶的 `profile_name`／`profile_identifier`。`profile_snapshot` 常為 `{}`，姓名全靠額外請求。F-6 現場為何仍未具名只是推測，見下方「根本原因的判斷」。
2. 訊息已取消、旅程被停止的標頭與副標顯示姓名：name.test.tsx 涵蓋 COMPLETED＋CANCELLED（JOURNEY_STOPPED）、ABORTED＋取消、`/profiles` 回 500、連線失敗、detail 無姓名但 `/profiles` 有姓名。麵包屑與「客戶：Alice」都斷言。全數通過。
3. 一般情境不受影響：SENT、等待中、已中止都顯示 Alice。真的沒有姓名、沒有識別碼時仍是「未具名客戶」。「姓名在客戶資料被遮罩」也退回「未具名客戶」。通過。

## 根本原因的判斷（新顯示順序）
順序：快照姓名 → detail.profile_name → 客戶資料明文姓名 → detail.profile_identifier → 客戶資料識別碼 → 未具名客戶。detail 有姓名就不發 `/profiles`（`detailName` 非 null 時 `needProfile` 為 false）。

- 只要 detail 帶非空的 `profile_name`，頁面不看 `/profiles` 的結果（200、500、失敗、晚到、masked_paths 判斷錯）就會顯示姓名。F-6 的資料是 `/profiles` 回 Alice，後端 detail 照契約（§3）也會帶 `profile_name`，所以不論舊程式為什麼沒顯示，新順序都會顯示 Alice。
- 剩下的風險：若 F-6 現場 detail 的 `profile_name` 本身是 null（後端沒帶），而 `/profiles` 同時被前端判成遮罩或時序錯誤，仍會落到「未具名客戶」。這部分沒有真後端可驗證。建議 uat 重測時在 F-6 情境檢查 `GET /enrollments/{id}` 回應的 `profile_name`。

## 邊界案例（自行補測，用 `$TMPDIR` 的暫時測試直接呼叫 model.ts，未放進 repo，4 項全過）
- detail 姓名為空字串或全空白：`detailName` 回 null，會發 `/profiles`。有 Alice 時顯示 Alice，什麼都沒有時是「未具名客戶」。
- `/profiles` 晚到（資料尚未到，undefined）：detail 有姓名時直接顯示 Alice，不等 `/profiles`。
- 客戶資料姓名被遮罩（`masked_paths` 含 `attributes.name`）但 detail 有姓名：顯示 detail 的明文 Alice。detail 也沒姓名時不顯示遮罩值，退回「未具名客戶」。
- 快照姓名被遮罩（`masked_paths` 含 `trigger_snapshot.profile_snapshot.name`）：照後端遮罩值顯示並帶 `masked: true`，沿用原行為，標頭會加「（部分資料已遮罩）」。

## 遮罩（D-082、D-083）
- detail 的 `profile_name` 依契約只在明文時帶出，不明文為 null（不回遮罩值），前端不會把遮罩姓名當明文外露。
- `profile_identifier` 帶後端遮罩值與 `masked` 旗標，標頭會加「（部分資料已遮罩）」。
- 客戶資料的姓名遇 `masked_paths` 一律不採用。

## 建議（不列 FAIL）
- `customerLabel` 與 `detailName` 對空白判斷各寫一次，可合併。
- 追加的 name.test.tsx 沒有「detail 姓名為空字串」與「/profiles 晚到」的元件層案例，目前由 `web/tests/unit/trace/customer-label.test.ts` 與上面的暫時測試覆蓋。
