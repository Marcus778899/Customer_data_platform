# 設計：收件區與 v0.4.0 backlog（landing-design）
<!-- DESIGN-04 方案 A 細化（D-052、D-058、D-059）＋甲方 2026-12-12 範圍。J = api/src/main/java/com/cdp、A = api/src/test/java/com/cdp/acceptance、W = web/src、WA = web/tests/acceptance -->
- 契約：`landing.md`（送件方介面）；`auth.md` §2、§3「改密碼限速」（#155）；`profiles.md` 開頭、journey-engine §3.2（入口關係）；DDL `V12__landing.sql`（本單交付，已以 PostgreSQL 18 實跑權限與 CHECK），語意 spec 07 §12「V12」；規則 `rules.md`「收件區」。現況：入口只有 `EventController` → `EventIngestionService.ingest`（`ProfileWriter.ensureExists` → `EventStore.insertIfAbsent`）→ `EventDispatcher` 輪詢；客戶寫入唯一入口 `ProfileWriter.upsert`（衝突丟 `ApiException`，`@Transactional`）；迴圈 4 個（`EventDispatcher`、`AdvanceLoop`、`JourneyStopSweeper`、`OutboxRelay`）
## 做法
| # | 決策 | 理由 |
|---|---|---|
| 1 | 兩張表＋三個 view＋群組角色 `cdp_landing_sender`（V12）；送件方只有欄位級 `INSERT` 與自己列的 view；不用 RLS，view 以 `session_user` 過濾 | RLS 下 `COPY FROM` 不能用（PG 18 文件）；`session_user` 不受 `SET ROLE` 影響（已實測） |
| 2 | DB 只擋型別、必填、`batch_id` 長度與狀態一致性；內容規則在吸收時檢查並寫回 `REJECTED` | 一列壞資料不讓整個 `COPY` 失敗，送件方逐列看原因（契約 §3） |
| 3 | 新迴圈 `J/landing/LandingImporter`（`@Scheduled(cdp.landing.poll-interval)`，tick 先客戶列後事件列、滿批續做到 `CDP_LOOP_MAX_DRAIN`，同 `EventDispatcher.tick`）；每列一個交易，`FOR UPDATE SKIP LOCKED`（spec 07「V12」取件） | 與既有迴圈同模式，多實例安全；每列獨立，失敗不連坐 |
| 4 | 介面（`J/landing/`，實作單建）：`LandingStore`（`lockNextProfileRow(Instant now)`、`lockNextEventRow(now)`、`completeProfile/completeEvent(long seq, LandingOutcome, Instant)`、`deferEvent(long seq, Instant next)`、`recordProfileFailure/recordEventFailure(long seq, Instant next) → int`（連續失敗次數；計數見 #8）、`deleteExpired(Instant doneBefore, Instant failedBefore, int limit) → int`），實作 `J/persistence/JdbcLandingStore`；`ProfileResolver.owners(List<LandingIdentifier>) → SortedSet<String>`；`ProfileUpsertProcessor.process(ProfileUpsertRow, Instant) → LandingOutcome`；`EventImportProcessor.process(EventImportRow, Instant) → LandingOutcome`（`status = PENDING` 表示繼續等）；`EventIdDeriver.derive(String sourceId, String externalKey)`（契約 §4） | 骨架不先提交：純介面不在 JaCoCo 報告、record 建構子算未覆蓋行，coverage gate 會擋本單；兩張後端單循序，不需先佔檔案 |
| 5 | 客戶列：`IdentifierNormalizer` 正規化 → `owners`：0 位 → `IdGenerator.newId()`；1 位 → 該 ID；≥2 → `CONFLICT`。寫入呼叫 `ProfileWriter.upsert`，包在 `TransactionTemplate`（`PROPAGATION_NESTED`，同 `EventDispatcher` 的 savepoint 做法），`ApiException` 轉成 `VALIDATION_FAILED`／`IDENTIFIER_CONFLICT`；`IDENTIFIER_CONFLICT` 而 `owners` ≤ 1（他人同時建立）→ 重新 `owners` 一次再寫，仍衝突才 `CONFLICT` | 規則只寫一次（`ProfileWriter`）；savepoint 讓狀態回寫與核心寫入同交易 |
| 6 | 事件列：檢查契約 §1 → `derive` → `event` 已有 → `DUPLICATE`；否則 `owners`：0 → `deferEvent(now + RETRY_INTERVAL)`，`now − submitted_at ≥ PROFILE_WAIT` → `PROFILE_NOT_FOUND`；1 → 組 `EventRequest`（`EXTERNAL_SYSTEM`、`source_id`、`identity.profile_id` = 擁有者、`context.trust_level = VERIFIED`）→ `EventValidator.validate(event, submitted_at)`（`identity.identifiers` 欄位路徑改寫成 `identifiers`）→ 落地；≥2 → `CONFLICT` | 同一套驗證；`received_at = submitted_at`，等客戶期間不會變成遲到 |
| 7 | 回填：`EventStore.insertIfAbsent(NormalizedEvent, boolean backfill)`（新多載；原方法 = `false`）；`backfill` 時同一 `INSERT` 寫 `backfill = true`、`dispatched_at = received_at`、`dispatch_outcome = 'BACKFILL'`；`EventDispatcher` 不改 | D-058「回填不觸發旅程」：連喚醒也不做（`EventReactor` 不比對等待起點，舊事件會誤喚醒），比 DESIGN-04 #9 嚴格 |
| 8 | 非預期例外：該列交易回滾，另一交易 `record*Failure(now + RETRY_INTERVAL)`，回傳值達 `MAX_ATTEMPTS` → `PROCESSING_FAILED`＋`log.error`；`PROFILE_NOT_FOUND` 記 `log.warn landing_rejected reason= source_id= batch_id= seq=`（不記識別碼）。**等待與失敗分開計數**：V14 在 `landing.event_import` 加 `failures`（spec 07 §12「V14」）；`deferEvent` = `attempts + 1`、`failures = 0`；`recordEventFailure` = `attempts + 1`、`failures + 1`，回傳 `failures`；客戶列沒有等待，照舊用 `attempts`、不加欄。`LandingImporter` 的判斷不改 | 同 `EventDispatcher.onFailure`；告警不外洩個資；等待只受 `PROFILE_WAIT` 限制，等多久都保有完整的重試次數 |
| 9 | 清理：每個 tick 結尾 `deleteExpired(now − RETENTION, now − FAILED_RETENTION, 1000)` | 不再多一條迴圈 |
| 10 | 送件帳號：`tools/landing/sender-create.sql`、`sender-revoke.sql`、`sender-rotate.sql`（psql `-v sender=…`），密碼由 `gen_random_uuid()` 兩個串接產生、`RAISE NOTICE` 顯示一次；建立時 `CONNECTION LIMIT 5`、`ALTER ROLE … SET statement_timeout = '5min'`；撤銷 = `NOLOGIN`＋`pg_terminate_backend` | 維運操作，不給核心 `CREATEROLE` 以外的權限、不開 API；做法屬待決定 2 |
| 11 | #155：`LoginRateLimiter` 加以 `user_id` 為鍵的改密碼計數（同門檻、同鎖定時間，與登入計數分開），`UserService` 改密碼前檢查、錯誤時計數。#156／#311：`seed.py` 加 `if __name__ == "__main__"`；預設不建也不重新啟用 ADMIN 示範帳號，`make demo-seed WITH_ADMIN=1`（傳 `--with-admin`）才建；`verify.py` 同步 | 照資安 v0.2.0 L-2 修法；沿用既有設定不新增變數；照資安 L-3 修法；uat 需要管理員時明確加旗標 |
| 12 | #270：已由 48c8839 修掉（`ci.yml` 第 76–83 行 AE_TOKEN checkout 在第 118 行 `make ci-setup` 前，且 `persist-credentials: false`；資安 v0.3.0 重點二同判），manager 直接關閉，不開單 | 已查證 |
## 業務規則與術語：`rules.md` 新增「收件區」9 條、「登入限速」加 1 條；`glossary.md` 加 7 個術語；`README.md` 核心規則加 4 行
## 設定（寫進 .env.example，這裡不寫值）
| 變數 | 用途 | 機密 |
|---|---|---|
| `CDP_LANDING_POLL_INTERVAL`、`CDP_LANDING_BATCH_SIZE`、`CDP_LANDING_RETRY_INTERVAL`、`CDP_LANDING_PROFILE_WAIT`、`CDP_LANDING_MAX_ATTEMPTS`；`CDP_LANDING_RETENTION`、`CDP_LANDING_FAILED_RETENTION`；既有 `CDP_SCHEDULER_POOL_SIZE` | 取件間隔（ISO-8601）、每輪續做前列數、事件等客戶的再認間隔與總等待、連續處理失敗上限（不含等客戶）；成功列、失敗列保留期（值依待決定 1）；迴圈變 5 個，建議值改 5 | 否 |
## 威脅與對策
| 資產 | 威脅 | 對策 |
|---|---|---|
| 核心資料、其他送件方的結果 | 送件帳號外洩後讀取或竄改；冒用他人 `source_id`、偷看他人結果 | 只有收件區欄位級 `INSERT`＋自己列的 view（驗收逐項驗 `permission denied`，契約 §5）；`source_id` 由 `session_user` 填、不可指定 |
| 客戶歸戶正確性 | 送件方用別人的識別碼把資料灌進他人客戶 | 送件方本身受信任（代管方開帳號）；識別碼分屬多人即 `CONFLICT`；`source_id` 留在 `event`；撤銷即時生效 |
| 旅程（誤發訊息） | 匯入歷史資料觸發旅程 | `backfill` 完全不派發（#7）；未標的舊事件走既有遲到規則 |
| 服務可用性 | 大量或超大列塞爆收件區、長查詢占連線 | 每帳號連線上限與 `statement_timeout`（#10）；`properties`／`attributes` ≤ 32 KB、識別碼 ≤ 20；事件非回填優先 |
| 收件區個資；改密碼（#155） | 長期留存、錯誤訊息外洩；拿到 session 者暴力猜舊密碼 | 保留期清理（契約 §6）、`errors`／結果 view／log 不含輸入值與識別碼；`auth.md` §3「改密碼限速」 |
## 受影響的既有驗收測試
已 grep `A/` 的 `auth/password`、`dispatch_outcome`、`ck_event`、`pool.size`、`information_schema`；V12 不改 `public` 既有欄位（只加 `event.backfill`、放寬 CHECK），`LoopStartupValidator.LOOP_COUNT` 不改（見自行決定），故 relay／schema 驗收不受影響。V14：已 grep `A/landing-*` 的 `attempts`，無矛盾（`ProfileImportAcceptanceTest` 的 `attempts = 3` 是客戶列，不變）；要改的只有單元測試 `JdbcLandingStoreIntegrationTest.eventRows_nonBackfillFirst_deferAndComplete`（等一次後 `recordEventFailure` 由 2 改為 1），由 landing-retry-api 改。前端候選要等 designer 規格定稿再確認（見派工順序 backlog-ui-fix）
| 測試檔 | 跟新契約哪裡矛盾 | 交給哪張單改寫 |
|---|---|---|
| `A/user-auth-api/LoginRateLimitAcceptanceTest.java` `password_endpoint_does_not_count` | 門檻 3 下連錯 5 次改密碼都斷言 `401`；新契約第 4 次起 `429`（登入仍不受影響的斷言保留） | auth-password-limit-api |
## 檔案分工與派工順序（驗收目錄 = `A/<task_id>/` 或 `WA/<task_id>/`；同時跑 Docker 驗收的單不超過 2 張）
| task_id | 角色 | 負責檔案 | 驗收重點（對應布告欄驗收條件） | 相依／平行 |
|---|---|---|---|---|
| landing-profile-import | backend | `J/landing/**`（除事件處理器與 `EventIdDeriver` 實作）、`J/persistence/JdbcLandingStore`、`V12__landing.sql`（若需修，改成新 V13）、`application.yml`、`src/test/resources/application-test.yml`、`.env.example`、`tools/landing/**` | 條件 1（客戶列幾秒內可查）、2（重送不建新客戶）、3（衝突、格式錯附原因）、5（送件帳號 `permission denied` 逐項、看不到他人列）；清理與 `PROCESSING_FAILED` | 設計合併、待決定 1、2 答覆後開工；與 backlog 各單平行 |
| landing-event-import | backend | `J/landing/` 的 `EventImportProcessor` 實作、`EventIdDeriver` 實作、`J/ingest/EventStore`、`J/persistence/JdbcEventStore`、`J/ingest/NormalizedEvent`（若需） | 條件 2（同 `external_key` → `DUPLICATE`、同 `event_id`）、3、4（回填不建旅程進度、不喚醒）；先到事件後到客戶 → `APPLIED`；等滿 → `PROFILE_NOT_FOUND`；遲到規則；契約 §4 `event_id` 向量 | landing-profile-import 合併後 |
| landing-e2e（整合單；收件區無畫面，不另開前後端整合） | backend | `examples/landing/**`（純 SQL、dbt 專案、Airflow DAG、送件指南 README）、`A/landing-e2e/` 的支援程式由 qa 寫 | 條件 1 端到端：建送件帳號 → 以該帳號 JDBC 執行 `examples/landing/sql/*.sql` 與 Testcontainers 起 dbt-postgres 容器跑 dbt 專案 → `batch_summary` 完成 → 客戶頁 API、軌跡 API 看得到（縮減版場景一觸發）；Airflow DAG 只執行它引用的同一批 SQL | landing-event-import 合併後；需調查 2 先答 |
| landing-retry-api | backend | `V14__landing_event_failures.sql`（新）、`J/landing/LandingStore`（Javadoc）、`J/landing/LandingImporter`（Javadoc；log 的 `attempts=` 改 `failures=`）、`J/persistence/JdbcLandingStore`、`.env.example`（`MAX_ATTEMPTS` 說明）、`api/src/test/java/com/cdp/landing/`、`JdbcLandingStoreIntegrationTest` | 等待次數已超過 `MAX_ATTEMPTS` 的事件列：遇一次暫時錯誤 → 仍 `PENDING`、之後客戶到 → `APPLIED`；連續失敗達 `MAX_ATTEMPTS` → `PROCESSING_FAILED`；失敗後又等一次 → 重新計；等滿仍 `PROFILE_NOT_FOUND`；升級前的列（`attempts` 已大於上限的 `PENDING`）仍有完整重試次數；V14 欄位、預設、CHECK，送件帳號指定 `failures` → `permission denied`。暫時錯誤用 `event` 上的 trigger 造，次數用 sequence 記（不隨交易回滾） | landing-event-import **與** user-audit-api（V13）都合併後才開（V14 先套用，之後的 V13 會被 Flyway 拒絕）；與 landing-e2e 平行 |
| auth-password-limit-api | backend | `J/security/LoginRateLimiter`、`J/user/UserService`（及其單元測試） | #155：契約 `auth.md` §3「改密碼限速」 | 平行 |
| demo-seed-safety | backend | `tools/demo-seed/**`、`Makefile` 的 `demo-seed`／`demo-verify` 段 | #156、#311（#264 第二項）；無驗收目錄（`tools/*` 無測試套件），驗證寫實跑 `make demo-seed` 有無 `WITH_ADMIN=1` 的結果 | 平行 |
| backlog-ui-spec | designer | `docs/ui/` | #263 F-22 文案、F-32 用語一致；#312 F-62「全部」列表顯示審核狀態；#264 F-36（含 F-58）被取消步驟的徽章、流程圖節點與進階資訊原因 | 平行 |
| backlog-ui-fix | frontend | 依 backlog-ui-spec；另 #263 F-34 驗證面板不更新、F-35 旅程頁圖右側被切 | 開單時用規格改動的文字 grep `WA/`：候選 `WA/journey-review-ui/dialogs.test.tsx`、`queue-history.test.tsx`、`WA/trace-cancelled-fix/cancelled.test.tsx`、`WA/trace-plain-rewrite/advanced-states.test.tsx`（狀態字白名單）、`timeline.test.tsx`、`WA/trace-page/trace-page.test.tsx` | backlog-ui-spec 合併後 |
| user-audit-design → user-audit-api | architect → backend | 依待決定 3 的答案定 | #269 | 待決定 3 答覆後；選 C 則不開單、manager 記錄後關閉 |
## 自行決定
| 項目 | 決定 |
|---|---|
| 建議值；`LOOP_COUNT`；回填；#155 鎖定 | 取件 `PT2S`、每輪 500 列、再認 `PT1M`、等客戶 `PT1H`、連續處理失敗 5 次（含第一次）；`LOOP_COUNT` 維持 3（只是下限檢查）；只改 `.env.example` 建議值為 5，避免既有 `.env` 與三個 relay 驗收（pool = 4）啟動失敗；回填完全不派發（做法 #7）；改密碼鎖定不登出 session |
| 吸收細節 | 等客戶以總等待時間計（放棄後可重送，資料不失，不屬 ④）；客戶列內容沒變仍 `APPLIED`；每列識別碼 1–20 個、`properties` ≤ 32 KB（D-023 只管 HTTP）；撤銷後已送的列照常吸收 |
| 等待與失敗計數（landing-retry-design） | 加欄位，不改成「等待不計 `attempts`」：送件方看得到的 `attempts` 語意不變，既有 `PENDING` 列自動從 0 起算、不必改資料，舊版程式可並存。計「連續」失敗：認人成功執行一次即歸零，長時間等待中零星的錯誤不會累積成放棄。`failures` 不放進結果 view（送件方用不到） |
## 待甲方決定／需要調查
- 待決定 1（④ 刪資料）收件區列的保留期：A. 成功 7 天、失敗（`REJECTED`／`CONFLICT`）30 天 ／ B. 成功 30 天、失敗 90 天 ／ C. 都不刪。建議 A：送件方通常當天對帳；失敗列留久一點供修正重送；收件區含明文個資，越短越好
- 待決定 2（④ 權限）送件帳號由誰、怎麼開：A. 代管方維運以腳本建立、撤銷、換密碼（無 API、無畫面），每個 ETL 一個帳號 ／ B. 開 `ADMIN` API 自助建立（核心 DB 帳號需長期持有 `CREATEROLE`）。建議 A：權限面最小，v0.4.0 不做匯入畫面
- 待決定 3（④ 權限，#269）`ADMIN` 自建分身繞過「不可核准自己送的」：A. 使用者建立與角色變更留稽核（建立者、時間），且送審者是核准者建立或升權的帳號時拒絕核准 ／ B. 只留稽核、不擋（事後可查）／ C. 接受風險、不修（`ADMIN` 本就完全受信任）。建議 B：A 會讓新進同仁的送審在只有兩位管理員時卡住；B 以最小成本讓繞過可被追查
- 需調查：2 dbt-postgres 只有欄位級 `INSERT`、沒有底表 `SELECT` 時能否寫入既有表（incremental `append` 是否需要讀目標表或建暫存表；不行時的替代：dbt 寫自己的 schema、再以 `INSERT … SELECT` 送件）；3 代管雲端 PostgreSQL 對外連線（TLS、白名單、連線數、核心帳號是否有 `CREATEROLE`）；4 百萬筆回填吸收時間（併入 D-038 壓測）
## 風險：核心 DB 帳號沒有 `CREATEROLE` → V12 整支回滾、拒絕啟動（需調查 3；可由維運先建角色，V12 不存在才建）；每列一個交易、大量回填慢 → 非回填優先，需調查 4 實測再改；dbt 不能只靠欄位級 `INSERT` → 需調查 2，範例改兩段式、契約不變
