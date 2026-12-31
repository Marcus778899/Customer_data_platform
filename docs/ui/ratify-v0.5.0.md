# v0.5.0 畫面追認（ui-ratify；Issue #480）

- 前端照第 1 節改，分三張單：1.1 `ratify-journey-ui`、1.2 `ratify-forms-ui`、1.4 `ratify-trace-ui`。程式檔與要改的測試檔不重疊，可以同時做；樣式（`app.css`）都在 1.1，另外兩張等它合併才能目視。後端照第 2 節。第 3～5 節不用動程式
- 共同說法（結果不明、請求編號、登入過期）與焦點通則在 `design-system/customer-journey-platform/MASTER.md` 的「ui-ratify 增補」，這裡只列要改的句子
- 縮寫：`S/`＝`web/src/`、`WA/`＝`web/tests/acceptance/`、`WU/`＝`web/tests/unit/`。X、Y 是名稱，N 是數字；「放行（略過）」依當時的動作擇一寫；粗體是畫面上的粗體
- 測試欄：「變紅」＝斷言舊句或舊尺寸，一定要一起改；「不受影響」＝看過，新句子也會過；「換新句」＝斷言舊句**不**出現，不改會永遠通過、等於沒測。沒寫到的就是沒有測試斷言，要補一條
- 第 1 節改到的對話框提示，放在標題下、內容（人數、筆數、清單）上
- 「＋請求編號」用那一頁現有的元件（`RequestId`、`RequestNo`、`ReqId`），前後的字照元件，不用統一；設計稿畫的是最短的寫法
- 顏色：查過了、還沒看到的（A8-1～3、A10-1、A11-1～4）藍底 `.msg.info.ex-info`、`role="status"`；已有一次結果不明，這次又確定沒送成的（A8-7、A10-2、A10-3、U-3、A14 右欄）黃底 `.msg.warn`、`role="alert"`；其他照現在的底色。全部的規則見 `MASTER.md`「結果不明」

## 1. 要改（前端）

### 1.1 `ratify-journey-ui`（27 列）

| | |
|---|---|
| `S/` 負責檔案 | `canvas/`、`graph/`、`pages/review/`、`pages/JourneyPage.tsx`、`styles/app.css` |
| 要改的既有測試 | `WA/export-records-ui/design.css`（B1）；`WU/canvas/try-incomplete.test.tsx`、`WU/graph/tall-card.test.ts`；`WA/canvas-audience-ui/condition.test.tsx`（A7-5） |
| 要核對、多半不變 | `WA/canvas-audience-ui/`、`WA/canvas-message-type-ui/` 除 `trace` 以外；`WA/` 的 `canvas-dictionary-ui/`、`canvas-card-ui/`、`canvas-zoom-filter-fix/`、`journey-review-ui/`；`WA/integration/audience-integration/audience-flow.test.tsx`；`WA/entry-hold-ui/` 的 `publish`、`journey-page`；`WU/` 的 `canvas/`、`graph/`、`review/`；`S/canvas/`、`S/graph/` 裡的測試；所有讀 `app.css` 的 `css-rules`、`layout`、`style` |
| 其他待辦 | ① `.agent/reports/canvas-message-type-ui.review.md` 建議 2 其餘 5 處各補一條測試：審核頁傳給清單的上線版本、審核頁「核准前上線的仍是」、核准對話框傳給清單的比對版本、`DraftCounts.tsx` 等待放行的兩句、取消那句後面的補句 ② `JourneyPage.tsx` 的 `onDone` 改成 `setResult((cur) => (cur && cur.hold.journey_id !== r.hold.journey_id ? cur : r))`，A 旅程晚到的成功不會蓋掉 B 頁的提示 |

