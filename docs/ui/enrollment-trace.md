# UI：旅程進度（軌跡）頁（UI-01；plain-ux-ui 白話改版，#158）
- 設計稿：改版 `docs/ui/enrollment-trace/plain.html`（前後對照、術語對照表、時間規則、15 個畫面狀態）；v0.1.0 原稿 `index.html` 保留作「改版前」，登入與查詢畫面仍以它為準
- 設計 token：`web/src/styles/tokens.css`；設計系統 `docs/ui/design-system/customer-journey-platform/MASTER.md`
- 契約：`docs/contracts/journey-engine.md` §1.2、§4、§5（欄位以此為準）。遮罩 D-014／D-021、時區 D-016、語氣 D-017；外框與導覽見 `journey-platform.md`
- 問題：使用者未來是行銷、業務，現況畫面（Enrollment〔畫面改稱「旅程進度」，D-079〕、StartNode、WaitDelayNode、P3D、UTC 字串、兩串 ID）要教育訓練才看得懂
## 方案（建議 A）
| 方案 | 內容 | 評估 |
|---|---|---|
| A（D-081 定案） | 首屏三問摘要＋白話步驟時間軸＋訊息紀錄；ID、技術名、UTC、判斷值全收進「進階資訊」（預設收合） | 不改 API；前端組句與術語表；風險低 |
| B | 分頁：進度／訊息紀錄／進階 | 看全貌要多點幾次，客服排查變慢；不建議 |
| C | 只換詞，版型不動 | 最省，但首屏沒回答「接下來」「為什麼沒收到」；可當 A 的第一步 |
## 畫面（詳情，由上而下）
1. 麵包屑（客戶／姓名或遮罩／旅程進度）、h1「『旅程名』旅程的進度」、副標「客戶：…・加入時間」、狀態徽章、重新整理＋「今天 10:00 更新」
2. 摘要卡（`role="status"`，左側色條＝狀態色）：「這位客戶現在在哪？」「接下來會發生什麼？」「訊息有送出嗎？」，答案粗體一句＋補充一句，不用術語
3. 走過的步驟：垂直時間軸，每步＝圖示＋白話標題＋狀態字（已完成、目前在這裡、接下來、發生問題、已中止）＋一句說明＋時間；「接下來」來自該 Enrollment 綁定版本的旅程定義，取不到就不顯示（降級，仍可用）（backlog-ui-spec 修改：加「已取消」——被取消的發送步驟；「已中止」class 由 skip 改 stopped，見 `backlog-ui.md`）
4. 訊息發送紀錄：時間、哪一步、管道、結果；無資料時說明何時會出現
5. 進階資訊（`details`）：進度編號（可複製）、客戶 ID、旅程 ID、版本、技術名稱、UTC 原值、`as_of`、判斷值、系統原因文字、觸發事件、遮罩欄位（backlog-ui-spec 修改：發送步驟加「發送結果」「取消原因」「取消時間」）
清單頁：改稱「旅程進度」，欄位＝客戶、旅程、狀態、目前在哪一步、下一步；ID 不當欄位，查詢框標「客戶 ID 或進度編號」。
## 摘要組句（前端由 `status`、`wake_condition`、`trace`、`delivery_history`、旅程定義組出）
| 情況 | 在哪 ／ 接下來 ／ 訊息 |
|---|---|
| WAITING TIMER | 在「X」，已等 N／預計 `wake_at` 之後自動繼續，下一步是「Y」／還沒走到發送（有已送出的就寫哪一則） |
| 走完＋有 PENDING 發送 | 旅程已走完／不會再有新步驟，N 則訊息排隊／還沒有送達，超過 10 分鐘請聯絡技術人員 |
| 走完＋SENT | 旅程已走完／沒有後續／「X」已於時間送出 |
| FAILED | 停在「X」因為發生錯誤／不會自動繼續，請勿重複操作／失敗原因＋「複製診斷資訊」 |
| ABORTED | 進度已中止／不會再有任何步驟（旅程停止時間）／沒有，之後也不會 |
| ACTIVE／PENDING | 處理中，通常幾秒內到下一步（不顯示時間） |
| WAITING EVENT／SIGNAL（v0.3.0） | 在等客戶做「X」／最晚 `timeout_at` 之後改走「沒等到」 |
步驟標題由節點型別組：EventSourceNode＝「＜節點名＞，進入旅程」、WaitDelayNode＝「等 3 天」（ISO 期間轉中文）、SendMessageNode＝「發送訊息：＜節點名＞」、EndNode＝「旅程結束」、StartNode 不顯示；`node_name` 為 null 才退回型別白話名（「發送訊息」）。完整對照（狀態、發送結果、略過原因、出口、欄位名、v0.3.0 節點）見 `plain.html#glossary`。時間規則見 `plain.html#time`。
## 從受眾進入、受眾條件（audience-surge-ui 增補，v0.5.0；畫面 `docs/ui/audience/index.html` 的 `jc-validate`；契約 `journeys.md` §4.2 第 7 點）
| 步驟 | 標題／說明 | 取不到資料時 |
|---|---|---|
| `AudienceSourceNode`（圖示 `target`） | 「進入受眾『X』，進入旅程」／「平台檢查時發現他開始符合這個受眾（第 N 版）。」；N＝第一筆 `evaluated.segment_version`，X＝這個版本 `JourneyVersion.audiences` 裡同 `segment_id` 的 `name` | 定義或名稱取不到：標題「＜節點名＞，進入旅程」、說明不寫受眾名稱；節點名也沒有：「符合受眾條件，進入旅程」 |
| `ConditionNode` 有 `segment_memberships` | 「判斷時他在『X』裡、不在『Y』裡。整個條件的結果是走『否』。」；先列判斷再寫走向，受眾不是唯一的原因，不寫成因果 | 名稱取不到：「判斷時他在條件指定的受眾裡。」 |
| 進階資訊 | 觸發來源「受眾」（`source_type` = `AUDIENCE`）、觸發事件「進入受眾」（`audience_entered`）、檢查時間（`occurred_at`）、受眾名稱與版本 | 不顯示受眾 ID（D-080）；`properties` 為空就不列 |

