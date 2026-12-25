PASS 69b9fb8

# QA：backlog-ui-spec（PR #329，第 2 輪）

設計單，不起瀏覽器（視覺由 visual-reviewer 判斷）。

## 範圍
`git diff --stat develop...HEAD`：8 個檔，全在 `docs/ui/`（backlog-ui.md、backlog-ui/delta.css、backlog-ui/index.html、canvas-interaction.md、enrollment-trace.md、journey-builder.md、journey-platform.md、MASTER.md）。`web/` 與 `.env` 沒有變動。

## MASTER.md 只新增
`git diff develop...HEAD -- docs/ui/design-system`：7 行新增（「backlog-ui-spec 增補」段），0 行刪除或修改。

## PR CI（`gh pr checks 329`）
- Changes pass
- Check pass（6m56s）
- Security pass

## 視覺評審 REVISE 10 項對照（讀 delta.css、index.html、backlog-ui.md）
1. 發送紀錄表（768）：`.res-cell` flex 加 wrap、`.res-why` nowrap、`td.nw` nowrap 都在 delta.css。已處理。
2. 圖例：規格寫「不列類別色塊」，index.html 的 `.sw` 只剩已經過、已取消、已中止、未經過。已處理，採建議 (b)。
3. 用語：MASTER 增補與規格寫「時間軸已完成→已經過」對照，不再說同一套字。已處理。
4. `.rv-cell` 固定 column，狀態在上、草稿 vN 在下。已處理。
5. `.dlg-field { flex: 0 0 auto }`。已處理。
6. 375 卡片 `td.rv-td` 的 gap 改 `var(--space-1) 0`。已處理。
7. `.node .n-name { text-wrap: balance }`。已處理。
8. `.dlg-title { text-wrap: balance }`。已處理。
9. 標頭「已中止」徽章前置 `#i-stop` 圖示（index.html 第 373 行）。已處理。
10. 已取消與已中止的時間列都用「→」（第 386、387、475、480 行）。已處理。

## 其他驗收條件
- 三項各有規格與設計稿，改到的既有段落在 canvas-interaction、enrollment-trace、journey-builder、journey-platform 都標了「backlog-ui-spec 修改」。
- `backlog-ui.md` 第 38 行有「給 frontend：要 grep 的字」。
- 「自行決定」表：本輪沒有重讀，第 1 輪已存在。
- D-050（旅程列表不顯示人數）：設計稿與規格新增的列表審核欄只有審核狀態與草稿 vN，沒有人數欄。沒有違反。

## 未驗證
- 各斷點的實際畫面沒有看（依指示）。

## 建議
- 無。
