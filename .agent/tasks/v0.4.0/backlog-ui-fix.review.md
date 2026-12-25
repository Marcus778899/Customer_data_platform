APPROVE 49987e1

第 2 輪。必改：無。

## 上一輪 4 項

| # | 結果 | 依據 |
|---|---|---|
| 1 送審被擋的橫幅 | 已修 | `web/src/canvas/useDraftEditor.ts` 的 `edit` 在 `d !== prevDef` 時只清 `submitBlocked`；`validate-stale.test.tsx` 有「改內容消失」「只移動位置保留」兩條 |
| 2 驗證途中改內容 | 已修 | `validate` 在 `flush` 後記下 `defRef.current`，回應到時不同就不顯示；有單元測試 |
| 3 未知舊欄位的文字 | 已修 | `FieldOptions` 的 `extra` 改收 `FieldChoice`、統一走 `choiceText`，兩處都去前綴；`overlay-ends.test.ts` 測了條件節點的 `unknownChoice` |
| 4 `.cancel-row` | 已修 | `web/src/pages/trace/Advanced.tsx` 的「發送結果」「取消原因」在 CANCELLED 時帶上，取消時間不帶，與設計稿 447-448 行一致 |

順手修的 `loadLatest` 清舊結果也正確。

## 檢查了什麼

- 讀完 `e561c4e..49987e1` 全部差異（7 檔），以及改動處的前後程式；其餘變更上一輪已審
- 在工作目錄 49987e1 自己跑：`npm run lint -w web` 無錯誤；`npm test -w web` 為 116 檔、1253 項全過
- 範圍：只動 `web/src/`、`web/tests/unit/`，沒碰驗收測試；沒有寫死的設定值，沒有新增安全問題
- 重拍的 `trace-aborted-1440.png` 看得到「已中止」步驟與原因
- PR CI（head 49987e1）：Changes、Security 通過，**Check 寫這份時仍在跑**；覆蓋率門檻由它把關，合併前要通過

## 不擋

- 事件篩選（`EventFilterEditor.tsx`）未知欄位的文字與 `cancel-row` 的 class 沒有專屬單元測試，這次是讀程式確認；上一輪第 3 項要求的測試只補在條件節點那一側
- 下一張 designer 單：在 `docs/ui/backlog-ui.md` 補流程圖文字版統計的「發生問題 N 個」
- uat 目視：送審對話框、欄位下拉（沒有截圖）
- worker 回報留下的 vite（18932）、mock server（18931）要人工停止