| 編號 | 畫面 | 什麼情況 | 原句（現在） | 新句（或新樣子） | 檔案；測試 |
|---|---|---|---|---|---|
| A1-1 | 畫布：條件節點、退出屬性 | 條件用到事件的屬性（`trigger.properties.*`）、清單裡查不到，旅程沒有事件入口、有受眾入口 | 這個欄位還沒啟用。請管理員到「欄位管理」啟用。 | 這是事件的屬性，現在用受眾進入，沒有事件可以比對。請換成客戶資料的欄位，或移除這個條件。 | 依序判斷：`entryEventNames` 有值＝A1-3；沒有事件入口、`hasAudienceEntry`＝A1-1；其他＝A1-2。`S/canvas/FieldNotes.tsx` `FieldStatusNote` 拿不到旅程定義，由 `CondLeafFields.tsx`、`NodePanel.tsx`、`SettingsPanel.tsx` 傳進去；`EventFilterEditor.tsx` 也用它，不傳、原句不變。`WA/canvas-dictionary-ui/` 的 `legacy`、`loading`（72）與 `WA/canvas-audience-ui/entry.test.tsx`（118）不受影響 |
| A1-2 | 同上 | 同上，但還沒選進入的事件、或還沒有任何入口 | 同上 | 先在進入條件選好事件，才知道有沒有這個屬性。 | 同上 |
| A1-3 | 同上，加「判斷用的欄位」 | 同上，已選事件（含多個入口），事件沒有啟用這個屬性；剛換事件也是這一種 | 同上 | 進入旅程的事件沒有啟用這個屬性。請換一個，或請管理員到「欄位管理」確認。 | 同上。客戶屬性、事件篩選、已停用的說明不變（`unavailable-notes` 45～95 是已停用，不受影響） |
| A1-4 | 旅程設定：判斷用的欄位 | 還沒選進入的事件 | 這個事件沒有可選的屬性。請管理員到「欄位管理」啟用。 | 先在進入條件選好事件，才有欄位可以選。（已選事件而沒有屬性：原句不變） | `S/canvas/SettingsPanel.tsx`。`unavailable-notes`（33～37，有選事件）、`states`（82）不受影響 |
| A4 | 審核頁：跟上一版比 | 節點沒有直接用到、但用到的受眾又引用了別的受眾，那個受眾換了版本 | （沒有任何說明；沒有其他變更時寫「節點沒有變更（可能只改了旅程設定或名稱）。」） | 間接用到的受眾「X」從第 2 版換成第 3 版，會影響誰符合條件。 | 一個受眾一句；兩邊版本都查得到而且不同才寫。什麼時候寫、放哪裡、沒有變更或讀不到時怎麼說：`review-diff.md` 3.5。`S/pages/review/` 的 `ReviewPage.tsx`、`audienceSummary.ts`、`useAudienceInfo.ts`：另外載入 `base.audiences` 裡的受眾，現在的版本用既有 `pinnedVersion`（`used_by` 含間接使用）。`WA/canvas-audience-ui/review-changes.test.tsx`（93「版本相同」、96「受眾明細查不到」）不受影響 |
| A5-1 | 審核頁：誰會進入、跟上一版比 | 受眾或欄位、事件清單還在讀 | 指定的受眾；事件代碼閃一下 | 這兩塊先畫骨架，讀屏「正在讀取誰會進入」「正在讀取變更」；有結果（成功或失敗）才寫字。「核准並發佈」「退回」不用等 | `S/pages/review/` 的 `ReviewPage.tsx`、`WhoEnters.tsx`、`useAudienceInfo.ts`（多回傳載入中、失敗、重讀；`ApproveCounts.tsx` 也用它，一起改） |
| A5-2 | 同上 | 有東西讀不到（斷線、`5xx`） | 指定的受眾；事件代碼 | 兩塊上方一條黃底提示，「重試」只有一顆。欄位或事件清單讀不到、而且畫面上真的有讀不到的名稱：「有些名稱現在讀不到。」；任何一個受眾讀不到（`404` 不算）：「有些受眾現在讀不到，這次有沒有換版本看不出來。」（第一次送審只寫前半句，`review-diff.md` 第 5 節）；兩種都有就兩句都寫。句中寫（名稱讀不到的受眾）（名稱讀不到的事件）（名稱讀不到的欄位），不加引號 | 「重試」重讀受眾明細與 `useDictionary` 的 `reload`（一次重讀三份，共用的檔不用改）。受眾名稱依序用：受眾明細、上一版的 `base.audiences`、受眾清單；都沒有才寫替代字。`401` 照既有整頁登入流程；`S/canvas/dictionary.ts` 的 `namesFrom` 給畫布照舊，審核頁另給替代字。外框 `className="msg warn rv-note"`（樣式 V-8） |
| A5-3 | 同上 | 清單讀到了，但裡面沒有這個事件或欄位 | 事件代碼、欄位代碼 | （還沒啟用的事件）（還沒啟用的欄位）；同一種有兩個以上時編號（`review-diff.md` 3.5）。同一頁有兩個以上不同的，差異表下方放收合的「進階資訊」（`details.adv`）列出代碼。事件沒有啟用時，它的屬性也查不到，兩個都算 | 同上 |
| A5-4 | 審核頁：跟上一版比 | 任何節點有新增、修改、刪除 | 節點卡的一行摘要（「1 天・1 項條件」「2 個條件」「2 組」…） | 寫出事件、條件、分組、管道，照表後的「節點怎麼寫」。設定有改、兩邊寫出來卻一樣時，「這次送審」那格後面接「；設定有改，但寫出來跟上一版一樣」。`null`、省略、寫出預設值是同一件事，不列為修改 | `S/pages/review/` 的 `audienceSummary.ts`、`model.ts`、`readState.ts`、`ReviewPage.tsx`；`S/canvas/eventFilter.ts`、`model.ts`。畫布與旅程頁的節點卡不變 |
| A7-1 | 畫布：條件的值 | 數字格式不對 | 「大於」要填數字，例如 500。不要加單位，1,000 請寫 1000。 | 原句後面接：改好之前不會存，離開這個面板要重填。 | `S/canvas/leaf.ts` `numberError`。`WU/canvas/leaf.test.ts`（29）、`WA/canvas-zoom-filter-fix/number-compare.test.tsx`、`WA/canvas-dictionary-ui/unregistered-number.test.tsx` 只比對前半句，不受影響 |
| A7-2 | 同上 | 多個值裡有一項不是數字 | 第 2 項『1,000元』不是數字。多個值用逗號分隔，1,000 請寫 1000。 | 原句後面接同一句 | 同上 |
| A7-3 | 畫布：哪件事、等這個事件 | 欄位清單還沒回來，事件下拉停用 | （沒有說明） | 欄位清單載入好之後才能換事件，因為要先確認哪些條件還能用。 | `S/canvas/NodePanel.tsx` `eventBlocked`；唯讀時不寫；清單失敗時上方既有的警告＋重試照舊 |
| A7-4 | 畫布：哪件事 | 換進入事件，清掉了其他節點或旅程設定的條件 | （沒有說明） | **已清空 N 項不適用新事件的條件。**「節點名」N 項、旅程設定的退出條件 N 項。請重新填寫；換回原本的事件也不會恢復。 | 事件下拉下方 `<p className="hint" role="status">`（14px），第一句包 `<b className="warn-text">`、其餘一般字重、「N 項」包 `.nw`；留到下一次換事件或關閉面板；0 項不顯示；自己這個節點的事件篩選看得到，不算進來。節點沒有名稱就寫卡片上顯示的名稱（`S/canvas/model.ts` `displayName`）。`S/canvas/retarget.ts` 要回傳清了哪些 |
| A7-5 | 畫布：試試看 | 還沒有任何可算的條件 | 先加入條件並選好欄位或受眾，就能在這裡試算。 | 先加入條件並填完，就能在這裡試算。 | `S/canvas/TryIt.tsx`。變紅：`WU/canvas/try-incomplete.test.tsx`（53）、`WA/canvas-audience-ui/condition.test.tsx`（174） |
| A9-1 | 送審、核准、審核頁的人數 | 旅程有客戶在等待放行、或不知道有沒有（`publish.hasHold` 或 `publish.holdUnknown`），這個入口不在 `cancelled_holds` 裡，而且人數大於 0 | **已經在受眾裡，不會進入**發佈之後才符合條件的人，才會開始走。 | **已經在受眾裡，不會因為這次發佈進入**其中如果有正在等待放行的人，他們仍然由管理員決定。發佈之後才符合條件的人，才會開始走。 | `S/pages/review/DraftCounts.tsx`，逐個入口判斷（不是用現有的 `kept`，它看的是整個旅程）。只有一個入口寫「受眾」、兩個以上寫「「X」」，照現在。這個入口會被取消、確定沒有等待、面板裡的預覽（不給 `publish`）：原句不變；0 人那句不變。`WA/entry-hold-ui/publish.test.tsx`（19、21、143）、`WA/canvas-audience-ui/` 的 `counts`（18、42、84）、`review`（86）、`audience-flow`（358）不受影響；補單一入口、兩個入口、不知道有沒有等待各一條 |
| A9-2 | 同上 | 計算中 | 正在算目前有多少人在「X」裡。這些人不會進入。 | 正在算目前有多少人在「X」裡。 | 同上，一律拿掉後一句 |
| A9-3 | 同上 | 算不出來（`503` 與其他失敗），旅程有客戶在等待放行（或不知道有沒有） | （發佈／核准）時已經在「X」裡的人，一樣不會進入。 | 送審對話框：發佈時已經在「X」裡的人，不會因為這次發佈進入。核准對話框、審核頁：核准時已經在「X」裡的人，不會因為這次發佈進入。後面接的「…他們也不會進入。」不變 | 同上，前兩個字照現有的 `action`。`ApproveCounts.tsx` 讀不到草稿那句（`has_entry_hold` 時）：核准時已經在受眾裡的人，不會因為這次發佈進入。沒有等待的旅程不變。`WA/canvas-message-type-ui/followups.test.tsx`（17、99）不受影響 |
| A15-2 | 畫布：A/B 分流的分組 | 按「移除」 | 焦點不見 | 移到同一個位置那一組的「移除」，沒有就最後一組的；剩 2 組、按鈕都不見時移到「新增分組」 | `S/canvas/NodePanel.tsx` `SplitEditor`；`S/canvas/rowFocus.ts` 另加一個給 `.row2` 用的函式。既有的 `removeAndFocus` 只認 `li`，不改 |
| B1 | 匯出勾選頁：聯絡方式 | 人數到百萬級，641px 以上 | 「1,102,000 人有」換成兩行（欄寬 7em） | `.ex-ids .ex-row` 的最後一欄改成 `8.5em`，不換行 | 直接改 `app.css` 原本那一行（貼在最後會蓋掉手機版）。變紅：快照 `WA/export-records-ui/design.css`（73）同步 |
| B3-1 | 旅程頁流程圖：節點卡的人數 | 人數到六位數，一行放不下 | 「128,400 人數 4,32…」數字被切掉 | 「N 人數」「N 目前」各自不斷行，放不下就換成兩行。一般卡片高 144 不變；5 組以上的 A/B 卡片高度：旅程頁有人數時 116＋28×組數，軌跡頁有次數或原因時照舊 96＋28×組數；出口位置不變 | `S/graph/FlowGraph.tsx`（兩段各包一個 `span`，中間留一個空白字元）；`S/graph/card.ts` 的 `cardHeight(outputs, status)`：`status` 分 `false`、`true`（人數列）、`'note'`（次數或原因列）；`S/graph/model.ts` 有 `statById` 傳 `true`，只有 `passes`、`ends` 傳 `'note'`。樣式照抄 `docs/ui/audience-surge/surge.css` 第 6 節。變紅：`WU/graph/tall-card.test.ts`（23，`cardHeight(5, true)` 236 改 256）；83 是軌跡頁，仍是 236，並補一條旅程頁 256 |
| B3-2 | 畫布、旅程頁、軌跡頁：5 組以上的 A/B 卡片 | 有一組的名稱比較長 | 每一組的百分比都被推到卡片外、看不到；長名稱也沒有「…」。名稱都短時，百分比沒有靠右對齊 | 百分比一律在卡片右側對齊，名稱放不下用「…」（滑鼠停留看全名，原本就有 `title`） | `app.css` 加 `:is(.cnode, .node).many { align-items: stretch; }`；TSX 不用改，卡片尺寸與出口位置不變。jsdom 量不到寬度，請在瀏覽器用「加購價專區與紅利點數加倍」看過 |
| V-1 | 上傳名單、匯出勾選頁：右欄按鈕上方的訊息框 | 任何紅、黃、藍底訊息 | 字一律是 14px 灰色（被 `.sup-go p` 蓋掉），紅底上下內距 32px、藍底 12px，換訊息時會跳，訊息框還貼著下面的按鈕 | 字跟著訊息框的顏色（紅、琥珀、藍），上下內距一律 12px，離下面的按鈕 12px | 樣式見表後。`WA/suppression-list-ui/css-rules.test.ts` 只比對快照裡有的宣告，不受影響；快照可以順手補上 |
| V-2 | 審核頁：誰會進入 | 兩個以上的入口（只有用 API 建立才會有） | 兩句緊貼在一起，讀起來像要全部符合 | 標題下加一行灰字「符合下面任何一項就會進入。」；第二個入口起，上方加分隔線與間距。只有一個入口時不加 | `S/pages/review/WhoEnters.tsx`：外層改 `<div className="card rv-who">`，`AudienceSourceNode` 與 `EventSourceNode` 合計兩個以上才放 `<p className="muted">`。樣式見表後；補測試（一個、兩個入口） |
| V-3 | 所有訊息框 | 放得下，卻把「請求編號：01J…」從中間折斷 | 「請求編／號：01J…」 | 放不下就整段換到下一行；比一行還長才在號碼中間折 | 樣式見表後，套用到 `.mono.nw` |
| V-4 | 畫布的錯誤說明；旅程進度的步驟說明 | 最後一行只剩一、兩個字 | 「填。」「出。」單獨一行 | 最後一行至少留幾個字 | 樣式見表後。畫布條件的錯誤是 `p.ferr`（`CondLeafFields.tsx`、`EventFilterEditor.tsx`、`SettingsPanel.tsx`），`NodePanel.tsx` 那一處是 `.err-text`；受眾、欄位管理的錯誤也用 `.ferr`，一起生效 |
| V-6-2 | 審核頁：誰會進入、跟上一版比 | 數字跟單位被拆到兩行 | 「第 3／版」 | 數字和單位一定在同一行 | `WhoEnters.tsx` 的「（第 N 版）」與 A4 新句的「第 N 版」包 `<span className="nw">`；`audienceSummary.ts` 給差異表的字串不改（測試讀原字串） |
| V-7 | 匯出勾選頁：上方提示 | 兩段說明 | 段距 4px，折行後看不出是兩件事 | 段距 8px | 樣式見表後；A14 會用到 |

