TEST_WRONG 104aede

驗收測試 lock 檢查：跟 lock（commit 257b5b6）時一樣，沒被改過

觸發：worker 的 disputes 3 項（不是 qa FAIL，沒有 qa 證據項目要判）。3 項都成立：測試與規格矛盾，實作在這 3 點符合規格，不用改。

## 逐條判定

### 1. 取消時間的日期寫法 — 測試錯

- 測試：`web/tests/acceptance/backlog-ui-fix/trace-cancelled.test.tsx`「時間軸 > 時間『進入時間 → 取消時間 取消』…」（第 75～81 行，斷言在第 80 行）
- 規格：
  - `docs/ui/backlog-ui.md`「時間軸『已取消』」：時間「進入時間 → 取消時間 取消」，只定組法與分隔符，沒有另定日期格式
  - `docs/ui/backlog-ui/index.html` 第 475 行：設計稿就畫「昨天 21:03 → 昨天 21:04 取消」（第 386、487 行是「今天 …取消」）
  - `docs/ui/enrollment-trace.md`「自行決定」時間列：本地時間＋「今天／昨天／明天」
- 理由：測試把現在凍結在 2026-10-22 12:00（台北），取消時間是 10-21 11:30，屬於昨天，照規格要顯示「昨天 11:30」。實際輸出「10/20（二）10:00 → 昨天 11:30 取消」正確；要求「10/21（三）11:30」與設計稿相反。
- 怎麼改：
  - 第 80 行期望改成 `/10\/20（二）10:00 → 昨天 11:30 取消$/`
  - 第 75 行測試名稱的「取消 10/21（三）11:30」改成「取消 10/21 11:30（現在是 10/22，顯示『昨天 11:30』）」
  - 第 76～79 行（凍結時間、資料、取值）不動

### 2. 事件篩選：比較下拉的三個分組 — 測試錯（查詢範圍太大）

- 測試：`web/tests/acceptance/canvas-zoom-filter-fix/number-compare.test.tsx`「事件篩選：型別不明欄位… > 比較下拉有 11 個比較，分成…三個 optgroup」（第 69～77 行，查詢在第 74 行）
- 規格：`docs/ui/backlog-ui.md`「欄位下拉」：條件節點、事件篩選都用原生 `select`＋`optgroup`，事件篩選有「這個事件的屬性」一組；`docs/ui/canvas-interaction.md` §3：比較選單分「數字比大小」「比對內容」「有沒有填」
- 理由：測試要驗的是比較下拉，卻取整列的 `optgroup`。欄位下拉依新規格有了分組，整列就多一組。比較下拉本身的三組沒變。
- 怎麼改：第 74 行改成 `const groups = [...within(row).getByLabelText('比較').querySelectorAll('optgroup')]`；第 73、75、76 行不動（仍要求恰好三組、順序與第一組的值）

### 3. 條件節點：比較下拉的三個分組 — 測試錯（同第 2 項）

- 測試：`web/tests/acceptance/canvas-zoom-filter-fix/number-compare.test.tsx`「條件節點同一套… > 型別不明的事件屬性（cart_id）：全列比較並分三組」（第 244～249 行，斷言在第 248 行）
- 規格：同第 2 項；條件節點的欄位下拉有「客戶資料」「這個事件的屬性」兩組
- 理由：同第 2 項，整列多出欄位下拉的兩組
- 怎麼改：第 248 行的 `row.querySelectorAll('optgroup')` 改成 `within(row).getByLabelText('比較').querySelectorAll('optgroup')`，期望值不動

## 要改的檔案

| 檔案 | 行 | 在這張單的驗收測試範圍內 |
|---|---|---|
| `web/tests/acceptance/backlog-ui-fix/trace-cancelled.test.tsx` | 75、80 | 是 |
| `web/tests/acceptance/canvas-zoom-filter-fix/number-compare.test.tsx` | 74、248 | 否，manager 要先追加到派工單「驗收測試」再交給 qa |

欄位下拉自己的分組已由 `web/tests/acceptance/backlog-ui-fix/field-select.test.tsx` 驗，第 2、3 項縮小範圍不會少測。

## 驗證

- 工作目錄現況（104aede）：`npm test -w web -- tests/acceptance/backlog-ui-fix tests/acceptance/canvas-zoom-filter-fix` → 3 failed、83 passed，失敗的就是上面 3 項
- 在暫存目錄的副本套用第 74、80、248 行的改法（沒動工作目錄），跑這兩個檔：45 passed、0 failed
- 沒有跑完整前端測試與 lint；qa 改完後要跑 `npm run lint -w web`、`npm test -w web`

## 契約問題

無。取消時間的格式由設計稿與 `enrollment-trace.md` 已能判定，不用補規格，也沒有待決定。

本裁決只涵蓋這 3 項爭議，不代表回報裡 `open_questions` 的其他做法已通過 review。