時間用這一步的 `entered_at`。等管理員放行後才進入的客戶，`entered_at` 會晚於檢查時間；兩個時間都在進階資訊，主畫面不另外說明（API 沒有標記是不是放行的）。摘要卡、清單頁不變。
## 狀態與互動
- 載入：骨架（摘要卡預留三列高度）；404：「找不到這筆進度」＋錯誤代碼＋回客戶搜尋；5xx 同列表錯誤；定義取不到：警示條＋重試，只列已走過的步驟；遮罩：只有 `masked_paths` 的值標「已遮罩」且不可解除、不可複製
- 重新整理重打同一請求並更新「更新於」；進階資訊用原生 `details`；「複製診斷資訊」只含進度編號、時間、`request_id`，不含個資；沒有寫入操作（D-005）
- 登入、查詢驗證與錯誤文案沿用 v0.1.0（`index.html`）
## 麵包屑（全站，frontend 照做）
- 結構：`nav[aria-label=麵包屑] > ol > li`；最後一段是目前頁，純文字、`aria-current="page"`；前面各段是連結。`ol` 與 `li` 都用 flex、`align-items: center`，`li` 最小高 32px（< 640px 為 44px），`ol` 行高 1.4，換行時橫向 gap `--space-2`、縱向 0
- 分隔符用 `li + li::before { content: "/" / "" }`（替代文字為空，讀屏不唸；不支援的瀏覽器退回 `"/"`），不寫進 DOM；連結、分隔符、目前頁共用同一條垂直中線。舊寫法錯位原因：連結 `inline-flex; min-height` 比純文字 `li` 高，沒有統一對齊
## 窄螢幕與無障礙
- < 640px：摘要卡單欄（圖示縮為 32px）、表格轉卡片（`data-l` 欄名）、按鈕與輸入 >= 44px、`dl` 單欄；500px、375px 已用 iframe 驗證無橫向捲動
- 狀態一律文字＋顏色＋圖示；時間軸 `<ol>`、目前步驟 `aria-current="step"`；摘要 `role="status"`；對比 >= 4.5:1；進階資訊 summary 可鍵盤操作；h1 在換頁後取得焦點；尊重 reduced-motion
## 自行決定
| 項目 | 決定 |
|---|---|
| 首屏版型 | 三問摘要卡，不用儀表板或圖表；答案用 `--text-lg` 加粗 |
| 時間 | 本地時間＋「今天／昨天／明天」＋相對時間；移除「同時顯示 UTC」勾選，UTC 在進階資訊（仍滿足 D-016） |
| ID | 主要區不顯示；網址仍含 ID；進階資訊可複製（D-080） |
| 原因文字 | `decision_reason` 含 ISO UTC，主畫面不用，改前端依節點型別組白話句；進階資訊顯示原文，並以正規式把 ISO 時間轉本地 |
| 管道名 | `MOCK` 顯示「測試管道（不會真的送出）」 |
| 圖形軌跡 | 時間軸取代首屏的圖；現有圖形軌跡元件（`journey-platform.md`）改放時間軸下方、預設收合，設計稿未另畫 |
## 待決定與需調查
- 已定案：D-079 全站畫面稱「旅程進度」（API 與欄位名不改）；D-080 主要區不顯示 ID，收進進階資訊；D-081 做方案 A。無待決定
- 需調查（backend／researcher）：事件沒有顯示名稱（契約只有 `event_name`，`node_name` 可用）；`decision_reason` 若改結構化（原因代碼＋參數）可省前端正規式；成效分析 #157 另開
- 派工順序見 `journey-platform.md`「派工順序」
