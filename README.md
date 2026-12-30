# Customer Data Platform

<!-- manager 維護。給第一次打開專案的人看：這是什麼、怎麼跑起來、現在做到哪 -->

客戶資料平台＋行銷自動化：整合各資料來源並歸戶、圈出受眾、讓客戶走進可編排的旅程（等待、分支、動作），並透過 LINE、Email 等通道發送與回收成效。給品牌的行銷人員使用；由團隊代管，每家客戶一套獨立環境（D-051）。

## 快速開始

Windows 請在 **Git Bash** 執行以下指令（Makefile 需要 sh；PowerShell／cmd 會失敗）。

1. 設定：`.claude/skills/agent-engineering/bin/ae check-env`，依提示在 `.env` 填入缺少的值（clone 後先 `git submodule update --init`）
2. 安裝：`make setup`（需 Temurin 17、Node 24）；外部服務（需 Docker Desktop，起 PostgreSQL 與 RabbitMQ）：
   `docker compose --env-file .env -f docker-compose.yml up -d --wait`
3. 啟動：後端 `make api-run`、前端 `make web-dev`（各開一個終端機）
4. 示範資料：後端啟動後 `make demo-seed`（D-031），經公開 API 建立示範旅程與檢視者／編輯者兩個示範帳號（旅程送審後待真管理員核准，不送客戶與事件）；要管理員示範帳號與完整示範資料（核准上線、客戶各種可搜尋識別碼、事件）用 `make demo-seed WITH_ADMIN=1`，印出可查詢的客戶 ID 與登入帳號；密碼取 `.env` 的 `CDP_DEMO_PASSWORD`（可選，至少 12 字，不印出），沒設則每次隨機並印出一次。每次執行都是新的一批，不會撞到舊資料。之後 `make demo-verify` 以 API 驗證示範資料完整（完整旅程／軌跡檢查需 seed 與 verify 都加 `WITH_ADMIN=1`）；**要跑 demo-verify，seed 前就要先在 `.env` 設好 `CDP_DEMO_PASSWORD`**（沒設時密碼隨機，verify 無法登入）。受眾用的假客戶：後端要先啟動，在同一個終端機先載入設定 `set -a; . ./.env; set +a`，再跑 `python3 tools/demo-seed/customers.py -- docker compose --env-file .env -f docker-compose.yml exec -T postgres psql`：300 位客戶與一年內訂單，並印出各條件的已知人數；人數在執行後 23 小時內有效，過了就重跑
5. 檢查（lint＋不需容器的測試）：後端 `cd api && ./mvnw -B -q spotless:check && ./mvnw -B -Punit-only verify`；前端 `npm run lint -w web && npm test -w web`
6. 後端全部測試（含驗收，需 Docker）：
   `docker compose --env-file .env -f compose.yaml run --rm test`
7. 停止外部服務：
   `docker compose --env-file .env -f docker-compose.yml down`

主目錄有 `compose.yaml`（測試）與 `docker-compose.yml`（外部服務）兩份，手動下 `docker compose` 一律帶 `-f` 指定。

## 功能

