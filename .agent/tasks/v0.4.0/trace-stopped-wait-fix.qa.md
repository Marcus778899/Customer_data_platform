PASS 2090e79

# QA 證據 trace-stopped-wait-fix（PR #353，head 2090e79）

## 指令與輸出
- `npm run lint -w web`：`eslint . && tsc --noEmit` 無輸出，exit 0
- `npm test -w web`：`Test Files 120 passed (120)`、`Tests 1272 passed (1272)`
- 驗收／單元測試檔無 skip、.only、xfail（grep 確認）
- PR CI（`gh pr checks 353 --repo Marcus778899/Customer_data_platform`）：Changes pass、Check pass（6m41s）、Security pass

## 驗收條件
1. 等待中被停止只出現一次灰色「已中止」：`web/tests/acceptance/trace-stopped-wait-fix/stopped.test.tsx` 通過；我另寫的 buildSteps 邊界測試也確認只有一個 kind=stopped 的步驟
2. 流程圖節點與進階資訊與時間軸一致：`deriveOverlay` 與 `buildSteps` 都用同一個 `foldStopped`（程式 diff 確認 stopAt 同源）；驗收測試通過
3. 正常等待結束、#264 被取消的發送不受影響：非 ABORTED 時 `foldStopped` 原樣回傳（我的測試確認 COMPLETED、FAILED 不摺）；trace-cancelled-fix、backlog-ui-fix 既有驗收在全套測試中通過

## Review 必改項
- 只用契約欄位判斷：`isStopRow = exited_at !== null && out_port === null`，且僅 ABORTED 才摺；`web/src/plain/index.ts`、`web/src/graph/model.ts`、`web/src/pages/trace/model.ts` grep 不到 `decision_reason`、「旅程已停止」
- buildSteps 與 deriveOverlay 共用 `foldStopped` 回傳的 `stopAt`
- 單元測試已補原因文字任意的案例（`fold-stopped.test.ts`）

## 自補邊界案例（scratchpad 內獨立 vitest，6 項全過，未放進 repo）
- decision_reason 是任意文字（"foo"、"任意文字 xyz"）仍摺成一筆已中止
- 迴圈多次經過同節點（w,b,w,b,w 後被停止）：早先正常離開的經過全保留，只摺最後未離開那列，stopAt 是停止列，只有一個 stopped 步驟
- ABORTED 但最後一列是正常走過（有 out_port）：不摺、folded 為空
- ABORTED、同節點有舊的正常列加未離開列但沒有停止列：不摺
- 發送節點被停止：取消的 delivery 掛在被摺掉那列 seq 或停止列 seq，兩種都顯示「訊息已取消」
- 非 ABORTED（COMPLETED、FAILED）：不動

## 問題數量：0

## 建議（不列 FAIL）
- review 已提的後端／契約問題：`JourneyStopSweeper` 另接停止列而沒關掉原未離開列，契約 §4.5 宜寫明或讓 sweeper 關閉原列（architect 單）
- 前端只在「ABORTED 且同節點有未離開列」時摺；若日後後端改成關掉原列，前端仍相容（無未離開列則不摺，stopAt 取最後一列）