V-1～V-4、V-7、V-8 的樣式，整段貼到 `S/styles/app.css` 最後（設計稿：V-1 在 `suppression/suppression.css`，V-2～V-4、V-8 在 `audience/audience.css` 最後，V-7 在 `export/export.css`）：

```css
/* ui-ratify V-1：右欄按鈕上方的訊息框，字跟著訊息框的顏色 */
.sup-go .msg { padding: var(--space-3) var(--space-4); text-align: left; }
.sup-go > .msg { margin-bottom: var(--space-3); }
.sup-go .ex-unconfirmed { gap: var(--space-3); }
.sup-go .msg p { margin: 0; color: inherit; }
.sup-go .msg p + p { margin-top: var(--space-2); }
/* V-2：審核頁兩個以上的入口分開 */
.rv-who > :is(.au-say, .cd-ref) + .au-say { margin-top: var(--space-4); padding-top: var(--space-4); border-top: 1px solid var(--color-border); }
/* V-3：請求編號放不下就整段換行 */
.msg .mono.nw { display: inline-block; max-width: 100%; white-space: normal; overflow-wrap: anywhere; }
/* V-4：最後一行不留孤字 */
.ferr, .err-text, .sdesc { text-wrap: pretty; }
/* V-7：兩段說明的段距 */
.ex-notice .msg p + p { margin-top: var(--space-2); }
/* V-8：審核頁讀不到的提示，兩句與按鈕分開 */
.msg.rv-note p + p { margin-top: var(--space-2); }
```

A5-4 差異表的節點怎麼寫：

| 節點 | 寫法 |
|---|---|
| 事件入口 | 事件「加入購物車」，條件：「購物車金額」大於 500 且 「需要包裝」是；只限「VIP 名單」（第 2 版） |
| 等事件 | 最多 1 天，事件「完成訂單」，條件：「訂單金額」大於 5（不逾時寫「不設時限，」） |
| 受眾入口 | 進入受眾「高價值沉睡客戶」時（第 3 版），1 天內再回來不算重新進入 |
| 條件 | 「會員等級」等於 gold 且 在「VIP 名單」裡（第 2 版）；任一用「或」、巢狀加（）、「不是（…）」 |
| A/B 分流 | 2 組：對照組 50%、實驗組 50%（沒有組名寫「第 2 組」） |
| 訊息 | 行銷訊息，範本 X・管道 Y |
| 其他、新增節點的下一步、種類換了、對照組 | `review-diff.md` 3.2 |

- 名稱一律加「」，前面不留空白；替代字不加「」：最多 1 天，事件（還沒啟用的事件），條件：（還沒啟用的欄位）大於 5
- 沒有篩選就不寫「，條件：」；沒有限定受眾就不寫「；只限…」（排除寫「；排除…」）

### 1.2 `ratify-forms-ui`（26 列）

| | |
|---|---|
| `S/` 負責檔案 | `audience/why.ts`、`audience/SamplePanel.tsx`、`audience/SampleDialog.tsx`、`audience/EventFilter.tsx`、`pages/entry-holds/`、`pages/suppressions/`、`pages/fields/`、`pages/exports/`、`pages/audience/AudienceForm.tsx`、`pages/audience/MoreMenu.tsx`、`components/ui.tsx`、`pages/LoginPage.tsx` |
| 要改的既有測試 | `WA/entry-hold-ui/` 的 `dialogs`、`failures`；`WA/suppression-list-ui/` 的 `upload`、`upload-unsure`；`WA/export-create-ui/round2.test.tsx`；`WA/export-integration-ui/` 的 `fixtures`、`flow`（待辦 ②）；`WA/audience-builder-ui/builder.test.tsx`；`WA/session-expired/session-expired.test.tsx`；`WA/shell/` 的 `login`、`password`、`shell`（100 換新句）；`WU/suppressions/upload-retry.test.tsx`；`WU/exports/` 的 `create.test.ts`、`round2-page.test.tsx` |
| 要核對、多半不變 | `WA/entry-hold-ui/wording.test.tsx`；`WA/suppression-list-ui/` 的 `lift`、`batch`、`customer`、`regressions`、`optout`；`WA/export-create-ui/` 其他檔；`WA/export-integration-ui/notice.test.tsx`；`WA/field-registry-ui/` 的 `states`、`fields`；`WA/audience-builder-ui/` 的 `errors`、`list-view`；`WU/entry-holds/` 的 `after-reread`、`reopen`；`WU/suppressions/` 的 `model`、`judge`；`WU/exports/` 其他檔；`WU/audience-sentence.test.ts`；`S/pages/LoginPage.test.tsx` |
| 列到檔案 | 同一個測試目錄常有兩張單要用（`WA/` 的 `entry-hold-ui/`、`suppression-list-ui/`、`export-records-ui/`、`export-create-ui/`、`canvas-audience-ui/`、`canvas-message-type-ui/`、`integration/`），三張單的驗收測試一律列到檔案，不列目錄 |
| 其他待辦 | ① `EntryHoldsPage.tsx`：共用的待處理數變了、又跟清單的 `open_count` 不同，就重讀清單 ② PR #481 留下的（qa 改測試）：`WA/export-integration-ui/fixtures.tsx` 101 改 `consent_unknown: listed.length`，拿掉 25、27、34 的 `consentKnown`，23 的註解與 `flow.test.tsx` 177 的 5 改成 7；`SHARED`、`UNSHARED` 的時間改用 `Date.now()` 推算，不要早於建立時間；「回應沒回來」那條註解改成只說斷言做的事 ③ 補測試：有未確認、被 `409` 擋、沒有打開對話框就按重試、欄位被取消（A14 第 3 種） |