| 功能 | 版本 | 說明 |
|---|---|---|
| 事件攝取 API（Bearer 金鑰，`event_id` 冪等） | v0.1.0 | D-019；契約 `docs/contracts/journey-engine.md` §3.2 |
| 旅程引擎直線流程：事件 → Enrollment → 等待 → 喚醒 → 發送 → 結束，可控時鐘、節點軌跡 | v0.1.0 | D-004；派發失敗退避重試，用完記錄放棄（D-024、D-026、D-027） |
| Mock 發送管線：outbox → RabbitMQ → 冪等 consumer，中斷重啟恰好一則 | v0.1.0 | D-006 |
| 唯讀 Enrollment 軌跡查詢頁：客戶 ID／Enrollment ID＋狀態篩選、節點軌跡、發送歷史、個資白名單遮罩、本地時區／UTC | v0.1.0 | D-005、D-013～D-016、D-020、D-021；規格 `docs/ui/enrollment-trace.md` |
| 使用者登入與角色（檢視者／編輯者／管理員）、session、登入限速、修改密碼、管理員重設密碼強制登出；首位管理員由團隊建立、之後走 API | v0.2.0 | D-045、D-056、D-057、D-071；契約 `docs/contracts/auth.md` |
| 外框導覽（旅程、客戶、受眾佔位），產品暫名「客戶旅程平台」 | v0.2.0 | D-034、D-049；規格 `docs/ui/journey-platform.md` |
| 客戶資料庫＋搜尋（Email、手機、會員編號等完全比對，單筆直進客戶頁）＋客戶頁 | v0.2.0 | D-048；契約 `docs/contracts/profiles.md` |
| 旅程列表（唯讀，不顯示人數）、唯讀旅程頁（標頭、版本切換、節點圖）、圖形軌跡（直線） | v0.2.0 | D-050、D-062；契約 `docs/contracts/journeys.md` |
| relay／推進迴圈改寫、大量同時到期的效能修正與壓測（`make perf`） | v0.2.0 | D-036、D-038、D-077；報告 `docs/perf/v0.2.0.md` |
| 示範資料（`make demo-seed`／`make demo-verify`） | v0.2.0 | D-031；見「快速開始」第 4 步 |
| 旅程畫布編輯：節點庫拖入、拉線、條件／分支／A/B 分流／等事件節點、事件篩選與「試試看」試算、手動儲存草稿 | v0.3.0 | D-046、D-085、D-087；規格 `docs/ui/journey-builder.md`、`docs/ui/canvas-interaction.md` |
| 旅程生命週期與審核：送審鎖定、另一位管理員核准（不可核准自己送的）、退回附原因、撤回送審、停止（未送出訊息取消並留紀錄）、刪除未發佈旅程 | v0.3.0 | D-056、D-060、D-061、D-090；契約 `docs/contracts/journeys.md` |
| 分支與迴圈引擎、版本並行（舊版客戶照舊版走完）、同一 cart_id 只建 1 筆旅程進度 | v0.3.0 | 契約 `docs/contracts/journey-engine.md` |
| 圖形軌跡顯示分支與迴圈、旅程頁各節點人數 | v0.3.0 | D-050 |
| 遮罩內建預設（姓名明文、email／手機遮罩）；登入限速改 email＋來源 IP、`CDP_TRUSTED_PROXIES` 必填；金鑰過短或佔位值拒絕啟動 | v0.3.0 | D-083、D-084、D-091；資安 `docs/security/v0.3.0.md` |
| 收件區（landing）：外部用 SQL／dbt 寫入客戶與事件，幾秒內出現在客戶頁與軌跡頁；同一批重送不重複；識別碼衝突、格式錯誤的列標出原因不寫入；事件先到客戶後到會等待後再套用，等不到放棄並寫原因；回填事件不觸發旅程；送件方可查每批成敗 | v0.4.0 | D-058、D-096；契約 `docs/contracts/landing.md`；送件指南 `examples/landing/README.md`（SQL、dbt、Airflow 範例） |
| 送件帳號：代管方用 `tools/landing` 腳本建立、撤銷、換密碼，只能寫收件區、讀批次結果，碰不到平台資料 | v0.4.0 | D-097 |
| 管理員帳號異動稽核紀錄（建立、改角色、重設密碼；只留紀錄不擋）、修改密碼嘗試次數限制、示範資料預設不建管理員 | v0.4.0 | D-098；#155、#156、#269、#311 |
| 旅程列表「全部」顯示審核狀態、被取消／被停止的步驟不再標綠色已完成、送審對話框與驗證結果修正、軌跡頁客戶名稱與等事件節點卡顯示修正 | v0.4.0 | #263、#264、#312；UAT `docs/uat/v0.4.0.md` |
| 受眾分群：不寫程式就能用客戶屬性、做過的事、其他受眾組條件，可排除；看得到人數、樣本與白話說明；每次修改留版本 | v0.5.0 | D-099、D-106、D-107；契約 `docs/contracts/audience.md` |
| 欄位管理：管理員啟用欄位與事件、設定名稱與敏感等級；受眾與旅程一律從下拉選，不用手打代碼 | v0.5.0 | D-101；契約 `docs/contracts/fields.md` |
| 受眾接旅程：事件觸發可限定受眾、旅程中途判斷、進入受眾就觸發（發佈時已在受眾內的人不進）；一次新進超過門檻先暫停，管理員放行或略過 | v0.5.0 | D-100、D-108；契約 `docs/contracts/journeys.md` §4.2、§4.3 |
| 審核頁看得出這次改了什麼：旅程設定、節點、下一步三塊跟上一版並排，不同的地方加粗；送審之後又上線新版本會提醒 | v0.5.0 | #502；規格 `docs/ui/review-diff.md` |
| 封鎖名單：標記、上傳、指定退訂欄位自動封鎖，解除要管理員填原因；發送節點分行銷與交易通知，被封鎖的人只收得到交易通知 | v0.5.0 | D-102、D-103、D-109、D-110；契約 `docs/contracts/suppression.md` |
| 名單匯出：僅管理員，逐次勾選欄位、全程留紀錄；下載 CSV，或放到唯讀出件區給外部資料庫工具讀；到期自動刪除 | v0.5.0 | D-104、D-111、D-112；契約 `docs/contracts/export.md` |
| 出件區讀取帳號：代管方用 `tools/outbound` 腳本建立、撤銷、換密碼，只讀得到指定的名單 | v0.5.0 | D-105；`tools/outbound/README.md` |
| 受眾用假客戶資料 | v0.5.0 | 見「快速開始」第 4 步 |

