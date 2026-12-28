# 設計：封鎖名單與訊息類型（suppression-design，v0.5.0；Issue #418）
<!-- J = api/src/main/java/com/cdp、A = api/src/test/java/com/cdp/acceptance、W = web/src、WA = web/tests/acceptance -->
- 契約：`suppression.md`；`journeys.md` §4.4（訊息類型、檢查時點、審核資料）、`journey-engine.md` §2／§4／§5、`auth.md` §2、`fields.md` §4。決策 D-102、D-103、D-109、D-110。DDL 語意 spec 07 §12「V20」。名單匯出與出件區是下一張設計單，這張只留共用的封鎖判斷
- 現況：`DeliveryConsumer.handle` 一個交易內鎖 `delivery_task`、查 `KillSwitch`、`ChannelEffectExecutor.execute`；`SendMessageNode` 一律走 `sent`、`message_type` 恆為 null；客戶寫入唯一入口 `ProfileWriter.upsert`（API 與收件區的 `ProfileUpsertProcessor` 都走它）
## 做法
| # | 決策 | 理由 |
|---|---|---|
| 1 | 不存「已封鎖」旗標，一律查：未解除的封鎖直接指向客戶，或經 `profile_identifier` 對到客戶。唯一一份 SQL 在 `J/suppression/SuppressionSql`：`suppressedProfileIds() → String`（輸出 `profile_id` 集合的子查詢）；`Suppressions.isSuppressed(profileId)`、`isEnrollmentSuppressed(enrollmentId)` 都用它，下一張匯出接 `NOT EXISTS`（`audience.md` 設計做法 #1） | 先記住的識別碼之後歸戶就自動封鎖，API 與收件區都不必另寫程式、也不會漏；判斷只有一份 |
| 2 | 退訂欄位：`J/profile/ProfileAttributeHook.afterAttributesChanged(profileId, before, after)`，由 `ProfileWriter.upsert` 在同一交易呼叫，`J/suppression/OptOutFieldHook` 實作；比對、預覽、補入共用一段 SQL 判斷式。指定時先用 `FieldStore.lockById` 鎖欄位列，再檢查與寫入；完整鎖法與順序見 spec 07「V20」。改型別的檢查放在 `FieldService.requireTypeChangeable` 第一行（`FieldStore` 加查詢方法，`J/field` 不依賴 `J/suppression`） | 掛在唯一寫入口；`J/profile` 不反過來依賴 `J/suppression`；兩種語言各寫一份比對會漂移；沒有客戶寫入鎖，指定的當下正在寫入的客戶會漏；沒有欄位列鎖，指定與改型別（或停用）會同時通過 |
| 3 | 檢查兩次。走到節點：`DataRequirements` 加 `needsSuppression`（只有行銷節點要），`DefaultEnrollmentAdvancer` 先查好放進 `NodeContext.suppressed`，`SendMessageNode` 回 `skipped`＋`Effect.RecordSkippedMessage`；沒接 `skipped` 時推進器改走 `sent` 的目標。送出前：`DeliveryConsumer` 在 `KillSwitch` 之後、`execute` 之前查一次，擋下就寫 `SKIPPED`／`SUPPRESSED`＋`appendDeliveryHistory` | 前者讓旅程走對的路；後者才是保證（排隊、重試期間可能被封鎖）。節點維持純函式（`ArchitectureTest`） |
| 4 | 送出前的查詢是獨立一句 SQL（`READ COMMITTED`，看得到先前已提交的封鎖）；不鎖封鎖列 | 契約只保證「封鎖成功之後才檢查的不送」；為了多擋同一瞬間的一則去鎖名單，會拖慢全部發送 |
| 5 | 略過紀錄由 `JdbcStateStore.save` 同一交易寫進 `delivery_task`，不進 outbox | 沒有對外動作，不必繞 MQ；進度與紀錄不會只成功一半 |
| 6 | 訊息類型：`SendMessageNode.config.message_type` → `Effect.SendMessage.messageType` → outbox payload → `delivery_task`；`JourneyGraphValidator` 與 `SendMessageNode.validate` 都檢查值。缺鍵一律當行銷；V20 清掉既有節點裡的同名鍵 | 以前不檢查這個鍵，不清掉就可能有「已上線卻是交易通知」的旅程，違反 D-103 |
| 7 | 審核資料：`J/journey/TransactionalNodes.list(definition, baseDefinition)`，送審、金鑰建立版本時寫進 `journey_review.transactional_nodes`，`validate` 即時算 | 草稿核准後就清掉，要留在審核紀錄才查得到；沿用的節點換了範本等於換了內容，也要提醒 |
| 8 | 上傳：前端在瀏覽器解析檔案，API 收 JSON（≤ 50,000 個），一個交易以陣列參數批次插入 | 不收檔案就沒有檔案解析與暫存的風險；不加套件 |
## 業務規則與術語：`rules.md` 新增「封鎖名單」9 條、「訊息類型」6 條，「受眾」#7 補一句；`glossary.md` 加 6 個術語；`README.md` 核心規則加 3 行
## 設定：不加新變數（退訂欄位的計算逾時沿用 `CDP_AUDIENCE_QUERY_TIMEOUT`；筆數上限寫死在程式）
## 威脅與對策
| 資產 | 威脅 | 對策 |
|---|---|---|
| 客戶不收行銷的意願 | 編輯者把促銷標成交易通知來繞過 | 預設行銷；每次發佈都要另一位管理員核准，畫面列出每個交易通知節點、標出新標與換內容的；審核紀錄留下清單 |
| 同上 | 編輯者解除封鎖；以大量解除掩蓋 | 解除只有 `ADMIN`；必填原因，逐筆留操作者與時間，不能改、不能刪 |
| 同上 | 封鎖後訊息仍從佇列、重試送出；查詢失敗被當成沒封鎖 | 送出前再查，重試重查；查詢出錯不送 |
| 名單裡的識別碼（個資，含非客戶） | 檢視者看名單取得 email、電話；錯誤訊息與 log 外洩 | 依既有遮罩規則（`journey-engine.md` §4.4），本功能不另開原值出口；內建預設全遮，環境把 `email`、`phone` 列進 `CDP_TRACE_PLAIN_KEYS` 時跟客戶頁一樣是明文；`invalid_rows`、錯誤與 log 不含輸入值，log 只記批次 ID 與筆數 |
| 名單正確性 | 誤傳名單、指定錯退訂值，大量封鎖 | 上傳與指定前先預覽人數；指定退訂欄位只有 `ADMIN`；復原見 D-109 |
| 服務可用性 | 超大名單、指定欄位掃全部客戶 | 每次 50,000 個；規則最多 10 條；計算逾時就整筆不生效 |
## 受影響的既有驗收測試（已 grep `message_type`、`SendMessage`、`skipped`、`transactional`、`profiles/{id}`、導覽項目）
| 測試檔 | 跟新契約哪裡矛盾 | 交給哪張單改寫 |
|---|---|---|
| `A/delivery/DeliveryPipelineAcceptanceTest.java`（約 293 行）、`A/stop-cancel-record-api/StopRecordAcceptanceTest.java`（約 44、59 行） | 斷言新的發送、取消紀錄 `message_type` 為 null；改為 `MARKETING` | suppression-send-api |
| `WA/shell/shell.test.tsx`（導覽項目完全相等的兩處：約 33–36、96 行） | 導覽多一項封鎖名單 | suppression-list-ui |
| 客戶頁、欄位管理頁的假後端：`WA/journey-customer-ui/{customer-page,customer-search,narrow-a11y}`、`WA/ux-fix-customer-pages`、`WA/ux-polish-web`、`WA/ui-polish-fix/field-codes`、`WA/trace-plain-list`、`WA/field-registry-ui/fixtures.tsx` | 沒有新端點；補 `GET /profiles/{id}/suppression`、`/suppression-rules`，其他斷言不放寬。開單時實跑確認要改哪幾個 | suppression-list-ui |
| 不矛盾：`A/query/EnrollmentQueryAcceptanceTest`（自己塞的舊列）、`WA/plain-copy-glossary`、`WA/trace-plain-rewrite/timeline`（只列舊原因）；`A/user-auth-api/RoleMatrixAcceptanceTest` 只需加列。單元測試 `NodesTest`、`BranchNodesTest`、`JdbcStateStoreEffectTypeTest`、`JourneyReviewServiceTest` 等由 worker 改 | — | — |
## 檔案分工與派工順序（驗收目錄 = `A/<task_id>/` 或 `WA/<task_id>/`；同時跑 Docker 驗收的單不超過 2 張）
| task_id（負責） | 負責檔案 | 驗收重點 | 相依／平行／重疊 |
|---|---|---|---|
| suppression-ui（designer） | `docs/ui/suppression.md`、`docs/ui/suppression/` | 封鎖名單頁（清單、篩選、上傳紀錄）；上傳（選檔、選欄、預覽、結果與格式錯的列）；解除（同一人的全部、原因、還有別筆）；客戶頁的標記、狀態與歷史；欄位管理的退訂欄位指定與移除；發送節點類型與卡片標示；送審、核准、審核頁的交易通知提示；旅程進度與發送紀錄的略過原因；每頁三種角色、空、錯誤 | 本單合併後；與後端平行 |
| suppression-core-api（backend） | `V20__suppression.sql`、`J/suppression/**`、`J/persistence/JdbcSuppression*`、`J/profile/{ProfileWriter,ProfileAttributeHook}`、`J/field/**`＋`J/persistence/JdbcFieldStore`（只加退訂欄位的型別檢查）、`J/security/SecurityConfig`、`J/common/web/ErrorCode`、`.coverage-exempt` | `suppression.md` 全部：三種來源；先上傳、後經 `PUT /profiles` 與收件區歸戶都變成被封鎖；退訂欄位的轉變、補入、並行不漏、解除後重送（D-110）、重新指定；指定與改型別同時發生不會兩邊都通過；同時是退訂欄位又被受眾、旅程使用時只回退訂那一句，移除指定後回到受眾與旅程的判斷；`q` 照契約 §3 的例子逐列驗；角色；解除（超過 100 筆也一次解完、`SUPPRESSION_CHANGED` 時一筆不動）；遮罩；V20 清鍵 | field-type-lock-api 合併後（同改 `J/field/**`）；與 advance-retry-fix 不重疊，可平行 |
| suppression-send-api（backend） | `J/delivery/**`、`J/engine/model/SkipReason`、`J/engine/node/**`、`J/engine/runtime/DefaultEnrollmentAdvancer`、`J/engine/EffectExecutor`、`J/persistence/{JdbcStateStore,JdbcOutboxStore,JdbcDeliveryTaskStore,JdbcJourneyReviewStore}`、`J/journey/**`、`J/query/PiiMasker`（兩個引擎鍵） | `journeys.md` §4.4 全部：行銷被擋、交易通知照發；排入後才封鎖不送（驗收用停住 relay 或把 `available_at` 往後製造）；`skipped` 有接與沒接；停止優先；推進器查封鎖遇暫時性錯誤要往外丟、下一輪再試（比照受眾判斷的 `judging` 區段與 advance-retry-fix 的錯誤分類；區段外的例外會讓進度直接 `FAILED`）；升級前的 payload 當行銷；`change` 三種值；金鑰建立也留清單 | suppression-core-api、advance-retry-fix 都合併後（後者同改 `DefaultEnrollmentAdvancer`、`JdbcStateStore`、`J/journey`） |
| suppression-list-ui（frontend） | `W/pages/suppressions/**`、`W/pages/CustomerPage.tsx`、`W/pages/fields/**`、`W/{App.tsx,router.ts}`、`W/components/**`、`W/api/{types,client}.ts`、`W/styles/app.css` | 名單頁、上傳、解除、客戶頁、退訂欄位；一次加好本設計全部型別與 client | suppression-ui、entry-hold-ui 合併後（同改 `App.tsx`、`router.ts`、`components/**`、`api/**`、`app.css`）；契約 mock，與後端平行 |
| canvas-message-type-ui（frontend） | `W/canvas/**`、`W/plain/**`、`W/graph/**`、`W/pages/{review,trace}/**`、`W/pages/JourneyEditorPage.tsx`、`W/styles/app.css` | 發送節點類型、送審與審核頁提示（`SubmitDialog` 目前拿不到驗證結果，由 `JourneyEditorPage` 傳入 `transactional_nodes`）、略過原因文字、沒接 `skipped` 的走過連線 | suppression-list-ui、canvas-audience-ui 合併後（後者同改這些目錄） |
| suppression-integration（frontend＋qa 寫測試） | `WA/integration/suppression-integration/`、`A/suppression-integration/` | 布告欄驗收條件 4（匯出部分留給下一張）：上傳不認得的 email → 收件區送進該客戶 → 行銷 `SKIPPED`、交易通知 `SENT`；編輯者解除 `403`、管理員解除後收得到 | 以上全部 |
| 名單匯出設計單（architect） | 由 manager 開單 | D-104、D-105；重用 `SuppressionSql` 與 `memberSql`；migration 從 V21 起 | suppression-core-api 合併後開始最省 |
## 自行決定（可逆、在範圍內）
| 項目 | 決定 |
|---|---|
| 略過原因、取消紀錄 | 新增 `SUPPRESSED`，`CONSENT` 留給以後的分類別同意；取消的訊息也寫類型。舊紀錄不回填 |
| 多筆封鎖、解除單位 | 每個來源各留一筆，紀錄說得出為什麼；清單最多帶 100 筆，解除以人為單位在伺服器一次做完、不限筆數，用看到的筆數與時間擋掉「看完才新加的」 |
| 退訂值 | 不分大小寫、去空白的文字比對；日期型只能「有值就算」；欄位停用不停止作用；使用中不能改型別 |
| 重新指定退訂欄位；測試發送 | 新規則各自加一筆、跟舊規則分開算（整批解除依規則，數字才對得起來）；測試發送也擋封鎖名單 |
| 名單的 `q` 查什麼 | 查「人」不是查「那個識別碼」：對到客戶就列出他全部的封鎖，跟「怎樣算被封鎖」「解除以人為單位」同一個範圍，不會查 email 說不在名單、其實因電話被封鎖 |
| 誰看得到名單 | 檢視者以上，識別碼依既有遮罩；客戶頁狀態用獨立端點，`ProfileDetail` 不變 |
| 沒接「被略過時」 | 走「送出後」的下一步，不讓既有旅程卡住；節點統計照實計入 `skipped` |
## 待甲方決定／需要調查
- 待決定：無（整批解除依 D-109、解除後重送依 D-110）
- 需調查：無。查名單的耗時（10 萬筆封鎖、10 萬客戶、單則發送前的查詢、指定退訂欄位）併入 `audience-perf-test` 量
## 風險：還不認得的識別碼會一直留著（個資），客戶要求刪除時目前沒有流程 → 個資刪除功能一起處理，本輪不做；退版會讓封鎖失效 → spec 07「V20」down 的前置動作要寫進部署說明；只有 Mock 通道，v0.6.0 接 LINE 時送出前的檢查點不能移動；金鑰建立版本不經審核（D-061），標成交易通知只留紀錄 → 正式環境可用 `CDP_ADMIN_KEY_JOURNEY_CREATE` 關閉
