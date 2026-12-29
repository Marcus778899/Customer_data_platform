# v0.5.0 使用者測試後的修正（uat-fix-ui；Issue #504）

- 前端照第 2 節改，分兩張單：2.1 旅程類（含全部的 `app.css`）、2.2 表單類。兩張的程式檔與測試檔不重疊，先合哪一張都不會壞；2.2 的 F-4、F-21 要等 2.1 合併後才看得到完整效果
- 第 1 節是五條共同做法，之後的新畫面也照這個做；第 2 節的表只寫要改哪裡。每一項的結論在第 3 節
- 縮寫：`S/`＝`web/src/`、`WA/`＝`web/tests/acceptance/`、`WU/`＝`web/tests/unit/`。X、Y 是名稱，N 是數字。行號找不到時，找引號裡的原文
- 測試欄：這裡的改法已經在副本試做、跑過前端整套（7,307 條），**變紅的只有表上寫的 12 個檔**，其他照過。沒寫到的就是沒有測試斷言新樣子，要補一條
- 設計稿：`uat-fix/index.html`（畫面代碼寫在每格左上角）。它的樣式 `uat-fix/uat-fix.css` 是蓋在現在的 `app.css` 上，不要整份貼

## 1. 共同做法

### 1.1 清單：同一列的第一行落在同一條線上（F-3、F-18）

- 每一格的第一行對齊基線：大字人數、徽章、連結、一般字都一樣；第二行以後（小字說明）各自往下
- 做法：`table.stack td` 一律 `vertical-align: baseline`。人數那一格先載入後填字，外層要是 `display: block`，不可以是 `inline-block`（會用自己的底線當基線，差 21.6px）
- 套用：受眾列表、旅程列表、客戶頁的旅程清單、匯出紀錄、旅程進度清單（測試沒有列到，量到一樣差 3.2px）、樣本對話框、發送紀錄。改後在 768、1440 量過都是 0
- 照舊不動：欄位、事件（本來就對齊）；封鎖名單、上傳紀錄、出件區帳號（刻意靠上，量過差 0）；對話框裡的表格（垂直置中）；640px 以下的卡片式排法

### 1.2 按不了的按鈕只有一種樣子（F-10）

| | 樣子 | 什麼時候用 |
|---|---|---|
| 不能按 | 灰底、灰字、灰框、`not-allowed`，不變淡（字的對比 7:1）；不管原本是主要、次要還是危險按鈕 | 角色不能、狀態不適合、還沒填完 |
| 不能按的文字連結（`.btn.link`） | 沒有底、沒有框，灰字 | 同上 |
| 正在送出（`.btn-busy`） | 維持原本的顏色、變淡、`progress`，字換成「…中」 | 按下去、還沒回來 |

- 原因寫在旁邊或下面一行（既有做法，不變）
- 原生 `disabled` 的 `.btn`（畫布唯讀時的面板）一起套用；已選中的分段按鈕（`.seg .btn[aria-pressed="true"]`）停用時仍是藍色，看得出選了哪個
- 字已經換成「…中」、但沒有加 `btn-busy` 的按鈕（登入、修改密碼、查詢、載入更多、審核與刪除的確認鈕）會變成「不能按」的灰色，可以接受，不用逐一加
- 不在這條裡：節點庫的項目、「⋯」選單的項目、篩選鈕 `.chip`、下拉

### 1.3 誰、什麼時候（F-13）

| 放在哪 | 寫法 | 例 |
|---|---|---|
| 句子裡 | 名字、時間、動作，中間各一個半形空格；不寫「在」、不用逗號 | 陳柏翰 12-29 10:20 解除，原因「客戶來電要求恢復」。 |
| 標題下的一行（`.meta2`） | 「時間 動作」一項、「名字」一項，用「・」隔開 | 第 1 版・12-20 10:00 修改・陳柏翰 |
| 表格的一格 | 第一行時間、第二行名字（`small`），還有原因就第三行 | 12-29 10:20／陳柏翰／「客戶來電要求恢復」 |

