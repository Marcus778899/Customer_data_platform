# 派工單 trace-stopped-wait-fix

- **類型**：fix
- **負責**：frontend
- **目標**：停止旅程後，等待中客戶的軌跡頁不再多出一筆綠色「已完成」的假步驟（uat v0.4.0 F-4，major）
- **背景**：
  - 重現與截圖見 `docs/uat/v0.4.0.md` F-4：停止「Demo long wait (PT2H)」後，Bob 的時間軸出現兩筆「等 2 小時」：第 1 筆灰色「已中止」（正確），第 2 筆綠色「已完成」寫「等了 2 小時，時間到了就自動繼續」（實際只等 7 分鐘）
  - 資料：停止時 `JourneyStopSweeper` 照契約寫一列軌跡（`decision_reason`＝「旅程已停止：<原因>」、`exited_at` 有值、`out_port` 空），Enrollment 轉 `ABORTED`；前端把這列當成正常等待結束
  - 預期：被停止的步驟只出現一次「已中止」，時間軸、流程圖、進階資訊一致，與 #264「被取消的步驟不標綠色已完成」（trace-cancelled-fix）同一個精神；其他節點類型（訊息、等事件、條件）被停止時一併處理
  - 若判斷軌跡 API 的資料不足以分辨「被停止」與「正常結束」，停下來在回報寫契約不足，不要自己改後端
- **設計依據**：`docs/contracts/journey-engine.md`（EnrollmentStatus、軌跡）；`docs/contracts/journeys.md` §3.5；`docs/ui/` 軌跡頁白話規格（已中止、已取消）
- **相依**：無
- **負責檔案**：
  - `web/src/pages/trace/`
  - `web/src/plain/`
  - `web/src/format.ts`
  - `web/src/graph/model.ts`
  - `web/tests/unit/`
- **禁區**：`api/`；`docs/`；`.github/`；測試逾時設定；不可讀 .env
- **驗收測試**：`web/tests/acceptance/trace-stopped-wait-fix/`
- **驗收條件**：
  - [ ] 等待中被停止的客戶，時間軸只出現一次灰色「已中止」，沒有「時間到了就自動繼續」的綠色已完成
  - [ ] 流程圖節點與進階資訊跟時間軸一致
  - [ ] 正常等待結束、被取消的發送（#264）顯示不受影響
- **驗證指令**：`npm run lint -w web`；`npm test -w web`
- **回報檔**：`.agent/reports/trace-stopped-wait-fix.json`

## 執行資訊（ae task 產生）

- Issue：#352
- 分支：`fix/trace-stopped-wait-fix`（從 develop 開出）
- 工作目錄：`.worktrees/trace-stopped-wait-fix`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝

## 追加 2026-12-18

### .agent/reports/trace-stopped-wait-fix.review.md

REQUEST_CHANGES 286176d

## 檢查了什麼

- `gh pr diff 353`（head 286176d）：`web/src/plain/index.ts`（新增 `isStopRow`、`foldStopped`）、`web/src/pages/trace/model.ts` `buildSteps`、`web/src/graph/model.ts` `deriveOverlay`、單元測試 `web/tests/unit/trace/fold-stopped.test.ts`、qa 驗收 `web/tests/acceptance/trace-stopped-wait-fix/stopped.test.tsx`
- 對照：派工單、`docs/contracts/journey-engine.md` §4.1 `TraceEntry`、§4.3、§4.5；`docs/contracts/journeys.md` §3.5；`docs/ui/backlog-ui.md`（已取消／已中止）；後端 `api/src/main/java/com/cdp/engine/runtime/JourneyStopSweeper.java`（`PREFIX`、`APPEND_TRACE`）
- 改動都在負責檔案內；沒有寫死的設定值；沒有安全問題
- qa 證據：lint、`npm test -w web` 119 檔／1270 筆通過，CI 綠

## 重點判斷

