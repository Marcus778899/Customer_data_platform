# 設計：受眾、欄位管理、受眾接旅程（audience-design，v0.5.0）
- 契約：`docs/contracts/audience.md`、`fields.md`、`journeys.md` §4.2、§4.3；DDL：spec 07 §12 V15～V19；規則：`docs/domain/rules.md`「欄位管理」「受眾」。`J` = `api/src/main/java/com/cdp`、`A` = `api/src/test/java/com/cdp/acceptance`、`WA` = `web/tests/acceptance`
## 做法
| # | 決策 | 理由 |
|---|---|---|
| 1 | 條件樹 → 一段參數化 SQL（`J/audience/AudienceSqlCompiler`），人數、樣本、進出重算、單人判斷、之後的匯出共用 `memberSql(definition, pins, now)`：輸出「`profile_id` 集合」子查詢，單人判斷只多一個 `profile_id = ?`。欄位名、事件名、值全部走綁定參數，運算子由列舉對應固定片段 | 同一份語意不會兩套算法不一致；下一張 suppression-export-design 直接 `AND NOT EXISTS (封鎖名單)` |
| 2 | 編譯前遞迴展開引用的受眾（`pins` 有值用固定版本，沒有用最新）；行為條件一律 `event` 以 `identity->>'profile_id'` 關聯、用 V17 索引。轉型先判斷 `jsonb_typeof`，日期用 `pg_input_is_valid`，壞資料不使查詢失敗 | 契約 §3「型別不符不成立」 |
| 3 | 查詢在唯讀交易設 `SET LOCAL statement_timeout`；試算同時執行數上限（超過排隊、逾時回 `503`） | 大查詢不拖垮事件攝取與推進 |
| 4 | 循環檢查：存檔交易先取受眾專用的 `pg_advisory_xact_lock`，再沿 `depends_on_segments` 走訪 | 兩人同時互相引用也擋得到；存檔頻率低，全域鎖可接受 |
| 5 | 自動登記：`ProfileWriter`、`JdbcEventStore` 寫入成功後把鍵丟進記憶體的有界集合（`J/field/FieldObserver`），背景迴圈批次 upsert 字典；多實例各自寫、重複無害；關機前掉的，下次同鍵資料再補 | 不增加攝取交易的寫入與鎖；字典晚幾秒可接受 |
| 6 | 旅程固定版本在送審交易算好存在審核列，核准原樣複製（V18） | 受眾事後修改不能繞過審核（D-056） |
| 7 | `EventDispatcher.passesEntryFilter` 加受眾判斷；`DefaultEnrollmentAdvancer` 依 `DataRequirements.segmentIds` 先查好放進 `NodeContext.segmentMemberships`，節點維持純函式（`ArchitectureTest` 不變） | 沿用既有擴充點 |
| 8 | 進入觸發：核准交易內以一句 `INSERT … SELECT` 記下已在內的人；背景迴圈每個 watch 集合比對，新進者逐人一交易交給 `JourneyRuntime.start`（V19）。重算失敗記 `scan_failures`、延後再試，不影響其他 watch 。大量進入（D-108）：同一交易內改記等待名單與暫停，放行後走同一條建立路徑；放行要帶管理員看到的人數，變多就 `409` | 中斷重跑不漏不重；不會放行到沒看過的人數；定時重算才抓得到「超過 90 天」這種沒有事件的變化 |
| 9 | #354 由後端修：`JourneyStopSweeper.abort` 照 `terminateBySettings` 補完未離開列，不另加列；前端 `foldStopped` 保留給舊資料。客戶改名（trace-customer-name-fix 遺留）：進度頁改以目前姓名優先，快照只放進階資訊 | 「`exited_at` null = 目前節點」（journey-engine §4.1）恢復成立，節點統計也不再多算一次；列表、客戶頁、進度頁同一人同一名 |
介面（簽名定案；不先提交空骨架，理由見「自行決定」）：`AudienceSqlCompiler.memberSql(Definition, Map<String,Integer> pins, Instant now) → SqlFragment(sql, params)`；`AudienceMembership.isMember(String segmentId, Integer version, Map<String,Integer> pins, String profileId, Instant now) → boolean`；`AudienceQueries.estimate／sample(Definition, pins, now)`；`AudienceVersions.pin(Set<String> segmentIds) → Map<String,Integer>`（含間接）；`FieldDictionary.find(scope, eventName, key) → Optional<FieldDefinition>`；`FieldObserver.observe(scope, eventName, Map<String,Object>)`。
## 業務規則與術語：`rules.md` 新增「欄位管理」「受眾」兩段，收件區補上 D-096、D-097 出處；`glossary.md` 加受眾與欄位管理的詞；`README.md` 三條索引。
## 設定（寫進 `.env.example`；括號為建議值；皆非機密）：`CDP_TIME_ZONE`（平台時區，`Asia/Taipei`；啟動時驗證是有效的 IANA 名稱）、`CDP_FIELD_FLUSH_INTERVAL`（`PT5S`）、`CDP_AUDIENCE_QUERY_TIMEOUT`（試算，`PT10S`）、`CDP_AUDIENCE_QUERY_CONCURRENCY`（4）、`CDP_AUDIENCE_SCAN_INTERVAL`（`PT5M`）、`CDP_AUDIENCE_SCAN_TIMEOUT`（重算，`PT60S`）、`CDP_AUDIENCE_ENTRY_HOLD_THRESHOLD`（單次進入超過就暫停，1000）；既有 `CDP_SCHEDULER_POOL_SIZE` 建議值 5 → 7（多兩個迴圈；`LOOP_COUNT` 維持 3，同 landing 設計）。新變數都有程式預設值，既有 `.env` 不必改就能啟動。
## 威脅與對策
| 資產 | 威脅 | 對策 |
|---|---|---|
| 資料庫、服務可用性 | 用欄位代碼、值做 SQL 注入；很重或很多的試算、欄位代碼爆量 | 做法 #1：全部綁定；運算子列舉對照；做法 #3；深度、葉節點、展開上限；`PENDING` 上限 2,000 |
| 客戶個資 | 看樣本，或反覆改條件看人數猜出某人的值（例：電話等於…） | 樣本依敏感等級遮罩；`RESTRICTED` 只有管理員能用；`PII` 開放編輯者，推測風險由甲方接受（D-106、D-107）；`errors`、log 不含條件的值 |
| 已核准旅程的對象；大量誤發 | 編輯者改受眾繞過審核；匯入讓大量客戶同時進入；非管理員放行 | 做法 #6；D-108 暫停，放行與略過只有 `ADMIN` 並留人與時間 |
| 收件區（#362～#365） | 超大列 OOM、偽造 log、暫存表、連線被竊聽 | V15 CHECK＋單列任何 `Throwable` 只記該列失敗；`landing.md` §1、§5 |
## 受影響的既有驗收測試（`WA/trace-customer-name-fix` 沒有「快照與目前姓名不同」的案例，不矛盾；V15～V19 不影響 schema 驗收（都固定遷移到指定版本））
| 測試檔 | 跟新契約哪裡矛盾 | 交給 |
|---|---|---|
| `A/journey-lifecycle-service/JourneyStopAcceptanceTest.java`（單元 `engine/runtime/JourneyStopSweeperTest`） | 斷言停止後軌跡列數變多；新契約補完原列 | trace-stop-close-api |
| `A/journey-lifecycle-service/DraftValidationAcceptanceTest.java`（單元 `journey/JourneyGraphValidatorTest`） | 條件節點的 `segment` 葉節點、`AudienceSourceNode`、`profile_filter` 斷言被拒 | journey-audience-api |
| 送審前要先有啟用的事件與欄位：`A/` 的 `journey-lifecycle-service/{LifecycleBase,DraftApiAcceptanceTest,ReviewFlowAcceptanceTest}`、`journey-builder-integration/{BuilderBase,VersionCoexistenceAcceptanceTest}`、`journey-delete-api/{DeleteBase,DeletedInvisibleAcceptanceTest}`、`journey-draft-review-scope-api/ScopeBase`、`user-audit-api/JourneyApprovalTraceAcceptanceTest`、`user-auth-api/RoleMatrixAcceptanceTest`、`stop-cancel-record-api/StopCancelBase`、`journey-branch-engine/BranchBase`、`enrollment-reentry-engine/ReentryBase`、`landing-event-import/LandingEventBase`、`landing-e2e/LandingE2eBase` | 字典檢查使未登記的事件送審失敗；只在準備資料處補啟用，斷言不改 | journey-audience-api |
| `WA/event-filter-canvas-ui/{filter-edit,filter-states,filter-card-lock}.test.tsx`、`fixtures.tsx`；`WA/backlog-ui-fix/field-select`；`WA/journey-canvas-ui/editor`、`fixtures`；`WA/condition-compare-ux/{compare-menu,try-it}`；`WA/canvas-zoom-filter-fix/number-compare`；`WA/canvas-wait-summary-fix/wait-summary`；`WA/integration/journey-builder-integration/journey-flow`（單元 `canvas/eventFilter`） | 手動輸入欄位、事件代碼，改為下拉（D-101） | canvas-dictionary-ui |
| `WA/shell/shell.test.tsx`、`helpers.tsx`、`WA/app-shell-fill/app-shell-fill.test.tsx` | 受眾佔位頁與「規劃中」標示 | audience-builder-ui |
## 派工順序與檔案分工（驗收目錄 = `A/<task_id>/` 或 `WA/<task_id>/`；同時跑 Docker 驗收的單 ≤ 2 張；migration 依版號順序合併）
| 批 | task_id（角色） | 負責檔案 | 內容 | 相依 |
|---|---|---|---|---|
| 1 | landing-hardening-api（backend） | `V15__landing_limits.sql`、`J/landing/**`、`J/persistence/JdbcLandingStore`、`examples/landing/**`、`tools/landing/**` | #362（最先做）、#363（範例 `sslmode` 預設 `verify-full`、可由環境變數覆寫；Testcontainers 無 TLS）、#364、#365 | 無 |
| 1 | audience-demo-data（backend） | `tools/demo-seed/**`、`Makefile` demo 段 | 假客戶 300 位：固定亂數種子，屬性（會員等級、生日、城市、註冊日）＋一年內訂單；消費滿 5 萬、超過 90 天沒買、客訴中各有已知人數並印出；事件經收件區以回填送入；補送場景一的事件（#355 的成因） | 無；無驗收目錄（驗證為實跑輸出） |
| 1 | trace-stop-close-api（backend） | `J/engine/runtime/JourneyStopSweeper` | #354 | 無 |
| 1 | field-registry-api（backend） | `V16__field_dictionary.sql`、`J/field/**`、`J/persistence/JdbcFieldStore`、`J/profile/ProfileWriter`、`J/persistence/JdbcEventStore`、`J/security/SecurityConfig`、`J/common/web/**`、`application.yml`、`.env.example`、`.coverage-exempt` | `fields.md` 全部、`GET /settings`；一次加好本設計的角色矩陣、錯誤碼、設定；`used_by_count.audiences` 先回 0，由 audience-core-api 接上 | landing-hardening-api 合併後 |
| 1 | ui-polish-fix（frontend） | `web/src/pages/review/**`、`web/src/pages/trace/**`、`web/src/canvas/Canvas.tsx`、`web/src/styles/app.css` | #351、#356、#361、審核頁按鈕與孤字、做法 #9 | **先有 audience-ui 規格** |
| 2 | audience-core-api（backend） | `V17__audience.sql`、`J/audience/**`、`J/persistence/JdbcAudienceStore`、`J/field/**`（`used_by_count`、`FIELD_IN_USE`） | `audience.md` 全部；`used_by.journeys` 的草稿與旅程由 journey-audience-api 接上 | field-registry-api |
| 2 | field-registry-ui（frontend） | `web/src/pages/fields/**`、`web/src/api/{types,client}.ts`、`web/src/{App.tsx,router.ts}`、`web/src/components/**`（導覽） | 欄位管理頁；一次加好兩份契約的型別與 client、受眾路由 | audience-ui；契約 mock |
| 2 | audience-builder-ui（frontend） | `web/src/pages/audience/**`、`web/src/pages/AudiencePage.tsx`、`web/src/audience/**`（白話說明、條件編輯） | 列表、受眾頁、編輯 | field-registry-ui |
| 3 | journey-audience-api（backend） | `V18__journey_audience_versions.sql`、`J/journey/**`、`J/engine/node/**`、`J/engine/runtime/{EventDispatcher,DefaultEnrollmentAdvancer}`、`J/audience/**`、`tools/demo-seed/**`（送審前先啟用事件） | §4.2 的字典檢查、固定版本、事件限定受眾、中途判斷、送審前人數、`CONTAINS` 數字元素（向量 26～29，前端試算由 canvas-dictionary-ui 同步）；`AudienceSourceNode` 只驗證、送審先擋「尚未支援」 | audience-core-api、audience-demo-data |
| 3 | audience-entry-engine（backend） | `V19__audience_watch.sql`、`J/audience/entry/**`、`J/persistence/JdbcAudienceWatchStore`、`J/journey/{JourneyReviewService,JourneyService,JourneyStopService,JourneyQueryService,JourneyDraftService,JourneyDetail}`、`J/engine/runtime/JourneyStopSweeper`、`.coverage-exempt` | §4.2「進入受眾就觸發」，解除上一張的擋；§4.3 端點、`has_entry_hold`、`cancelled_holds` | journey-audience-api |
| 2 | audience-surge-ui（designer） | `docs/ui/audience-surge.md`、`docs/ui/audience-surge/`、`docs/ui/enrollment-trace.md`、`docs/ui/enrollment-trace/` | 旅程進度的受眾步驟補進 `enrollment-trace.md`（畫面以 audience-ui `jc-validate` 為準）；D-108 畫面：待處理數、暫停清單、放行與略過、旅程頁提示、送審時 `cancelled_holds` 的說明（契約 §4.3） | 本單、audience-ui 合併後 |
| 3 | canvas-dictionary-ui → canvas-audience-ui（frontend，依序） | 兩張都有 `web/src/canvas/**`、`web/src/styles/app.css`；後者另含 `web/src/pages/{review,entry-holds,trace}/**`、`web/src/{plain,graph}/**`、`web/src/pages/{JourneyPage,JourneyListPage}.tsx`、`web/src/components/**`、`web/src/{App.tsx,router.ts}` | 前：事件與欄位全下拉（#355 結案）、768 試算卡欄位（audience-ui `fx-try`）；後：受眾入口、限定受眾、條件節點判斷、送審前人數、旅程頁「用到的受眾」、旅程進度的受眾步驟、D-108 畫面 | 前：audience-ui、field-registry-ui；後：另等 audience-surge-ui；與後端平行（mock） |
| 4 | audience-integration（frontend＋qa 寫測試） | `WA/integration/audience-integration/`、`A/audience-integration/` | 布告欄驗收條件 1～3 端到端，含暫停後放行與略過 | 前面全部 |
| 之後 | suppression-export-design（architect）→ 其實作單 | 由該單定；migration 從 V20 起 | D-102～D-105；重用 `memberSql` | audience-core-api 合併後開始設計最省 |
## 自行決定（可逆、在範圍內）
| 項目 | 決定 |
|---|---|
| 骨架 | 不提交空骨架：純介面須逐檔列進 `.coverage-exempt`（不在本單負責檔案）、`record`／空本體會被覆蓋率檢查算成未測；簽名寫在上面（同 landing 設計做法 #4） |
| 受眾種類、入口、版本、進出重算 | 只做動態受眾；只有「進入」觸發，沒有「離開」觸發；受眾引用受眾看最新；旅程固定版本，改受眾後要重新送審才套用；重算每 5 分鐘；反覆進出抑制預設 1 天、從上次觸發起算（不是從離開起算），抑制期內的進入不補 |
| 字典檢查、條件、人數、樣本、刪除 | 金鑰建立旅程不查字典（D-061 免審，給維運與測試用），畫面走草稿一定查；旅程條件節點不直接放行為條件，先建受眾再引用；生日另加 `ANNIVERSARY_WITHIN_NEXT`；精確計數不抽樣；樣本隨機、附「為什麼符合」的值；月、年換算 30、365 天；使用中（含草稿）不能刪，軟刪除 |
## 待甲方決定／需要調查
- 待決定 1～3 已定案：D-106、D-107、D-108
- 需調查：受眾查詢在 10 萬客戶、100 萬事件下的耗時與 V17 索引建立時間（併入 D-038 壓測，audience-core-api 合併後由 `tools/perf` 量；未量前不承諾 spec 06 的 p99 < 2 秒）
## 風險：D-108 比的是單次重算，匯入拖很久、每次都低於門檻時不會暫停 → landing-hardening-api 在送件指南寫明大批回填一次送完，實測後再評估加累計門檻；大資料量下試算或核准時記名單逾時 → 回 `503`、版本不建立，實測後再決定是否預先彙總；V17 索引在大表建立期間核心未啟動 → 部署窗口執行，時間併入需調查；字典檢查牽動 15 個既有測試檔 → qa「A」只改準備資料
