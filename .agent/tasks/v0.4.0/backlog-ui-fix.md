# 派工單 backlog-ui-fix

- **類型**：fix
- **負責**：frontend
- **目標**：照已核可的設計修 v0.4.0 範圍內的 UI 小問題（#263、#312、#264 的 F-36／F-58），並修兩個行為問題（F-34、F-35）
- **背景**：
  - 設計已由甲方核可並合併（PR #329）；新樣式照抄 `docs/ui/backlog-ui/delta.css` 到 `app.css`，不新增 token；沒改到的文字與行為維持原樣，時間軸「已完成」不改字
  - F-34：驗證出「群組至少要有一個條件」，補好後面板與狀態列仍寫「有 1 個錯誤」，直到再按驗證。期望：修好後不再顯示已過時的錯誤數
  - F-35：旅程頁 1440 寬開 9 節點分支旅程，圖右側被切、看不出後面還有節點。期望：所有節點都看得到或捲動得到，並看得出可以捲動；頁面本身不可水平捲動
  - F-34、F-35 是 v0.3.0 第五輪記錄的，之後畫布改過：先重現；已經不會發生就補測試固定住，並在回報寫明
  - 前端測試用 `npm test -w web`（不要用根目錄 `npx vitest run`）；回報檔照 `.claude/skills/agent-engineering/contracts/report.schema.json` 逐欄核對
- **設計依據**：`docs/ui/backlog-ui.md`；設計稿 `docs/ui/backlog-ui/index.html`、`docs/ui/backlog-ui/delta.css`；`docs/ui/design-system/customer-journey-platform/MASTER.md`「backlog-ui-spec 增補」；`docs/contracts/journeys.md` §1、§4；`docs/contracts/journey-engine.md` §4 `Delivery`；D-079、D-080、D-090
- **相依**：backlog-ui-spec
- **負責檔案**：
  - `web/src/`
  - `web/tests/unit/`
- **禁區**：`web/src/styles/tokens.css`；`api/`；`docs/`；`.github/`；相依套件；不可讀 .env
- **驗收測試**：`web/tests/acceptance/backlog-ui-fix/`、`web/tests/acceptance/journey-review-ui/dialogs.test.tsx`、`web/tests/acceptance/journey-review-ui/queue-history.test.tsx`、`web/tests/acceptance/journey-customer-ui/journeys.test.tsx`、`web/tests/acceptance/journey-customer-ui/trace-graph.test.tsx`、`web/tests/acceptance/trace-cancelled-fix/cancelled.test.tsx`、`web/tests/acceptance/trace-plain-rewrite/advanced-states.test.tsx`、`web/tests/acceptance/trace-plain-rewrite/timeline.test.tsx`、`web/tests/acceptance/trace-branch-ui/trace-branch.test.tsx`、`web/tests/acceptance/trace-page/trace-page.test.tsx`
- **驗收條件**（對應布告欄「列入範圍的 backlog 全部修好」）：
  - [ ] 旅程列表每個檢視都有「審核」欄，審核中／已退回／未送審／沒有草稿各照規格；表頭不斷字
  - [ ] 送審對話框三點文案照規格，有上線版本與沒有上線版本各一種
  - [ ] 條件節點與事件篩選的欄位下拉分組、顯示「白話名（代碼）」，兩處比較用語一致
  - [ ] 被取消的發送步驟在時間軸、流程圖、發送紀錄、進階資訊都顯示「已取消」與原因；「已中止」步驟在畫面上看得到
  - [ ] 流程圖六種節點狀態與圖例照規格；沒有軌跡的旅程頁圖例不變
  - [ ] F-34、F-35 照背景的期望
  - [ ] 1440／1024／768／375 沒有頁面水平捲動，附截圖
- **驗證指令**：`npm run lint -w web`；`npm test -w web`；`make coverage`
- **回報檔**：`.agent/reports/backlog-ui-fix.json`

## 執行資訊（ae task 產生）

- Issue：#336
- 分支：`fix/backlog-ui-fix`（從 develop 開出）
- 工作目錄：`.worktrees/backlog-ui-fix`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝

## 追加 2026-12-17

### .agent/reports/drafts/backlog-ui-fix-note.md

### manager：追加驗收測試範圍與實作備註

- **驗收測試**：`web/tests/acceptance/journey-canvas-ui/condition-loops.test.tsx`
- 上面這個檔由 qa 改寫：欄位下拉的斷言改成「白話名（代碼）」（第 28～32、41、64 行與檔頭註解），其他斷言不動
- 給 frontend，驗收測試用到的 class（規格沒寫死、qa 定的）：
  - 旅程列表表格 `jlist`，審核格 `td.rv-td`（有草稿）／`td.rv-none`（沒草稿）
  - 流程圖節點 `visited`、`current`、`cancelled`、`stopped`、`failed`，狀態字 `.n-state`；圖例 `ul.legend`
  - 時間軸 `li` 的 `cancel`／`stopped`，狀態字 `.slab`，時間 `.stime`；標頭徽章 `.head-act .badge`
  - 發送紀錄 `td .res-cell`、`.res-why`；進階資訊每步 `.tech-step`
- `web/src/graph/FlowGraph.test.tsx` 斷言節點卡的子元素數與 `.n-head` 結構，改節點卡時留意
- F-34 qa 實測仍會重現，要修；F-35 已由 node-card-unify 修好，不用改，回報寫明即可

## 追加 2026-12-17

### .agent/reports/drafts/backlog-ui-fix-note.md