| 編號 | 畫面 | 什麼情況 | 原句（現在） | 新句（或新樣子） | 檔案；測試 |
|---|---|---|---|---|---|
| A6 | 受眾樣本：為什麼符合 | 條件是「每年這天在未來 N 天內」 | 生日 12,410 天前 | 生日 01-03，5 天後。當天：生日 12-29，今天 | `S/audience/why.ts`：有 `ANNIVERSARY_WITHIN_NEXT` 時寫月日＋距離下一次幾天，2/29 在平年算 2/28（`audience.md` §3.1）。平台時區讀不到就只寫月日；已遮罩、沒有填不變。`WU/audience-sentence.test.ts` 其他日期的寫法不受影響；補單元測試：今天、明天、昨天（364 天後）、跨年、2/29 |
| A8-1 | 放行、略過對話框 | 送出後斷線、逾時、`5xx`，重讀後人還在等 | 沒有放行成功，這批客戶還在等。你填的內容都還在，可以再試一次。 | **還沒看到放行（略過）的結果，這批客戶現在還在等。**你填的內容都還在，可以再按一次，不會重複放行（略過）。 | `S/pages/entry-holds/HoldDialog.tsx`；提示現在在人數區下面，移到上面；按鈕「再放行一次」「再略過一次」不改。同檔 `RequestNo` 的 `className` 改 `mono nw`（V-3 才吃得到）。變紅：`WA/entry-hold-ui/dialogs.test.tsx`（300）；換新句：同檔 319 |
| A8-2 | 同上 | 同上，重讀後變成 0 人（改成恢復入口） | 剛才的放行（略過）沒有成功，入口還停著。 | **還沒看到剛才放行（略過）的結果，入口現在還停著。** | 同上。變紅：`WA/entry-hold-ui/failures.test.tsx` 的 `expectRestoreAfterFailed`（197 用 `alert` 找這一句，改 `status`）；194、195、198 不受影響 |
| A8-3 | 恢復入口對話框 | 送出後斷線、逾時、`5xx`，重讀後還是 0 人、還停著 | 沒有恢復成功，入口還停著。可以再試一次。 | **還沒看到恢復的結果，入口現在還停著。**可以再按一次，不會重複恢復。 | 同上；補測試 |
| A8-4 | 三種對話框 | 送出後結果不明，再讀或再送遇到 `404` | 旅程可能已經被刪除，這批人不會進入。 | 旅程可能已經被刪除。剛才那次有沒有放行（略過、恢復），這裡查不到。（第一次送出就 `404`：原句不變） | `HoldDialog.tsx`：用元件裡的 `mayHaveSent()` 判斷，不改 `model.ts` 的 `view`、`notice` 形狀（`WU/entry-holds/after-reread.test.ts` 整個比對）；補測試 |
| A8-5 | 三種對話框 | 連重讀都失敗（標題「不確定有沒有放行」不變） | 連線中斷，還不知道這批客戶有沒有進入旅程。先查結果，不要直接再放行。 | 開頭照 U-1 逗號前那幾個字（「連線中斷，」…；標題已經寫不確定，內文不重複）；後面分三種：放行「還不知道這批客戶有沒有進入旅程。先查結果，不要直接再放行。」；略過「還不知道這批客戶有沒有略過。先查結果，不要直接再略過。」；恢復「還不知道入口有沒有恢復。先查結果，不要直接再恢復。」 | 同上；`dialogs.test.tsx`（332 只比對標題）不受影響 |
| A8-6 | 略過對話框 | 略過之後變 0 人、改成恢復入口，送出時又有人在等，畫面換成放行 | 還沒有放行。你確認的時候，等待的人變多了。 | 原句後面接：要略過，請先按「取消」，再按一次「略過…」。（只有一開始是按「略過…」進來的才寫；清單與旅程頁都有「略過…」，兩邊都說得通） | 同上，看對話框打開時的動作（`initialMode`），不改 `model.ts`；補測試 |
| A8-7 | 三種對話框 | 結果不明之後，角色剛被改（`403` `FORBIDDEN`） | 你的角色已經變更，請重新整理頁面。 | **你的角色已經變更。**剛才那次的結果，請管理員到「等待放行」的「已處理」看。（沒有結果不明：原句不變） | 同上，底色改黃底。`failures.test.tsx`（245 是不能出現的字）不受影響；補測試 |
| A9-4 | 欄位管理：修改欄位 | 改型別被擋（`FIELD_IN_USE`），說明很長 | 放在半寬的型別欄下面，擠成很多行 | 移到「顯示名稱／型別」那一排下方、選項與敏感等級上方，佔滿對話框寬；型別選單仍標紅，用 `aria-describedby` 指到這一句 | `S/pages/fields/FieldDialog.tsx`、`inputs.tsx`；`WA/field-registry-ui/fields.test.tsx`（278，只比對文字）不受影響 |
| A10-1 | 上傳名單：查完結果 | 上傳紀錄裡沒有剛才那一批 | 剛才沒有加入。檔案和欄位都還在，可以再送一次。 | **查過了，上傳紀錄裡還沒有剛才那一批。**檔案和欄位都還在，可以再送一次：會先再查一遍，有就直接顯示結果。 | `S/pages/suppressions/PreviewPanel.tsx`；字色與內距見 V-1。變紅：`WU/suppressions/upload-retry.test.tsx`（58）、`WA/suppression-list-ui/upload.test.tsx`（256）、`upload-unsure.test.tsx`（73、85、164）；換新句：`upload.test.tsx`（279、296）、`upload-unsure.test.tsx`（98、125） |
| A10-2 | 同上 | 有一份結果不明，之後再送被拒絕（`400`、非 `FORBIDDEN` 的 `403`） | 沒有送出，請重新整理再試一次。 | **這次沒有送出。**先前送出的那一次還沒看到，再按一次會先查一遍。＋請求編號（沒有先前那一份：原句、紅底不變）下面的按鈕照舊是「加入 N 個…」，按下去一樣先查一遍。 | 同上，底色改黃底。`upload-retry.test.tsx`（177，正則）不受影響；補測試 |
| A10-3 | 同上 | 有一份結果不明，之後再送時角色剛被改（`403` `FORBIDDEN`） | 沒有加入，你的角色不能上傳名單。請編輯者或管理員來做。 | **這次沒有加入，你的角色不能上傳名單。**先前送出的那一次，請到上傳紀錄看。（「上傳紀錄」是連結；沒有先前那一份：原句、紅底不變）下面的按鈕照舊是「加入 N 個…」，按下去一樣先查一遍。 | 同上，底色改黃底。`upload-retry.test.tsx`（177）、`upload.test.tsx`（304，沒有先前那一份）不受影響；補測試 |
| A11-1 | 解除一個人 | 按「查結果」，他還在封鎖中、筆數沒變 | （直接回到表單，沒有說明） | **查過了，還沒看到剛才那次的結果。**可以再按一次。（現在幾筆由表單原本的「他有 N 筆封鎖，會一次全部解除。」說，不重複；其他內容照原本的表單，後果清單照舊） | `S/pages/suppressions/LiftDialog.tsx`：查結果回來而 `changeNotice` 是 `null` 時顯示，`changeNotice` 不改（`WU/suppressions/model.test.ts` 28 不受影響）。筆數有變：照既有「他又多了…」等三句。查不到、`401`、`403` 照舊；補測試 |
| A11-2 | 整批解除 | 按「查結果」，這一批還有沒解除的 | （直接回到表單，沒有說明） | **查過了，還沒看到剛才那次的結果。**這一批現在還有 N 筆（人），可以再按一次。（其他內容照原本的表單，後果清單照舊） | `BatchDialog.tsx`；「N 筆」包 `.nw`；筆數變了一樣用這句（數字寫新的，重打欄清空）；補測試 |
| A11-3 | 指定退訂欄位 | 按「查結果」，還不是退訂欄位 | （直接回到表單，沒有說明） | **查過了，還沒看到剛才那次的結果。**「X」現在還不是退訂欄位，可以再按一次。 | `S/pages/fields/SetRuleDialog.tsx`；補測試 |
| A11-4 | 移除退訂欄位 | 按「查結果」，還在使用中 | （直接回到表單，沒有說明） | **查過了，還沒看到剛才那次的結果。**「X」現在還是退訂欄位，可以再按一次。 | `S/pages/fields/RemoveRuleDialog.tsx`；補測試 |
| U-1 | 放行、上傳、解除、整批解除、指定、移除 | 送出後 `5xx`（有回應，不是斷線）；或按「查結果」時又失敗 | 連線中斷，不確定有沒有加入（解除、指定、移除…）。 | 看最後一次失敗的狀態碼：斷線、逾時「連線中斷，不確定有沒有…」（原句）；`5xx`「伺服器暫時無法回應，不確定有沒有…」；按「查結果」遇到其他狀態碼「現在查不到結果，不確定有沒有…」。後面那句與請求編號不變；`401`、`404`、角色被改照既有的畫面 | `PreviewPanel.tsx`、`LiftDialog.tsx`、`BatchDialog.tsx`、`HoldDialog.tsx`、`SetRuleDialog.tsx`、`RemoveRuleDialog.tsx`：看 `error.status`；既有測試只比對「不確定有沒有…」，不受影響；補 `5xx` 與查結果遇到 `400` 的 |
| U-2 | 標記封鎖 | 斷線、逾時、`5xx` | 不確定有沒有加入。伺服器沒有回應，你寫的說明還在。再按一次也不會重複加入。 | 開頭照 U-1（粗體整句），後面接「你寫的說明還在。再按一次也不會重複加入。」 | `MarkDialog.tsx`；同上 |
| U-3 | 放行、解除、整批解除、指定、移除、標記封鎖 | 已有一次結果不明，再送被拒絕（`400`、非 `FORBIDDEN` 的 `403`） | 沒有送出，請重新整理再試一次。 | **這次沒有送出。**先前那一次的結果還沒看到，可以再按一次，不會重複放行（略過、恢復、解除、指定、移除、加入）。＋請求編號 | 同 U-1、U-2 的檔案，底色改黃底。沒有結果不明的原句、紅底不變（`dialogs.test.tsx` 273、`wording.test.tsx` 25、`optout.test.tsx` 227 都是這一種，不受影響）；補測試 |
| U-4 | 新增、編輯受眾；欄位管理的對話框 | 儲存被 `403` 擋，但不是角色問題（`code` 不是 `FORBIDDEN`，例：頁面的安全碼過期，自動重送一次仍失敗） | 你的帳號沒有權限儲存這些條件。／你的帳號沒有權限執行這項操作。 | 沒有儲存，你填的內容還在，可以再按一次。＋請求編號（`FORBIDDEN`：原句不變） | `S/pages/audience/AudienceForm.tsx`、`S/pages/fields/model.ts` `failureMessage`（用既有 `isForbidden`）；補測試 |
| A13-1 | 全站載入失敗 | 有 `request_id` | 若持續發生，請回報請求代碼 …。 | 若持續發生，請回報請求編號 …。 | `S/components/ui.tsx` `RequestId`，「請求編號」四個字包 `.nw`、號碼不包。只有測試名稱寫到舊字：`WA/field-registry-ui/states.test.tsx`（135）、`WA/audience-builder-ui/list-view.test.tsx`（87）；`WA/export-create-ui/header.test.tsx`（78）不受影響 |
| A13-2 | 登入頁 | 登入過期被帶回登入頁 | 登入已逾時，請重新登入。登入後會回到原本的頁面。 | 登入已經過期，請重新登入。登入後會回到原本的頁面。 | `S/pages/LoginPage.tsx`。變紅：`WA/session-expired/session-expired.test.tsx`（18；4、118 是註解與名稱）、`WA/shell/login.test.tsx`（290、291；285 是名稱）、`password.test.tsx`（160）；換新句：`login.test.tsx`（57、309、321）、`password.test.tsx`（151）、`shell.test.tsx`（100） |
| A14 | 匯出勾選頁：上方提示與右欄 | 條件換版、欄位被取消、按匯出被擋、先前那一次還沒確認，任何組合 | 兩邊各說一次同一件事；取消過欄位又寫「勾選還在」；後發生的把先發生的換掉 | 照 1.3 的表 | 見 1.3 |
| A15-1 | 受眾頁「⋯」選單 | 按 Esc | 選單收起，焦點不見 | 收起並把焦點放回「⋯」 | `S/pages/audience/MoreMenu.tsx`（`S/pages/review/HeaderActions.tsx` 已經是這樣）；補測試 |
| A15-3 | 受眾編輯頁：條件、一組條件、「只算某些事件」的篩選、要排除的受眾 | 按移除；按「復原」 | 只有移除最外層的條件、旁邊還有別的時，焦點才移過去；其他情況焦點不見 | 移除：同一層的下一個，沒有就上一個，停在它的第一格（能填的欄位，不是右上角的移除鈕；裡面沒有欄位就第一顆「加入」鈕）。同一層都沒有了：組內停在這一組的第一顆「加入」鈕；條件全部移除停在「你想找哪一群人？」的第一個選項；要排除的受眾全部移除停在「排除一個受眾」。選單載入失敗、沒有「加入」鈕時停在「復原」。按「復原」：停在復原的那一個的第一格 | `S/pages/audience/AudienceForm.tsx`：`remove`、`onUndo`、傳給 `Exclusions` 的 `onChange`、移焦點的 effect（`Exclusions.tsx` 不用改）；`S/audience/EventFilter.tsx`：`.cd-filter` 與 `fieldset` 加 `data-card`，移焦點靠它找。`WA/audience-builder-ui/` 的 `builder`（149、154、189）、`errors`（143）不受影響；補測試：最外層最後一個、組內還有別的、組內最後一個、整組、篩選項、排除還有別的、排除最後一個、復原 |
| C-1 | 受眾頁與編輯頁：樣本 | 符合的人不到 20 位 | 看 20 位樣本；標題「20 位樣本」 | 看 N 位樣本；標題「N 位樣本」（N＝這次實際拿到的人數；拿到 20 位就是原句） | `S/audience/SamplePanel.tsx`、`SampleDialog.tsx`。變紅：`WA/audience-builder-ui/builder.test.tsx`（383、387；假資料只有 6 位，要改成 6） |