- 沒有名字寫「管理金鑰」（既有）；沒有時間就只寫名字
- 本來就對、不用改：`JourneyPage.tsx`、`ReviewPage.tsx`、`AudienceViewPage.tsx`、`AudienceVersionPage.tsx`、`AudienceListPage.tsx`、`ExportPage.tsx`、`ExportTable.tsx`、`Outbound.tsx`；`Banners.tsx`「草稿已被 X 在 … 修改」是被動句，照舊；時間軸（審核紀錄、匯出的紀錄、客戶頁的封鎖）照各自的排法

### 1.4 最後一行不留一、兩個字（F-19）

- 整站的字：`text-wrap: pretty`。標題（`h1`～`h4`）、表格的格子、右欄的大字提示：`text-wrap: balance`
- 旅程名稱後面跟著徽章的標題，名稱自己包 `<span className="h1-nm">`，名稱在裡面平均分行；不包的話，徽章會讓最後一個字單獨掉下去
- 做不到、可以接受：最後一行剩一個完整的詞（「刪除」「節點」），或文字太長、瀏覽器不平均分行（balance 在 Chrome 只管 6 行以內）。不支援的瀏覽器照舊折行，不影響閱讀
- 不用另外插入 `<br>` 或不斷行空白

### 1.5 對話框按 Enter（F-2）

| 對話框 | 在輸入格按 Enter |
|---|---|
| 欄位、事件、確認並啟用事件、啟用時取名 | 等於按主要按鈕；正在送出時不重複送 |
| 要重打人數或名稱的：放行、整批解除、停止旅程 | 什麼都不做。這一格就是要人停下來想，只能按按鈕 |
| 要填原因或說明的：標記、解除、送審、核准、退回、撤回 | 換行（多行輸入格） |
| 指定退訂欄位 | 加入一個值（既有） |
| 登入、修改密碼、搜尋 | 送出（本來就是，不用改） |

- 用中文輸入法選字時按的 Enter 不算；焦點在按鈕、下拉、勾選框上照瀏覽器原本的
- 舊錯誤：改了哪一格，哪一格的紅字就消失；其他格的留著。「沒有儲存成功…」這種整張表單的錯誤，留到下一次送出

## 2. 要改（前端）

### 2.1 旅程類 `uat-fix-journey-ui`（含全部 `app.css`）

| | |
|---|---|
| `S/` 負責檔案 | `canvas/Canvas.tsx`、`canvas/NodePanel.tsx`、`canvas/Banners.tsx`、`graph/model.ts`、`graph/FlowGraph.tsx`、`pages/JourneyPage.tsx`、`pages/JourneyEditorPage.tsx`、`pages/review/ReviewPage.tsx`、`pages/trace/model.ts`、`styles/app.css` |
| 要改的既有測試（11 檔） | `S/canvas/Canvas.connect.test.tsx`（50，F-20）；`S/styles/app.css.test.ts`（11，B-12）；`WU/graph/tall-card.test.ts`（6、46～51，F-17）；`WU/trace/blocked-summary.test.ts`（85，B-7）；`WA/app-shell-fill/app-shell-fill.test.tsx`（136，B-12）；`WA/canvas-card-ui/editor-card.test.tsx`（116，B-9）；`WA/ratify-journey-ui/canvas-messages.test.tsx`（137，B-9）；`WA/ratify-trace-ui/load-earlier.test.tsx`（43，B-7）；`WA/node-card-unify/readonly-zoom.test.tsx`（124，F-17）；快照 `WA/export-records-ui/design.css`（129，F-18）；快照 `WA/suppression-list-ui/design.css`（58，F-21） |
| 要核對、多半不變 | `WU/` 的 `canvas/`、`graph/`、`review/`、`trace/`；`S/canvas/`、`S/graph/` 裡的測試；`WA/` 的 `journey-canvas-ui/`（`editor.test.tsx` 239「草稿基於 v3」）、`journey-review-ui/`、`trace-*`、`ui-polish-fix/`、`narrow-layout/`（160，`form.search` 平常仍是 `wrap`）；所有讀 `app.css` 的 `css-rules`、`layout`、`style` |

