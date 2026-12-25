PASS 49987e1

# backlog-ui-fix 第 2 輪驗證（PR #340）

## 實際執行
- `npm run lint -w web`（eslint . && tsc --noEmit）：無輸出、通過
- `npm test -w web`：`Test Files 116 passed (116)`、`Tests 1253 passed (1253)`
- 沒有 `.skip`／`.only`／xfail 出現在測試（grep 只命中 CSS 的 `.skip` 跳到主內容連結，非測試跳過）
- `git diff e561c4e..HEAD` 只動 web/src 與 web/tests/unit，未碰驗收測試

## 審查必改 4 項
1. 送審被擋橫幅：`edit` 在 `d !== prevDef` 時清 `submitBlocked`（其他橫幅不動）；`validate-stale.test.tsx` 有「改內容→橫幅與結果消失」「只移動位置→保留」，通過。
2. 驗證途中改內容：`validate` 記 `checked=defRef.current`，回應後不同就不 setReport／不開面板；有單元測試，通過。
3. 未知舊欄位：`FieldOptions` 的 `extra` 改為 FieldChoice 走 `choiceText`；EventFilterEditor 去前綴、NodePanel 用 `unknownChoice`；`overlay-ends.test.ts` 斷言「會員等級（tier）」「購物車金額（cart_total）」「cart_id」，通過。
4. `.cancel-row`：`Row` 加 `className`，CANCELLED 的「發送結果」「取消原因」帶上，取消時間不帶，符合設計稿。

## 自補 F-34 情境（讀程式）
- 刪節點、改連線、改名、改設定：全部經 `edit`，產生新的 def 物件，`d !== prevDef` 成立，結果／面板／submitBlocked 橫幅一起清。
- 只移動位置：def 不變，保留（驗收測試檔頭允許）。
- 載入最新草稿：`apply` 本來就 `setBanner(null)`，`loadLatest` 現補清 report／面板，無殘留；`withdraw` 走 `apply`，橫幅清除。
- 目前沒有復原功能（grep 無 undo）。
- 驗證在途中改內容：已擋（第 2 項）。
- 殘留風險（不列 FAIL）：`submit` 的 400 回應在 await 後也直接 setReport，未做 defRef 比對；但送審在對話框內進行、途中不能編輯，實務上不會發生。

## 截圖
`.agent/reports/backlog-ui-fix-shots/trace-aborted-1440.png` 已看：時間軸第三步「發送訊息…」帶「已中止」徽章與「在這一步被中止」說明，發送紀錄顯示「已取消／旅程被停止」。1440/1024/768/375 的 list、trace-aborted 截圖皆在。

## 未確認
- PR CI（含覆蓋率）：本機 gh 在 sandbox 內無法連 GitHub（"none of the git remotes ... known GitHub host"），未能確認，合併前以 PR CI 為準。
- `make coverage` 依指示未跑。

## 建議
- 下一張 designer 單在 docs/ui/backlog-ui.md 補「發生問題 N 個」統計（審查已列）。
- worker 留下的 vite（18932）、mock server（18931）需人工停止。