### 1.3 A14：匯出勾選頁上方與右欄怎麼寫

- 「有未確認的」＝右欄有先前那一次的那一塊（`run !== null`）。「被擋」＝按「開始製作」或「再送一次」收到 `409`、`400` 或其他 `4xx`，對話框自動關掉
- 上方最多兩段：第一段寫欄位、第二段寫換版，各一個 `<p>`。**只看現在的狀態，不看哪件事先發生**
- 寫在哪裡只有一個原則：發生什麼事（欄位被取消、條件換版）寫上方；送了沒有，沒有未確認的寫上方，有未確認的寫右欄

句子：

| 代號 | 什麼時候 | 句子 |
|---|---|---|
| 沒開始 | 沒有未確認的，而且上方收掉之後被擋過：一定寫，只寫一次 | **還沒有開始製作。** |
| 欄位 1 | 知道是哪個欄位被取消 | 「X」剛被改成高度敏感，不能匯出，已經幫你取消。其他勾選都還在。（停用的：「Z」剛被停用，不能再附上，照現在） |
| 欄位 2 | 被 `400` 擋，欄位清單讀不到 | 勾選的欄位裡有不能匯出的，但現在讀不到是哪一個。 |
| 換版 1 | 上方已經有第二段，或上方收掉之後被 `409` 擋；新條件還在讀 | 「Y」剛被改過，正在讀新的條件。 |
| 換版 2 | 同上，新條件讀不到 | 「Y」剛被改過，但現在讀不到新的條件。 |
| 換版 3 | 新條件讀到了，被 `409` 擋，沒有未確認的 | 「Y」剛被…改過，現在是第 N 版。條件已經換成新的，人數跟著重算，[勾選還在，]看過再按一次。 |
| 換版 4 | 新條件讀到了，不是 `409`，沒有未確認的 | 「Y」剛被…改過，現在是第 N 版。條件已經換成新的，請先看過再匯出。[勾選都還在。] |
| 換版 5 | 新條件讀到了，有未確認的（不分 `409`） | 「Y」剛被…改過，現在是第 N 版。條件已經換成新的，請先看過。[勾選都還在。] |
| 重新整理 | 被其他 `4xx` 擋，或被 `400` 擋但沒有欄位不能匯出；沒有未確認的，上方也沒有第一段、第二段 | **還沒有開始製作。**請重新整理再試一次。＋請求編號 |