## 架構

| 目錄 | 用途 |
|---|---|
| `api/` | 後端：Java 17＋Spring Boot 4.1（Maven） |
| `web/` | 前端：React 19＋TypeScript＋Vite |
| `docs/spec/` | 產品規格（事件契約、Enrollment、旅程定義、節點、發送管線、Segment DSL、資料表） |
| `docs/design/` | 各設計單的設計文件（技術棧與分期見 `docs/design/INIT-01.md`） |
| `docker-compose.yml` | 本機 PostgreSQL 18、RabbitMQ 4.3 |
| `.claude/skills/agent-engineering/` | 團隊流程工具（git submodule，`ae` 指令：派工、PR、發版） |
| `.agent/` | 團隊流程狀態：布告欄、派工單、回報 |

## 開發方式

由 agent 團隊開發（[agent-engineering](https://github.com/Marcus778899/agent-engineering)，規則見 `CLAUDE.md`；`claude --agent manager` 開始）。分支：`main` ← `develop` ← `feat/…`、`fix/…`；每個階段合回 `main` 並打 tag。
決策紀錄：`docs/decisions.md`；使用者測試：`docs/uat/`。

## 版本

| 版本 | 日期 | 內容 |
|---|---|---|
| v0.1.0 | 2026-10-18 | 旅程引擎直線流程、Mock 發送、事件攝取、唯讀軌跡查詢頁（UAT：`docs/uat/v0.1.0.md`；已知小問題見 GitHub `backlog` 標籤） |
| v0.2.0 | 2026-11-02 | 使用者登入與角色、外框導覽、客戶搜尋與客戶頁、旅程列表與唯讀旅程頁、圖形軌跡、relay／迴圈改寫與壓測（UAT：`docs/uat/v0.2.0.md`；壓測：`docs/perf/v0.2.0.md`；已知小問題見 `backlog` 標籤） |
| v0.3.0 | 2026-11-22 | 旅程畫布編輯、送審與核准、分支與迴圈引擎、節點人數與分支軌跡、遮罩預設、登入限速與金鑰檢查、UX 小問題修正（UAT：`docs/uat/v0.3.0.md`；資安：`docs/security/v0.3.0.md`；已知小問題見 `backlog` 標籤） |
| v0.4.0 | 2026-12-18 | 收件區（SQL／dbt 送件、識別碼衝突不合併、事件等客戶、回填不觸發旅程、批次結果）、送件帳號與範例、管理員稽核紀錄、修改密碼限速、示範資料安全、backlog 修正（UAT：`docs/uat/v0.4.0.md`；資安：`docs/security/v0.4.0.md`；已知小問題見 `backlog` 標籤） |

## 授權

保留所有權利，見 `LICENSE`。