| 問題 | 結論 |
|---|---|
| 「被停止」的依據是否照契約、夠不夠穩定 | `ABORTED`、`exited_at` 有值、`out_port` 空：契約有寫（§4.1：`out_port` 只在「仍在節點或終點」為 `null`；§4.5：終態取最後一筆，用 `status` 表示怎麼結束；journeys.md §3.5：只有停止會讓 Enrollment 轉 `ABORTED`，後端也只有 `JourneyStopSweeper` 寫 `ABORTED`）。**前綴「旅程已停止」不在契約裡**：契約只在 `Review.reason` 寫了「旅程已停止」；軌跡列的 `decision_reason` 依 §4.3 是給人看的自由文字。前綴其實是後端常數 `JourneyStopSweeper.PREFIX`。worker 回報說它是「existing contract text」，這說法不對 |
| 靠前綴會不會太脆弱 | 會。後端只要改一下文案（例：換標點、改成「旅程停止：」、日後多語系），`isStopRow` 就會變成 false，`foldStopped` 什麼都不摺，F-4 會**悄悄**回來；前端測試用的是自己做的 fixture，抓不到。其實不用比對字串，光靠契約欄位就分得出來（見下方第 1 條） |
| 時間軸與流程圖是否一致 | 一致。兩處都先跑 `foldStopped`，`stopAt` 都照「停止列 → 未離開列 → 最後一筆」的順序挑；folding 之後算出的 `visit`／`passes`、走過的連線（上一列 `out_port` → 停止列同節點）都對 |
| 迴圈、多次經過同一節點 | 不會摺錯。`foldStopped` 只拿掉「未離開（`exited_at` null）、而且同節點有停止列」的那一列；早先正常離開的經過全部保留。`ABORTED` 最多只會有一列未離開，qa 的 LOOP／DIFF 案例也確認過 |
| 正常結束、#264 已取消 | 不受影響。非 `ABORTED` 時 `foldStopped` 原樣回傳；trace-cancelled-fix、backlog-ui-fix 的驗收照樣通過 |

## REQUEST_CHANGES

1. `web/src/plain/index.ts:103` — `isStopRow` 靠 `decision_reason.startsWith('旅程已停止')` 判斷，這段文字是後端實作細節，不在契約裡（理由見上表）— 改成只用契約欄位判斷：在 `ABORTED` 下，「已離開、`out_port` 為 `null`」的列就是停止列（§4.1 加上 §4.5；`ABORTED` 時不會出現終點節點或錯誤列）。`foldStopped` 改成：同一個 `node_id` 同時有這種列和未離開的列時，拿掉未離開的那列（不管順序，qa 那個「停止列在前」的案例照樣會過）。`buildSteps`、`deriveOverlay` 的 `stopRow` 也用同一個判斷，例如由 `foldStopped` 一併回傳 `stopAt`，兩處就不必各算一次。`isStopRow` 不要再收 `decision_reason`；單元測試補「原因文字不是『旅程已停止』開頭，仍然會摺」的案例

## 不卡合併的建議

- `web/src/pages/trace/model.ts:168`：在發送節點上未離開時被停止，`Delivery.trace_seq` 對到的是被摺掉的那列（未離開列的 seq），不是停止列；這時 `cancelledHere` 會找不到，說明就從「在這一步被中止：旅程被停止，訊息已取消、沒有送出。」退回成「在這一步被中止。」。實際上發送節點通常同一個交易就離開了，很少遇到；qa 的 fixture `delivery()` 預設 `trace_seq: 3` 剛好對到停止列，所以沒測出來。順手的話，可以讓停止列也去查被摺掉那一列 seq 的發送紀錄
- 給 manager（後端、契約，不屬這張單）：根本原因是 `JourneyStopSweeper` 用 `APPEND_TRACE` 另外接了一列，沒有把原本未離開的那列關掉，於是終態的軌跡裡還留著一列 `exited_at = null`，跟 §4.1「`null` = 目前節點」的語意衝突。之後的 architect 單可以考慮二選一：讓 sweeper 直接關掉那列未離開的；或在契約 §4.5 寫明「`ABORTED` 時會多一列停止列（已離開、無出口）」。不管選哪個都不碰甲方決策