- 方括號裡的只在欄位那邊沒有事時寫：沒有「欄位 1」，也不是 `400` 之後欄位還在讀或讀不到
- 「沒開始」放哪裡：`409` 放第二段最前面；`400`、其他 `4xx` 放上方最前面那一段的最前面，兩段都沒有就自己一段。`400` 之後欄位還在讀，第一段就只有這一句。原本句尾的「看過再按一次。」「看過再送一次。」只剩換版 3 有

所有組合（先後順序相反，畫面相同）：

| # | 發生了什麼 | 上方：沒有未確認的 | 上方：有未確認的 |
|---|---|---|---|
| 1 | 被 `409` 擋，新條件讀到 | 沒開始＋換版 3（含勾選還在） | 換版 5（含勾選都還在） |
| 2 | 被 `409` 擋，新條件還在讀／讀不到 | 沒開始＋換版 1／沒開始＋換版 2 | 換版 1／換版 2 |
| 3 | 被 `409` 擋，也有欄位被取消 | 欄位 1；沒開始＋換版 3。新條件還在讀／讀不到：欄位 1；沒開始＋換版 1／換版 2 | 欄位 1；換版 5。新條件還在讀／讀不到：欄位 1；換版 1／換版 2 |
| 4 | 被 `400` 擋，欄位被取消 | 沒開始＋欄位 1 | 欄位 1 |
| 5 | 被 `400` 擋，欄位還在讀／讀不到 | 只有沒開始／沒開始＋欄位 2 | 不寫／欄位 2 |
| 6 | 被 `400` 擋，欄位被取消，條件也換版 | 沒開始＋欄位 1；換版 4 | 欄位 1；換版 5 |
| 7 | 被 `400` 擋，欄位還在讀／讀不到，條件也換版 | 只有沒開始／沒開始＋欄位 2；換版 4 | 不寫／欄位 2；換版 5 |
| 8 | 沒被擋，條件換版 | 換版 4（含勾選都還在） | 換版 5（含勾選都還在） |
| 9 | 沒被擋，欄位被取消，條件也換版 | 欄位 1；換版 4 | 欄位 1；換版 5 |
| 10 | 沒被擋，欄位被取消 | 欄位 1 | 欄位 1 |
| 11 | 被其他 `4xx` 擋，或被 `400` 擋但沒有欄位不能匯出 | 重新整理。之後又有別的事，就不寫「請重新整理再試一次。」與請求編號，「沒開始」留著：欄位被取消＝沒開始＋欄位 1；條件換版＝沒開始＋換版 4；兩樣都有＝沒開始＋欄位 1；換版 4 | 不寫；有第一段或第二段時照第 8～10 種 |
| 12 | 上方已經有第二段，新條件又在讀／讀不到 | 第二段換成換版 1／換版 2，前面有「沒開始」的照樣留著；第一段不變 | 第二段換成換版 1／換版 2；第一段不變 |
| 13 | 沒被擋、上方沒有第二段，條件換版而新條件還在讀／讀不到 | 上方不寫；條件句變淡／下面「重讀失敗那一塊」寫 | 同左 |

其他兩塊：

| 位置 | 什麼時候 | 寫法 |
|---|---|---|
| 右欄 | 有未確認的，被 `409`、`400`、其他 `4xx` 擋下來之後 | **這次沒有開始製作。**先前送出的那一次還沒看到，再送一次會先查一遍。＋「再送一次」（黃底；第 11 種才附請求編號）。從右欄打開的對話框裡也是這一句 |
| 右欄 | 其他（登入過期、角色、正在製作、查過還沒看到） | 照現在 |
| 重讀失敗那一塊（條件句上方） | 上方有第二段 | 讀不到新的條件。＋「重試」 |
| 同上 | 上方沒有第二段：第 13 種，或打開對話框時上方收掉了 | 「Y」剛被改過，但現在讀不到新的條件。＋「重試」 |
| 同上 | `401`、角色不能看 | 照現在 |

什麼時候收掉：打開對話框時上方全部收掉，右欄留著。換版、`409`、`400` 都不收掉「欄位 1」。同一種只留最新的（連換兩版只寫最後的版號；`409` 之後又換版仍照 `409` 的句子）。

檔案：`create.ts` 把上方說明抽成純函式（輸入現在的狀態，回傳 0～2 段），`flowText` 在有未確認的（`blocked`）遇到 `409`、`400`、其他 `4xx` 時只回右欄那一句，沒有未確認的（`unstarted`）字串不變；`ExportCreatePage.tsx` 的 `top` 用純函式組，`onAuto` 與換版那段不再 `clearDropped()`，`conflictShown` 改成「上方有第二段」，`notice` 的註解「只留最新的一則」改掉。段距見 V-7，右欄字色見 V-1。「第 N 版」與最後一小句（「請先看過再匯出。」「請先看過。」「看過再按一次。」）包 `.nw`，不會只剩兩個字掉到下一行。

測試：
- 單元測試對純函式列舉上表 13 種，有、沒有未確認的各一次；第 3、6、9 種兩種先後各一次、文字相同；每一種都斷言「還沒有開始製作。」「剛被…改過」最多各一次
- 變紅：`WA/export-create-ui/round2.test.tsx`（226 共用的 `blocked()`、271：斷言上方有「這次沒有開始製作」，改看右欄）；`WU/exports/create.test.ts`（245～250：點名與「讀不到是哪一個」改斷言新的純函式；251 不變；344 只有拿掉 `noticeText` 才要改）；`WU/exports/round2-page.test.tsx`（73：被其他 `4xx` 擋下來，右欄現在一開始就要有「這次沒有開始製作」，改成 `toContain`；78、79 不變）
- 換新句：`round2.test.tsx` 244（連 243 的註解）：拿掉 `409` 的例外，三種都斷言上方沒有「沒有開始製作」、右欄有「這次沒有開始製作」；279：改看右欄還有這一句；287：改斷言上方整塊（`.ex-notice`）不見
- 不受影響：`round2.test.tsx`（242、278）、`create.test.ts`（70、212～225、236～242、254～256、321～323）、`model.tsx`（看整頁文字）、`version.test.tsx`（82、104、161、170、209～212）、`select.test.tsx`（328）、`interleave.test.tsx`（483～485、499、517）、`WU/exports/role-wording.test.tsx`（22）、`WA/export-integration-ui/` 的 `notice`、`flow`（180～209）

### 1.4 `ratify-trace-ui`（10 列）

| | |
|---|---|
| `S/` 負責檔案 | `pages/trace/`、`pages/TracePage.tsx`。不改 `app.css`（`.nw` 已經有；V-4 在 1.1） |
| 要改的既有測試 | `WA/canvas-audience-ui/trace.test.tsx`；`WA/integration/suppression-integration/suppression-flow.test.tsx`；`WU/trace/` 的 `blocked-summary.test.ts`、`load-earlier.test.tsx`；`WU/integration/suppression-scenario.test.ts` |
| 要核對、多半不變 | `WA/canvas-message-type-ui/trace.test.tsx`；`WA/integration/integration.test.tsx`（載入更早紀錄 107、179～192、254～261、282～289）；`WA/` 的 `trace-page/`、`trace-plain-rewrite/`、`trace-plain-list/`、`trace-cancelled-fix/`、`trace-stopped-wait-fix/`、`trace-branch-ui/`、`trace-customer-name/`、`trace-customer-name-fix/`；`WA/backlog-ui-fix/trace-cancelled.test.tsx`；`WA/journey-customer-ui/trace-graph.test.tsx`；`WA/ui-polish-fix/same-name.test.tsx`；`S/pages/trace/utc.test.tsx` |
| 其他待辦 | ① `useDeliveryPages.ts` 四點＋5 條單元測試，照 `.agent/reports/canvas-message-type-ui.ruling.md` 第 3 節 |