| 編號 | 畫面 | 情況 | 現在 | 改成 | 影響的檔案；既有測試 |
|---|---|---|---|---|---|
| **F-3**、**F-18** | 1.1 列的清單 | 641px 以上 | 同一列的名稱、人數、徽章高低差 2～21.6px | 照 1.1 | `app.css`（A-2、A-9、A-13）。變紅：`export-records-ui/design.css`（129，`top` 改 `baseline`） |
| F-9 | 審核頁：送審說明 | 說明後面有「核准前上線的仍是 vN。」 | 兩句接在一起，看起來像送審的人寫的 | 說明自己一段；下面另一段灰字「核准前上線的仍是 vN。」，段距 4px。沒有上線的版本就只有第一段 | `ReviewPage.tsx` `noteCard`：第二段 `<p className="muted" style={{ margin: 'var(--space-1) 0 0' }}>` |
| F-10 | 全站 | 按鈕不能按 | 五種樣子：變淡 0.6、變淡 0.7、灰底 | 照 1.2 | `app.css`（A-1、A-4～A-8）。`.btn.off` 留著（快照有） |
| F-11 | 編輯草稿的標頭 | 換行時 | 「・」跑到行首；「從未發佈・剛建立」改過之後仍寫「剛建立」 | 清單 `<ul className="meta2">`，依序：①「草稿基於 vN」，沒發佈過寫「還沒發佈過」②「最後儲存 今天 14:20」③ 名字 ④ 黃底「還有 N 個出口沒接下一步」。②③在有儲存紀錄、而且不是只有「開始」時才寫（同現在的條件） | `JourneyEditorPage.tsx`（469～478）：④ 用 `<li className="status-warn">`，拿掉前面的「・」。被退回、審核中照既有的提示條，不寫在這裡。樣式見表後 |
| F-13 | 畫布：旅程已停止的提示條 | 有停止時間 | 停止者：X，12-29 10:20。 | X 12-29 10:20 停止。 | `Banners.tsx`（105）。後面「你的未儲存修改無法送出。」不變 |
| **F-16** | 旅程進度清單 | 640px 以下 | 欄寬跟著最長的旅程名稱走，下拉與「查詢」超出畫面、整頁可以左右捲 | 兩個下拉與「查詢」都跟卡片一樣寬、直排。選到的名稱放不下時用「…」，打開清單看得到全名（下拉本來就這樣） | `app.css`（A-3）。原因：直排時還允許換欄（`flex-wrap: wrap`）。其他有下拉的篩選列都量過（18 個畫面、四種寬度、每個下拉塞最長選項），沒有整頁左右捲的 |
| F-16 附帶 | 同上 | 任何寬度；768 | 篩選卡跟清單卡貼在一起；客戶欄把姓名與會員編號拆成三行 | 兩張卡距離 16px；客戶欄至少 7em | 樣式見表後 |
| **F-17** | 旅程頁、旅程進度頁的流程圖；編輯畫布的點狀線 | 目標不在來源右邊 | 只看左右位置，放在正下方也畫成點狀線、寫「再等一輪」 | 照表後「流程圖的線」 | `graph/model.ts` `buildModel`、`graph/FlowGraph.tsx` `FlowEdgeView`、`canvas/Canvas.tsx` `LinkView`。變紅：`tall-card.test.ts`、`readonly-zoom.test.tsx` |
| F-19 | 1.4 | 任何寬度 | 「…交易通／知」「…算給你／看」 | 照 1.4 | `app.css`（樣式見表後）；`JourneyPage.tsx`（278）與 `JourneyEditorPage.tsx`（466）的 `h1`，名稱包 `<span className="h1-nm">`。審核頁、審核紀錄的 `h1` 沒有徽章，不用包 |
| F-20 | 畫布：空白草稿 | 還沒選客戶怎麼進入 | 375 時教連線的提示條被「客戶怎麼進入這個旅程？」蓋住，「知道了」按不到 | 還沒有入口時不出現；選好入口後才出現，那時卡片已經收起來。四種寬度都一樣 | `Canvas.tsx`（808）條件加 `hasEntry(def)`。變紅：`Canvas.connect.test.tsx`（50）的假旅程沒有入口，要加一個 |
| F-22 | 旅程進度頁：接下來會發生什麼 | 達成目標、提前離開 | 沒有後續步驟。旅程已經完整走完。 | 照表後「接下來會發生什麼」 | `trace/model.ts` `buildSummary`。沒有變紅 |
| F-23 | 全站選單的等待批數徽章 | 1024px 以下 | 絕對定位到選單外、蓋在別的字上 | 跟在「等待放行」文字後面；收起來時跟在「選單」後面（既有 1134 行） | `app.css`（A-10）：1223～1224 只給 1025px 以上的圖示軌 |
| B-7 | 旅程進度頁：訊息有送出嗎 | 紀錄還沒全部載入 | 共 49 則已送出。另有 50 則的結果沒有載入到… | 已知 49 則已送出。另有 50 則的結果沒有載入到…（全部載入了仍寫「共」） | `trace/model.ts` `messageRow`（401）。變紅：`blocked-summary.test.ts`、`load-earlier.test.tsx`，「共」改「已知」 |
| B-9 | 畫布：A/B 分流的分組 | 讀屏 | 每顆都叫「移除」 | 可讀名稱「移除「組名」」，組名空白用「移除第 N 組」；看得到的字仍是「移除」 | `canvas/NodePanel.tsx` `SplitEditor`（593）加 `aria-label`。變紅：兩檔用名稱「移除」找按鈕，改成 `/^移除/` |
| B-12 | 麵包屑 | 換行時 | 第二行以「/」開頭 | 「/」跟在前一項後面 | `app.css`（A-5）。變紅：兩檔比對選擇器 |