### manager：依仲裁追加驗收測試範圍

- **驗收測試**：`web/tests/acceptance/canvas-zoom-filter-fix/number-compare.test.tsx`
- 仲裁（`.agent/reports/backlog-ui-fix.ruling.md`）：3 項爭議都是測試要改，實作不用改；qa 照仲裁改第 75、80 行（trace-cancelled）與第 74、248 行（number-compare），其他斷言不動

## 追加 2026-12-17

### .agent/reports/backlog-ui-fix.review.md

REQUEST_CHANGES e561c4e

## 必改

1. `web/src/canvas/useDraftEditor.ts:187` — **F-34 在「送審被擋」這條路徑沒修好，還多一顆沒反應的按鈕。** 送審回 400 `VALIDATION_FAILED` 時同時設 `report` 與橫幅 `submitBlocked`（含 `count`）。之後一改內容，`edit` 清掉 `report`，橫幅沒清：仍寫「有 N 個錯誤，已列在右側『驗證結果』」（`Banners.tsx:192`），但右側已空；按「看驗證結果」只設 `reportOpen=true`，`JourneyEditorPage.tsx:533` 要 `report` 有值才畫面板，所以沒反應（改之前會開）。要等下次儲存成功才消失。
   - 怎麼改：`d !== prevDef` 時一併清 `submitBlocked` 橫幅（`setBanner((b) => (b?.kind === 'submitBlocked' ? null : b))`，其他橫幅不動）；補單元測試「送審被擋 → 改內容 → 橫幅消失」與「只移動位置 → 橫幅與結果保留」。
2. `web/src/canvas/useDraftEditor.ts:225`（`validate`）— **驗證請求在途中改了內容，回來的舊結果仍會顯示**，同樣是過時的錯誤數。
   - 怎麼改：`flush` 後記下 `defRef.current`，回應到時參照已不同就不 `setReport`／不開面板；補單元測試。
3. `web/src/canvas/EventFilterEditor.tsx:179`、`web/src/canvas/NodePanel.tsx:231` — **不在建議清單的既有欄位沒照「白話名（代碼）」顯示。** 事件篩選存了 `properties.coupon_code`、建議清單沒有它時只顯示「優惠碼」；條件節點在欄位建議載入中或載入失敗時，`tier` 只顯示「會員等級」，`trigger.properties.cart_id` 顯示整段路徑。規格「欄位下拉」：有白話名的顯示「會員等級（tier）」，沒有的只顯示代碼，兩處相同。
   - 怎麼改：`extra` 的文字也走 `choiceText({ code, label })`，`code` 去掉前綴；補單元測試。放在分組外的位置可以維持。
4. `web/src/pages/trace/Advanced.tsx:94-98` — **`.cancel-row` 樣式抄了但沒有元素使用。** 設計稿 `docs/ui/backlog-ui/index.html:447-448` 在 CANCELLED 的「發送結果」「取消原因」的 `dd` 掛 `cancel-row`（深灰粗體），截圖上是一般字重。
   - 怎麼改：`Row` 加選填 `className` 傳給 `dd`，這兩列在 CANCELLED 時帶上（取消時間不用）。

## open_questions 的判斷

| 項目 | 判斷 |
|---|---|
| F-34 改內容就清掉全部結果、只移動位置不清 | 接受；驗收測試檔頭也允許這個做法。要補齊上面第 1、2 項 |
| F-35 不改程式 | 接受；`graph-scroll.test.tsx` 與 `css-rules.test.ts` 已固定住 |
| 文字版統計多「發生問題 N 個」 | 接受；規格已定義這個節點狀態，不加的話 FAILED 停下的節點不在任何計數裡。下一張 designer 單在 `docs/ui/backlog-ui.md` 補一句 |
| 未知舊欄位放在分組之前 | 位置接受，文字要改（第 3 項） |
| `make coverage` 本機沒跑成 | 接受，以 PR CI 為準；review 當下 Check 仍在跑，合併前要通過 |
| 截圖缺對話框、欄位下拉 | 不擋；uat 目視。`trace-aborted-*` 被展開的選單遮住，沒拍到「已中止」那一步，修正輪請重拍一張 |

## 檢查了什麼

- 對照派工單（含兩次追加）、`docs/ui/backlog-ui.md`、`delta.css`、設計稿、仲裁結果，讀完 `web/src` 全部變更
- 第 1、2 項實測：在暫存副本（e561c4e）補兩條單元測試，兩條都失敗：改內容後 `report` 為 null 而 `banner` 仍是 `{ kind: 'submitBlocked', count: 1 }`；驗證途中改內容後 `report` 仍是舊的 1 個錯誤。第 3、4 項是讀程式與截圖判定
- 符合規格：審核欄四種狀態、送審三點文案、欄位分組與排序、時間軸已取消／已中止（停下的那一步優先，圖與時間軸判斷一致）、六種節點狀態與圖例、發送紀錄原因、標頭徽章圖示
- 範圍：只動 `web/src/`、`web/tests/`；worker 的 commit 沒碰驗收測試，9428442 只改仲裁指定的 4 行；沒有寫死的設定值，沒有新增安全問題
- 沒有重跑完整 lint 與測試（採 qa 在 e561c4e 的結果：1249 passed）；PR CI：Changes、Security 通過，Check 進行中

## 不擋

- `loadLatest`（`useDraftEditor.ts`）載入別人的最新草稿後也沒清 `report`，是原本就有的行為；改第 1 項時可順手清
- worker 留下的 vite（18932）、mock server（18931）要人工停止