| 編號 | 畫面 | 什麼情況 | 原句（現在） | 新句（或新樣子） | 檔案；測試 |
|---|---|---|---|---|---|
| A2 | 旅程進度：條件步驟 | 條件用到一個或多個受眾 | 他在「X」裡，走「否」。他不在「Y」裡，走「否」。 | 判斷時他在「X」裡、不在「Y」裡。整個條件的結果是走「否」。 | `S/pages/trace/model.ts` `doneDesc`。只有一個受眾也用這個寫法。取不到名稱的不列出，最後補「另外有受眾的名稱讀不到。」；全部取不到就只寫「整個條件的結果是走「否」。」。`out_port` 不是 `yes`、`no` 就不寫「整個條件…」那一句，兩樣都沒有就不寫說明。變紅：`WA/canvas-audience-ui/trace.test.tsx`（92、93、99、105；102 是測試名稱） |
| A12-1 | 旅程進度：摘要卡「訊息有送出嗎？」 | 有訊息因為封鎖沒發（客戶現在可能已經解除） | 沒有，客戶在封鎖名單上。／因為客戶在封鎖名單上。／N 則因為客戶在封鎖名單上沒有發／沒有發的是因為客戶在封鎖名單上；…／另有 N 則因為客戶在封鎖名單上沒有發。 | 五處都在「客戶」前加「當時」：沒有，當時客戶在封鎖名單上。／因為當時客戶在封鎖名單上。／N 則因為當時客戶在封鎖名單上沒有發／沒有發的是因為當時客戶在封鎖名單上；…／另有 N 則因為當時客戶在封鎖名單上沒有發。 | `S/pages/trace/model.ts` `blockedRow`、`messageRow`。步驟、流程圖、發送紀錄表、進階資訊有時間在旁邊，不變。變紅：`WU/trace/blocked-summary.test.ts`（39、41、45、46、58）、`WU/integration/suppression-scenario.test.ts`（59～64）；換新句：同檔 82、`suppression-flow.test.tsx`（396） |
| A12-2 | 同上 | 有行銷訊息沒發，送出的都是交易通知 | 客戶在封鎖名單上，行銷訊息不會發給他；「X」是交易通知，已於…送出。 | 沒有發的是因為當時客戶在封鎖名單上；「X」是交易通知，已於…送出。 | 同上。變紅：`suppression-flow.test.tsx`（402；395 不受影響）、`suppression-scenario.test.ts`（64） |
| A12-3 | 同上 | 一筆紀錄都沒有，寫「查不到發送結果。」時 | 另有 1 則的結果沒有載入到…／另有 1 則查不到發送紀錄… | 開頭改「有 1 則…」（接在其他句子後面的「另有」不變） | 同上 `messageRow`。變紅：`blocked-summary.test.ts` 最後一條（76）；`load-earlier.test.tsx`（45、52）接在別句後面，不受影響 |
| A12-4 | 同上 | 紀錄不齊，而手上的都沒送出 | 沒有送出。因為…，N 則訊息已取消、沒有送出。／沒有。發送失敗，結果記在下方的訊息發送紀錄。／沒有。有 N 則訊息未發送，原因見下方的訊息發送紀錄。 | 取消：**已知 N 則沒有送出。**因為旅程被停止（客戶中途結束），已經取消。兩種原因都有：**已知 N 則沒有送出。**已經取消（旅程被停止 a 則、客戶中途結束 b 則）。沒有原因：**已知 N 則沒有送出。**已經取消。／失敗：**已知 N 則發送失敗。**結果記在下方的訊息發送紀錄。／略過：**已知 N 則沒有發。**原因見下方的訊息發送紀錄。 | 同上。「紀錄不齊」＝`unseenCount` 大於 0；後面照舊接「另有…」的補句；紀錄齊全時原句不變（`WA/trace-cancelled-fix/`、`WA/backlog-ui-fix/trace-cancelled.test.tsx` 不受影響）。`blocked-summary.test.ts` 補四種 |
| A13-3 | 旅程進度：找不到這筆進度 | 有 `request_id` | 錯誤代碼 … | 請求編號 … | `S/pages/TracePage.tsx`（106）。只有測試名稱寫到舊字：`WA/trace-page/trace-page.test.tsx`（361）、`WA/trace-plain-rewrite/advanced-states.test.tsx`（123） |
| A12-5 | 旅程進度：發送步驟 | 這一步沒有紀錄，而且可能在更早的紀錄裡：還有下一頁，而且這一步的 `entered_at` 沒有比手上最舊一筆的 `attempted_at` 晚（手上一筆都沒有也算） | 這一步查不到訊息的發送紀錄，無法確認訊息有沒有送出。 | 這一步的發送紀錄還沒有載入到。請在下方的「訊息發送紀錄」載入更早紀錄，才知道有沒有送出。（其他沒有紀錄的步驟：可能是還沒有結果，原句不變） | `model.ts`：把沒有紀錄的發送步驟分成「可能在更早的紀錄裡」「其他」兩個數字，步驟、摘要卡（A12-6）、紀錄區（A12-7）都用它。變紅：`WU/trace/load-earlier.test.tsx`（27 的計數；47、53 的期望值）、`suppression-scenario.test.ts`（80，有下一頁的那幾種）；補測試：有下一頁、但這一步比手上最舊一筆晚 |
| A12-6 | 旅程進度：摘要卡、紀錄區 | 有步驟沒有紀錄（載入失敗後按鈕會變成「重試」，`403` 沒有按鈕，所以不寫按鈕名稱） | 另有 N 則的結果沒有載入到，請在下方按「載入更早紀錄」查看。／另有 N 則查不到發送紀錄，無法確認有沒有送出。／按「載入更早紀錄」查看。 | 摘要卡分開算：可能在更早的紀錄裡的「另有 N 則的結果沒有載入到，請在下方的「訊息發送紀錄」載入更早紀錄。」；其他的「另有 N 則查不到發送紀錄，無法確認有沒有送出。」（原句）。兩種都有就兩句都寫，照這個順序；A12-3 的「有」只換第一句。紀錄區：載入更早紀錄之後才看得到。（按鈕名稱照舊） | `model.ts` `unseenNote`、`Deliveries.tsx`。變紅：`blocked-summary.test.ts`（37）；38 與 `load-earlier.test.tsx`（45、52、58）、`suppression-flow.test.tsx`（395）不受影響；補測試：兩種都有、只有後一種但有下一頁 |
| A12-7 | 旅程進度：訊息發送紀錄 | 一筆都沒載入到、沒有下一頁、旅程還在進行，但有步驟已經排入發送、沒有紀錄 | 還沒有發出任何訊息。客戶走到「發送訊息」步驟時，這裡會出現每一則訊息和結果。 | 這裡沒有載入到發送紀錄。有沒有發送，看上方「走過的步驟」。（既有的那一句） | `Deliveries.tsx`，用 A12-5 的數字判斷，跟摘要卡才不會打架。旅程已經結束的照舊寫「查不到…請聯絡技術人員確認」。`WA/trace-page/trace-page.test.tsx`（263）、`WA/trace-plain-rewrite/timeline.test.tsx`（160）是真的沒走到，不受影響 |
| V-6-1 | 旅程進度：摘要卡 | 數字跟單位被拆到兩行 | 「另有 1／則」 | 數字和單位一定在同一行 | `S/pages/trace/Summary.tsx` 把 `r.strong`、`r.rest` 裡符合 `/\d[\d,]* (?:則\|筆\|人)/` 的片段包 `<span className="nw">`；`model.ts` 回傳的字串不變。DOM 測試比對的是合併後的文字，不受影響 |

## 2. 要改（後端）

`api/src/main/java/com/cdp/journey/JourneyDependencyCheck.java`：條件用到事件的屬性（`trigger.properties.*`），但旅程沒有任何進入事件可以比對時，現在寫「…尚未啟用或已停用，請管理員到欄位管理啟用。」，還會帶出代碼。

