# UI：v0.4.0 UI 小問題（backlog-ui-spec；#263 F-22、F-32，#312 F-62，#264 F-36／F-58）

- 設計稿：`docs/ui/backlog-ui/index.html`（瀏覽器直接打開；樣式＝上線中的 `web/src/styles/app.css`＋本單 `docs/ui/backlog-ui/delta.css`，與現況不同處即要改處）
- 設計系統：`docs/ui/design-system/customer-journey-platform/MASTER.md`（本單只新增「backlog-ui-spec 增補」）；配色語氣 D-017、旅程進度用語 D-079、ID 收進階 D-080、取消紀錄 D-090
- 設計 token：`web/src/styles/tokens.css`（不新增；只用既有 neutral／danger／trace token）；新樣式照抄 `delta.css` 到 `app.css`
- 契約：`journeys.md` §1 `JourneySummary`（`has_draft`、`review_status`、`latest_version`）、§4 `field-keys`；`journey-engine.md` §4 `Delivery`（`status`、`cancel_reason`、`attempted_at`）。不需新欄位
- 參考來源：無；圖示沿用 Lucide 線條路徑（新增 mail-x、ban、circle-stop、circle-alert、check、circle-dot，Lucide 0.460，ISC）
## 畫面（改到的既有規格段落已在原文件標「backlog-ui-spec」）
| 畫面 | 改什麼 | 設計稿 id | 改到的既有規格 |
|---|---|---|---|
| 旅程列表（所有檢視） | 「審核」欄每個檢視都顯示（原本只在待審核／已退回）；表頭不斷字（F-63） | `list-all`、`list-draft` | `journey-platform.md`「畫面與版本」旅程列表審核欄列 |
| 送審對話框 | 第二點拆成兩句完整的話 | `submit-published`、`submit-first`、`submit-busy` | `journey-platform.md`「互動」送審列 |
| 條件節點／事件篩選欄位下拉 | 分組＋「白話名（代碼）」；手動輸入統一字；比較用語定稿 | `terms-field`、`terms-vocab` | `canvas-interaction.md` §4 比較欄、`journey-builder.md` 事件篩選欄位 |
| 軌跡頁時間軸、流程圖、發送紀錄、進階資訊 | 被取消的發送步驟改「已取消」；圖節點狀態與時間軸同一套字；進階資訊補取消原因 | `trace-stopped`、`trace-variants`、`trace-states` | `enrollment-trace.md`「畫面」3、5；`journey-platform.md`「圖形、迴圈與遮罩」節點三態 |
## 元件與文案（frontend 照做；元件都是現有的 Badge、Dialog、select、Timeline、FlowGraph）
- **審核欄**（欄位順序：名稱、狀態、版本、審核、最後更新、最近發佈；待審核／已退回檢視另保留原本的送審者／退回者欄）：`review_status=PENDING` → info 徽章「審核中」＋灰字「草稿 vN」；`REJECTED` → warning 徽章「已退回」＋「草稿 vN」；`review_status=null` 且 `has_draft` → 灰字「未送審」＋「草稿 vN」；沒有草稿 → 「—」（讀屏「沒有草稿」）。N＝`latest_version`＋1（null 視為 0）。`.rv-cell` 固定兩行（狀態在上、草稿 vN 在下，各寬度列高一致）；< 640px 卡片模式同一排
- **送審對話框** `dlg-list` 三點：「會以草稿 vN 的目前內容送審。」「送審後草稿會鎖定；要再修改，請先撤回送審。」第三點：有上線版本「管理員核准前，線上仍是 vM，新客戶照 vM 走。」／沒有「這個旅程還沒上線過，管理員核准後才會開始讓客戶進入。」
- **欄位下拉**（條件節點、事件篩選兩處相同）：原生 `select`＋`optgroup`：「客戶資料」（`profile_attributes`，事件篩選沒有這組）、「這個事件的屬性」（`event_properties`）；有白話名的顯示「會員等級（tier）」，沒有的只顯示代碼，組內白話名在前、其餘照字母序；最後一項「手動輸入欄位代碼…」（audience-ui 修改，v0.5.0：只寫顯示名稱、不附代碼，沒有手動輸入，見 `audience.md`）。不再用「事件屬性 cart_id」前綴；句子預覽仍只寫白話名或代碼
- **比較用語定稿**：大於、至少、小於、至多、等於、不等於、包含、是其中之一、不是其中任何一個、有填、沒填（選單帶符號，見 `terms-vocab`）；不可出現「屬於其中之一」「有值」「沒有值」「手動輸入…」
- **時間軸「已取消」**：發送步驟（非停下的那一步）的 `trace_seq` 對應 `Delivery.status=CANCELLED` → kind `cancel`：圖示 mail-x、灰色圓點、狀態字「已取消」（前置 ban 圖示）、說明沿用現行（「旅程被停止，訊息已取消、沒有送出。」／「客戶中途結束，…」／原因 null「訊息已取消，沒有送出。」），時間「進入時間 → 取消時間 取消」（取消時間＝`attempted_at`；分隔符跟「已中止」同用「→」）。停下的那一步仍是「已中止」（優先）
- **時間軸 class 修正（本單發現的現有 bug）**：「已中止」步驟目前 class 是 `skip`，撞到全站跳過連結 `.skip { left:-9999px }`，整步被移出畫面；改成 `stopped`（`delta.css` 末段），圓點 3px `--color-neutral-fg` 實線、狀態字前置 circle-stop 圖示
- **流程圖節點狀態**（看該節點最後一次經過；與時間軸對照：已完成→已經過、目前在這裡→目前位置、已取消→已取消、已中止→已中止、發生問題→發生問題、接下來／沒走到→未經過）：已經過（check 圖示）／目前位置（circle-dot）／已取消（ban，灰 2px 框，副行寫取消原因白話）／已中止（circle-stop，灰底 3px 框）／發生問題（circle-alert，紅底 3px 框，`FAILED` 停下的節點）／未經過（虛線）；軌跡圖圖例只列出現的狀態，**不列類別色塊**（狀態框會蓋掉左側類別色條，琥珀也會跟「目前位置」撞色；沒有軌跡的旅程頁圖例不變）；節點名 `text-wrap: balance`；文字版統計加「已取消 N 個」「已中止 N 個」。✓、● 文字符號改圖示，狀態字不變；`aria-label` 帶狀態與取消原因
- **發送紀錄表**：結果欄 `已取消` 徽章後加灰字原因（旅程被停止／客戶中途結束；null 不加），徽章＋原因放 `.res-cell` flex 同排、原因不斷字（放不下整段換到徽章下一行）；時間欄不斷行
- **標頭狀態徽章**：已中止／已取消／發生問題前置同一個圖示（1em、`aria-hidden`），同一頁同一個字只有一種畫法
- **進階資訊** 每步技術細節：發送步驟在「系統原因文字」下加「發送結果」（白話＋代碼，例「已取消（CANCELLED）」），`CANCELLED` 再加「取消原因」（「旅程被停止（JOURNEY_STOPPED）」「客戶中途結束（ENROLLMENT_ENDED）」、null「未記錄（v0.3.0 前的紀錄）」）與「取消時間」（本地＋UTC）
## 狀態
| 畫面 | 空 | 載入中 | 錯誤 | 成功 |
|---|---|---|---|---|
| 旅程列表 | 不變 | 骨架列不變 | 不變 | 多一欄審核（`list-all`） |
| 送審對話框 | 說明空白可送 | 「處理中…」`aria-disabled`（`submit-busy`） | 不變 | 不變 |
| 軌跡頁 | 不變 | 不變 | 定義取不到：圖不顯示，時間軸仍標「已取消」（只靠 `delivery_history`） | `trace-stopped` |
## 窄螢幕（< 640px）與各斷點
- 1440／1024：列表 6 欄單行表頭；768：名稱欄換行、日期不換行；375：表格轉卡片，沒有草稿的卡省略「審核」行（`td.rv-none`），審核行欄名與徽章同排
- 對話框 375 滿版寬、長名稱標題 `text-wrap: balance`；說明欄 `.dlg-field { flex: 0 0 auto }`，按鈕緊接欄位（所有審核對話框受益）；768 發送紀錄時間不斷行、結果格徽章與原因同排；軌跡時間軸狀態字放不下時換到標題下一行；流程圖在框內左右捲動（不出頁面捲動）
## 無障礙
- 對比：neutral-fg #424a53 對 neutral-bg 8:1、對白 9:1；灰框 #6e7781 對圖底 >= 3:1；狀態一律文字＋圖示，不只靠顏色
- 鍵盤與讀屏：不新增互動；optgroup 標籤讀屏會唸；「—」`aria-hidden`＋`.sr`「沒有草稿」；圖示 `aria-hidden`
## 給 frontend：要 grep 的字（找受影響的既有驗收測試，`web/tests/acceptance/`、`web/src/**/*.test.*`）
- `還沒有上線的版本`、`上線的仍是`、`送審後草稿鎖定`（journey-review-ui/dialogs、queue-history）
- `'審核'`、`columnheader`、`審核中`、`已退回`、`草稿 v`（journey-review-ui/queue-history、journey-customer-ui/journeys）
- `手動輸入…`、`事件屬性 `、`會員等級`、`member_tier`（condition-compare-ux、event-filter-canvas-ui、journey-canvas-ui/condition-loops、canvas-zoom-filter-fix、unit/canvas/tryEval）
- `已完成`、`已經過`、`✓ 已經過`、`● 目前位置`、`step skip`／`'skip'`、`已中止`、`已取消`、`系統原因文字`、`CANCELLED`（trace-plain-rewrite/timeline、advanced-states、trace-page、trace-branch-ui、journey-customer-ui/trace-graph、graph/FlowGraph.test、trace-cancelled-fix）
## 自行決定
| 項目 | 決定 |
|---|---|
| 審核欄位置 | 每個檢視同一欄、放版本後（與待審核檢視同位置）；不併進狀態欄，避免「草稿 審核中」兩個徽章疊在一格 |
| 未送審草稿 | 顯示灰字「未送審」而非徽章：不是待處理事項，不搶眼 |
| 卡片模式省略空審核行 | 375 少一行雜訊；表格模式保留「—」維持欄位對齊 |
| 送審文案 | 拆三點、每點完整句；「新客戶照 vM 走」與核准對話框用語一致 |
| 欄位下拉 | 分組＋「白話名（代碼）」；不做欄位去重或合併（v0.5.0 起由欄位管理提供名稱，見 `audience.md`） |
| 已取消配色 | 灰（neutral＝中止／未走到，MASTER）；不用琥珀，琥珀已是「目前位置」 |
| 圖節點狀態 | 跟時間軸同一套字，一併補「已中止」「發生問題」，否則停止後圖上仍是「已經過」 |
| 迴圈 | 圖節點以最後一次經過為準，時間軸每次經過各自標示 |
| 符號改圖示 | ✓ ● 改 Lucide 圖示，新舊狀態同一種畫法 |
| 時間軸「已完成」不改字 | 圖用「已經過」、時間軸用「已完成」，以對照表連起來；不改時間軸字，避免動到大量既有驗收測試與已驗收文案 |
## 自我檢查
- Playwright 375／768／1024／1440 跑過版面腳本並看過截圖：是；視覺評審第 1 輪 10 項全改（`.sr` 隱藏文字、流程圖框內捲動為誤判；摘要卡 `srow` 圖示靠上為既有設計）；頁面無水平捲動
- 圖示全來自 Lucide 路徑、無 emoji、無自刻元件：是
## 待甲方決定／需要調查
- 待決定：無。需調查：無
