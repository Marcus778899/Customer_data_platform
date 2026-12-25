APPROVE 2090e79

## 檢查了什麼

- `gh pr diff 353`（head 2090e79）：`web/src/plain/index.ts`（`isStopRow`、`foldStopped`）、`web/src/pages/trace/model.ts` `buildSteps`、`web/src/graph/model.ts` `deriveOverlay`、單元測試 `web/tests/unit/trace/fold-stopped.test.ts`、`web/tests/unit/trace/stopped-send.test.ts`；驗收測試 `web/tests/acceptance/trace-stopped-wait-fix/` 只有 qa 的 50b1eab，worker 沒改過
- 對照：派工單（含上一輪 review 286176d）、`docs/contracts/journey-engine.md` §4.1、§4.5、`docs/contracts/journeys.md` §3.5
- 改動都在負責檔案內；沒有寫死的設定值；沒有安全問題；CI（Changes、Check、Security）全綠；qa PASS 2090e79（lint、120 檔／1272 筆）

## 上一輪項目

| 項目 | 結論 |
|---|---|
| 必改：`isStopRow` 不依 `decision_reason` | 做到了。`isStopRow` 只看 `exited_at !== null && out_port === null`，型別 `StopTraceRow` 根本不含 `decision_reason`；`foldStopped` 只在 `ABORTED` 時才摺，「停止列＋同節點未離開列」不管順序都只留停止列。單元測試裡停止列的原因文字是任意值（`stopped-send.test.ts` 用「停止」），兩種順序都有測 |
| 必改：兩處共用同一個計算 | 做到了。`buildSteps` 跟 `deriveOverlay` 都拿 `foldStopped` 回傳的 `trace` 和 `stopAt`，不再各自算 `open`／`stopAt` |
| 建議 1：發送節點的取消紀錄要對到保留下來的列 | 做到了。`folded` 記下停止列 seq 對到被摺掉的 seq；`buildSteps` 用 `[t.seq, ...folded]` 去找 `CANCELLED` 發送，`stopped-send.test.ts` 測的是發送紀錄掛在被摺掉那列（seq 1）的情況。流程圖這邊停止列直接標 `stopped`，不受影響 |

## 確認沒改壞的地方

| 情境 | 結論 |
|---|---|
| 正常結束（COMPLETED 等非 ABORTED） | `foldStopped` 原樣回傳，`stopAt` 是 undefined，跟原本一樣 |
| FAILED | `stopAt = open ?? 最後一列`，跟原本的算法一樣（`stopRow` 只在 ABORTED 才算） |
| ABORTED 但沒有可以摺的列（例：日後後端直接關掉原列） | `folded` 是空的，`stopAt` 退回 `open ?? 最後一列`，跟原本一樣 |
| #264 已取消的發送 | `buildSteps` 的 `deliveriesOf(d, t.seq)` 分支、`deriveOverlay` 的 `cancelled` 判斷都沒動；trace-cancelled-fix、backlog-ui-fix 的驗收在全套測試裡照樣通過 |
| 迴圈 | 只拿掉「未離開、而且同節點有停止列」的列；早先正常離開的經過全部保留（有單元測試）；`visit`／`passes`、走過的連線都用摺好的軌跡來算 |
| 其他還在讀 `d.trace` 的地方（`currentEntry`、`upcomingSteps`、摘要的 WAITING） | `currentEntry` 在 ABORTED 時找到的是被摺掉的那列，但它跟停止列是同一個 `node_id`，算出來的步驟名稱一樣；另外兩處只在非終態才跑，不會遇到被摺的情況 |

## 不卡合併的建議

- `web/src/pages/trace/Advanced.tsx:75`：進階資訊的「每一步的技術細節」照原始資料列出每一列，所以等待中被停止的客戶會看到兩列（一列「尚未離開」、一列停止列）。這是原始技術資料，而且這個檔不在這張單的負責範圍內，我不當成問題。根本原因是後端另外接了一列，沒把原本那列關掉（上一輪建議 2），等後端或契約那張 architect 單處理，這裡自然就消失

## 問題數量：0