**流程圖的線**（F-17）。「會回到前面」只有一個判斷：畫布的 `findLoops(def)`（從入口往下走，走回還在路上的節點），跟畫在哪裡無關；線怎麼繞只看位置，用畫布的 `routeKind`、`routeEdge`（`S/graph/route.ts`，不用改）。

| 目標在來源的 | 線怎麼走 | 沒有繞回去 | 真的會回到前面：同一條線改點狀，加「再等一輪」 |
|---|---|---|---|
| 右邊（整張卡在右） | 照現在的折線，接左緣中點 | 實線、不寫字 | 字在來源卡片的右上方；卡片在最上排就放下方 |
| 左邊、左上、左下（左右不重疊） | 從右緣出來，繞到經過的卡片下面，接左緣中點 | 實線、不寫字 | 字在底部那一段的中間 |
| 正下方、左下、右下（左右有重疊） | 從右緣外側往下，接上緣中點 | 實線、不寫字 | 字在右側直線旁邊 |
| 正上方、左上、右上（左右有重疊） | 從右緣外側往上，接下緣中點 | 實線、不寫字 | 字在右側直線旁邊 |

- 圖例「點狀線＝回到前面節點的迴圈」只在圖上真的有這種線時出現（`GraphSection.tsx` 71 的條件不用改）；節點面板「這個節點在迴圈裡」本來就是對的，不變
- `PlacedEdge.back` 名稱與 class `back` 保留，意思改成「真的會回到前面」：`back: loops.has(…)`。`FlowEdgeData` 拿掉 `under`、`cardH`，加 `route`（往右是 `null`）與 `labelY`；刪掉 `backEdgeY` 與它的測試，換成上表八格各一條
- 有任何一條不是往右的線時，左右邊距 `MARGIN`（16）改 `ROUTE_OUT + 8`（32），繞出去的線才不會被切。`readonly-zoom.test.tsx`（124）的 `+ 16` 改 `+ 32`
- 「再等一輪」的位置：左邊＝`route.mid`（y 加 5，置中）；上下＝`route.mid.x + 8` 靠左；右邊＝x 在卡片右緣、靠右，y 是卡片上緣減 8，上緣小於 24 時改成下緣加 20
- 編輯畫布的走法不變，只有點狀改看 `findLoops`（現在是「不是往右就點狀」）；移除鈕的位置不變