| 情況（跟 A1-1～3 同一套判斷） | 新訊息 |
|---|---|
| 沒有事件入口，有受眾入口 | 條件用到事件的屬性，但這個旅程用受眾進入，沒有事件可以比對。請改選客戶資料的欄位，或移除這個條件。 |
| 其他沒有事件可以比對的（事件入口還沒選事件、還沒有入口） | 條件用到事件的屬性，但還沒選進入旅程的事件。請先選事件。 |
| 至少一個入口選了事件，但事件沒有這個屬性 | 原訊息不變 |

契約已經補好：`docs/contracts/journeys.md` §4.2（PR #484）。錯誤碼、`field`、`rule` 都不變，前端不受影響、不用等。

## 3. 照現況（已寫回規格或設計稿）

| 編號 | 結論 |
|---|---|
| A7 試算 | 「另有 N 項條件還沒填完，沒有算進去。」「條件太多，請直接用下方樣本試算。」照現況 |
| A10 離開再回來 | 不另外提醒：上傳紀錄查得到，重傳只多一批紀錄，已封鎖的人不受影響 |
| A11 查不到剩幾筆 | `BatchDialog` 停在「不確定」，可以再查；契約沒有刪除紀錄，幾乎不會遇到 |
| A14 `NOT_SENT` | 「這次沒有開始製作。可以再按一次。」照現況 |
| B1 | 768、1024 右欄主按鈕最寬 420px 靠左是規格原本就定的。四個自訂的樣子（換版重讀時舊條件句變淡、「上次勾了…」放在條件句下方、「⋯」裡的「匯出過的名單」用次要按鈕、提示區塊的間距）照現況 |
| B2 | 欄位很多時在 375 要捲動才看到帳號清單：放出去之前本來就要看得到有哪些欄位。超過 6 欄只寫聯絡方式加「另外 N 個欄位」、30 天以上只寫天數、跨年才寫年份，照現況 |
| B3 | 手動拖過的版面只把被蓋住的卡往下移；唯讀圖 5 組以上的連線外伸 8px；軌跡頁高卡片只有要寫次數或原因時才多一列，照現況 |
| B4 | `.hold-dlg`、`.hold-intro`、`table.hold-done td.r` 不折行、`.jp-used` 上方間距、`.sup-done.warn`、`.hold-big.long` 照現況，已補進設計稿的 css。設計稿「再放行一次」已補說明欄 |
| C audience-builder-ui | 1～7、9～11、13、16 照現況 |
| C canvas-dictionary-ui | 2、4、5 照現況（被 A1、A7 改到的句子以第 1 節為準） |
| C canvas-card-ui | 1（高度被 B3-1 改到的部分除外）、2、5、9、10 照現況 |
| C canvas-audience-ui | 2～5、7、9、10 照現況（審核頁的「指定的受眾」被 A5 取代；畫布、進階資訊仍用） |
| C entry-hold-ui | 1、3～6、9～14、16 照現況（2、7 與 9 的恢復句被 A8 改到） |
| C suppression-list-ui | 1、2、4～11 照現況（查結果相關被 A10、A11 改到）；3、12 是實作說明，不需結論 |
| C canvas-message-type-ui | 1、2、4、6～8、10～13 照現況（1、2 的句子被 A12 改到的以第 1 節為準） |
| C export-records-ui | 2～6 照現況（2 的焦點寫進通則） |
| C export-create-ui | 1、3～5 照現況；`export-create-ui-cases.md` 標〔新〕的句子全部照現況（被 A14 改到的除外） |
| C `suppression-ui.review.md` | 退訂說明拆成兩點、「這次沒有解除。」照現況，程式已經是這樣 |

## 4. 已處理

| 編號 | 說明 |
|---|---|
| A3 | 審核頁「誰會進入」的句子已經有：「做了「X」的客戶。」＋「只限（不含）受眾「Y」（第 N 版）。」＋「還要符合 N 項條件。」（canvas-audience-ui 1），照現況；兩個入口怎麼分開見 V-2 |
| B5 | 條件句、人數、樣本、待處理數、封鎖、匯出的元件，各設計單已經寫進 MASTER.md；這次補上「結果不明」那一塊、`.sup-done`（含 `.warn`）、`.sup-say`、`.ex-notice`、`.ex-trouble`、`.ex-src.stale` |
| D | `audience-surge.md` 的跟進單名與取消說明三句，前面的單已經改好；設計稿的「已處理」清單也是契約的句子。`export.md` 的 `AUDIENCE_NOT_FOUND` 這次改成整頁「這個受眾已經被刪除」 |
| C export-records-ui 1 | 勾選頁已經合併，「再匯出一次」「再做一次」走得通 |
| C canvas-audience-ui 6、8；entry-hold-ui 8、15；canvas-message-type-ui 3、5、9；export-records-ui 7；export-create-ui 2；canvas-card-ui 8；canvas-dictionary-ui 3 | 併入 A2、A1、B4、A13、A12、A12、A12、A13、B1、B3、A15 |
| V-5 | 條件列說明的間距：上線的畫面本來就是 4px，只有設計稿是 18px。設計稿已改成上線的結構，前端不用改 |
| A7-1 | `journey-builder/index.html` 的數字錯誤句還是舊句，那一行含已定案的編號，不動；以 `journey-builder.md`「數字驗證錯誤」與 `jc-notes` 為準 |

不需要結論（請求 qa、環境或實作說明）：audience-builder-ui 8、15；canvas-dictionary-ui 1、8、9；canvas-card-ui 3、4、6、11；canvas-audience-ui 11；canvas-message-type-ui 14。其中要目視的已經在 uat 清單。

## 5. 以後再說（進 backlog）

| 編號 | 內容 | 理由 |
|---|---|---|
| L-1 | A8：送出加上查結果最長約 60 秒不能關對話框 | 中途關掉會失去這次的結果；要改得先決定等多久，屬於行為調整，不是文案。實際上要同時遇到兩次逾時才會這麼久 |
| L-2 | audience-builder-ui 12：「1,5」讀成 15 | 白話句會照實寫出 15，看得到；要改數字的接受規則與測試 |
| L-3 | audience-builder-ui 12：停用事件的屬性在「只算某些事件」還能新選 | 存檔時後端會擋，不會存錯 |
| L-4 | audience-builder-ui 14、17：換比較再換回仍顯示未儲存、點選順序改變會產生新版本 | 不影響結果，只多一次提醒或一個版本 |
| L-5 | canvas-dictionary-ui 6、7：沒有登記的欄位清空後再填，數字可能存成文字 | 只有 API 建立的舊草稿會遇到，要先保留原本的型別 |
| L-6 | canvas-card-ui 7：一般往右的長線可能從高卡片後面穿過 | 原有的走線方式，要換排線規則 |
| L-7 | 其他只看狀態碼 `403` 就說是角色的地方：`S/pages/review/model.ts`、`DeleteDialog.tsx`（v0.3.0 的發佈、停止、刪除）。匯出勾選頁的兩處由 PR #481 改 | v0.3.0 的畫面，不在這張範圍，要改時照 U-4 |
| L-8 | 其他按下後自己消失的按鈕，焦點還會掉到頁首（#471）：完成提示的「關閉」、「誰做過什麼」的「重試」、下載提示的「再試一次」「再看一次」、出件區按鈕因背景讀取逾時消失；等待放行、封鎖名單更新後消失的那一列；欄位管理的「啟用」「不使用」；受眾的「不篩選了」「加入這一組」 | 分散在很多頁，另開一張一起做；放哪裡已經定在 `MASTER.md`「焦點放哪裡」 |
| L-9 | 旅程的送審、核准、退回、停止、刪除，欄位、事件、受眾的儲存與刪除：斷線、`5xx` 後仍寫「操作失敗，請稍後再試。」「沒有儲存成功…」，沒有說不確定 | 有版本號、狀態或名稱不能重複擋著，重送不會多做一次；多半是 v0.3.0 起的畫面，要改時照「結果不明」一起定 |