**接下來會發生什麼**（F-22，`trace/model.ts` `buildSummary` 第二問）

| 狀態 | 沒有訊息在排隊 | 還有訊息在排隊 |
|---|---|---|
| 已走完 `COMPLETED` | **沒有後續步驟。**旅程已經完整走完。（不變） | **不會再有新的步驟。**還有 N 則訊息在排隊，送出後這裡會更新。（三種都不變） |
| 達成目標 `GOAL_MET` | **沒有後續步驟。**達成目標後，就不會再走後面的步驟。 | 同上 |
| 提前離開 `EXITED` | **沒有後續步驟。**提前離開後，就不會再走後面的步驟。 | 同上 |
| 旅程被停止 `ABORTED` | **不會再有任何步驟。**原因：這個旅程已被停止（時間）。（不變） | 不變 |
| 發生問題 `FAILED` | **不會自動繼續。**需要技術人員處理，請不要重複操作。（不變） | 不變 |
| 暫停 `SUSPENDED` | **恢復前不會繼續。**（不變） | 不變 |
| 進行中、等待中 | 照現在寫下一步（不變） | 不變 |

**`app.css` 原本那一行就地改**（貼在最後會蓋掉別的規則）

| 代號 | 行 | 改成 |
|---|---|---|
| A-1 | 25 | `.btn.btn-busy { cursor: progress; opacity: .7; }` |
| A-2 | 34 後面加一行 | `table.stack td { vertical-align: baseline; }`（要緊接在 34 行後面，後面各清單自己的規則才蓋得過它） |
| A-3 | 60 | `form.search { flex-direction: column; flex-wrap: nowrap; align-items: stretch; }` |
| A-4 | 86、159、645 | 刪掉三行（併進 A-6） |
| A-5 | 98 | `.crumbs li:not(:last-child)::after { content: "/"; content: "/" / ""; margin-left: var(--space-2); }` |
| A-6 | 467 | `.btn[aria-disabled="true"]:not(.btn-busy), .btn:disabled { background: var(--color-neutral-bg); color: var(--color-neutral-fg); border-color: var(--color-border-strong); cursor: not-allowed; opacity: 1; }` |
| A-7 | 796～798 | 每個 `:not([aria-disabled="true"])` 改 `:not([aria-disabled="true"], :disabled)` |
| A-8 | 799 後面加一行 | `.btn.link[aria-disabled="true"]:not(.btn-busy) { background: transparent; border-color: transparent; color: var(--color-text-muted); }` |
| A-9 | 1064 | `.au-cell { display: block; min-height: 1.5em; }` |
| A-10 | 1223～1224 | 兩行包進 `@media (min-width: 1025px) { … }` |
| A-11 | 879 | `.au-say .gap` 加 `white-space: nowrap;`（F-6：【】不拆成兩行） |
| A-12 | 1290 | `.sup-cols label` 的欄寬改 `auto minmax(96px, 9fr) minmax(0, 11fr)`（F-21；640px 以下的 1377 行不變） |
| A-13 | 1543 | `table.ex-list td` 的 `vertical-align: top` 改 `baseline` |

整段貼到 `app.css` 最後：

```css
/* uat-fix F-19：最後一行不留一、兩個字 */
body { text-wrap: pretty; }
h1, h2, h3, h4, td, .ct-n strong.none { text-wrap: balance; }
.h1-nm { display: inline-block; max-width: 100%; text-wrap: balance; }
/* F-16 */
form.search.card { margin-bottom: var(--space-4); }
@media (min-width: 641px) { td:has(> .cust-sub) { min-width: 7em; } }
/* F-11：沒接的出口是黃底，前面不加「・」 */
.meta2 li:has(+ .status-warn)::after { content: ""; margin-right: var(--space-2); }
.meta2 .status-warn { padding: 0 var(--space-2); }
/* F-4：給表單類的 UsedBy.tsx 用 */
.au-usedby { margin-top: var(--space-5); }
```

