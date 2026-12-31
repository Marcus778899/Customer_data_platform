# 設計：名單匯出與出件區（export-design，v0.5.0；Issue #436）
<!-- J = api/src/main/java/com/cdp、A = api/src/test/java/com/cdp/acceptance、W = web/src、WA = web/tests/acceptance -->
- 契約：`export.md`；`auth.md` §2、`journey-engine.md` §5、`fields.md` §3。業務規則：`rules.md`「名單匯出」、「封鎖名單」補 D-109、D-110。決策 D-102、D-104、D-105、D-111、D-112。DDL 語意 spec 07 §12「V21」「V22」。上游：DESIGN-04 §4 的 ①②（③ LINE 推送、目的地設定、手機格式轉換不在這版）
- 現況：`AudienceSqlCompiler.memberSql(definition, pins, now)`、`SuppressionSql.suppressedProfileIds()`、`AudienceVersions.pin` 都可直接重用；沒有任何會輸出原值的端點；收件區帳號的做法在 `V12__landing.sql`、`tools/landing/`
## 做法
| # | 決策 | 理由 |
|---|---|---|
| 1 | 建立只寫一列 `PREPARING`（受眾版本與間接引用的 `pins` 一起固定），由新迴圈 `J/export/ExportLoop` 製作：先取這份匯出的 advisory lock（拿不到就跳過），另開交易 `attempts + 1`，再於一個交易內設 `statement_timeout`、用**一句** SQL 算成員、扣封鎖、挑識別碼、寫 `audience_export_member`、回傳各計數。哪些錯誤重試、哪些立刻失敗見契約 §3「製作時發生」表 | 大名單不占 HTTP 請求；成員與封鎖看同一時間點；先記次數，做到一半把服務弄垮的那份不會無限重跑；失敗整筆回滾，不留半份名單；重試也不會好的錯誤不拖三輪。拿著鎖才加次數、才判斷用完 3 次，多個執行個體不會把別人正在做的判成 `FAILED`；服務停掉鎖自動放開，不必加欄位，代價是製作時多占一條連線 |
| 2 | 快照每人一列，識別碼與屬性存成兩個 JSONB；CSV 與出件區讀同一份 | 兩種出口內容一致；欄位組合每次不同，不必動態建表 |
| 3 | CSV 不存檔，下載時從快照邊讀邊送（`J/export/CsvWriter`，自己寫，不加套件）：每次取 5,000 列（`row_no` 鍵集分頁），取完就還連線，每次都重查封鎖、重看有沒有到 `expires_at`。快照期限至少比 CSV 期限長 1 天，所以清理不會刪到正常下載中的名單 | 沒有檔案就沒有檔案外洩與刪不掉的問題；記憶體固定；慢速下載不會占住資料庫連線池 |
| 4 | 送出後出錯要讓連線中斷：`ApiExceptionHandler` 現在會把錯誤 JSON 寫進同一個回應，回應已送出（`isCommitted`）時不可再寫內容，而且例外要傳到容器（只是不寫內容，連線不一定會中斷）。取頁時連被封鎖的列一起取、在程式裡略過，讀到的總列數要等於 `exported`，不等就中斷 | 不然檔案看起來下載成功，其實缺列，最後還夾一段 JSON |
| 5 | 出件區 = schema `outbound` 的兩個 view（`security_barrier`、擁有者權限讀底表），以 `session_user` 對 `audience_export_reader`；到期用 `(select clock_timestamp())`、帳號要還能登入（`rolcanlogin`）、交易只接受 `READ COMMITTED`；寫法與理由見 spec 07「V22」。不用 RLS | 同收件區，已有實測。讀取方碰不到底表，查詢結果也分不出別人的名單存不存在（查詢計畫的例外見契約 §6）。撤銷腳本分兩步提交（契約 §6）：放在同一個交易時，提交前重新連上的會留著，沒有中斷連線的權限時連 `NOLOGIN` 都會回滾；所以不可用 `psql -1` 跑（README 寫明） |
| 6 | 指定讀取方時存名稱與**角色 OID**，兩者都相符才讀得到；同一份名單同一個名稱只有一筆，同名重建後重新放就取代舊的 | 帳號刪掉後同名重建，不會繼承舊帳號看得到的名單；清單不會出現兩筆同名、收回時不知道收哪一筆。代價：資料庫搬到新主機後要重新放一次，方向是「看不到」，安全。維運不可手動改帳號的群組成員資格（改成經其他角色繼承時，清單顯示 `MISSING` 卻仍讀得到）；要停用一律走撤銷腳本，寫進 `tools/outbound` 的 README |
| 7 | 到期一律在讀取時比時間，刪除是另一件事：`ExportLoop` 每輪分批刪（5,000 列一個交易），失敗只記 log、下一輪再試，連續失敗也讀不到。確定一列都不剩才寫 `purged_at`（spec 07「V21」清理） | 刪除卡住時名單不會多活一天 |
| 8 | 預覽走 `AudienceQueries` 現有的併發上限，時間上限同受眾試算（`audience.md` §2）；預覽只數人數、不挑聯絡方式的值，數字要跟製作的 `counts` 相同；製作另用 `CDP_EXPORT_TIMEOUT`，每個執行個體一次只做一份 | 不跟受眾試算搶資源，也不拖垮事件攝取 |
實測（PGlite，只驗語意；不是正式的 PostgreSQL 18）：做法 #1 的 SQL 在 10 萬客戶、扣 1,000 個封鎖約 1 秒；讀取方讀別人的、到期的、同名重建後、改名後的名單都是 0 列，重新放才讀得到，讀 `public` 各表 `permission denied`；製作後才封鎖的人立刻從 view 消失；到期前開的交易、一次送多句、`DO` 區塊，到期後才開始的查詢都讀到 0 列；已開的 cursor（含宣告了還沒取的）在收回、封鎖、`NOLOGIN` 後都會讀完，到期後也是，0 列的例外見契約 §6；收回、改成 `NOLOGIN` 後還連著的新查詢讀到 0 列；`REPEATABLE READ`、`SERIALIZABLE` 對兩個 view 一律報錯（沒有名單的帳號、`LIMIT 1`、join、cursor、已 prepare 的查詢、帳號自己改預設層級都是），`READ UNCOMMITTED` 正常；10 萬人名單、2,000 筆封鎖，每頁 5,000 列分批讀完約 1 秒。V22 的物件由只有 `CREATEROLE` 的非超級使用者建立。PGlite 只有一條連線，多連線的行為沒有重現，列進驗收重點。
## 設定（寫進 `.env.example`；都有程式預設值、非機密，預設值、範圍與啟動檢查見契約 §5）：`CDP_EXPORT_CSV_RETENTION`、`CDP_EXPORT_RETENTION`（兩個期限，只能比 D-104 短）、`CDP_EXPORT_TIMEOUT`（一份名單最多算多久）；既有 `CDP_SCHEDULER_POOL_SIZE` 建議值 7 → 8（多一個迴圈，`LOOP_COUNT` 不變，不改也能啟動）。輪詢沿用 `ENGINE_POLL_INTERVAL`；測試要自己控制時機時直接呼叫 `ExportLoop.runOnce()`
## 威脅與對策
| 資產 | 威脅 | 對策 |
|---|---|---|
| 明文名單 | 編輯者、檢視者、外部金鑰取得名單；管理金鑰匯出後查不到是誰 | 端點全部只有 `ADMIN`，建立、下載、放出件區只收 session；角色每個請求重查 |
| 同上 | 管理員帳號被盜或濫用，大量外流 | 擋不住，靠留痕：建立、每次下載、放到出件區、收回都記人與時間，不能改不能刪；屬性預設不勾、每次重選；高度敏感欄位不能匯出（D-111） |
| 同上 | 出件區帳號外洩、讀到別家或到期的名單、看到平台其他資料 | 做法 #5～#7；連線上限、`verify-full`、`pg_hba.conf` 只准連核心資料庫（同 `tools/landing/README.md`）；撤銷後讀不到並中斷連線；README 寫明監看出件區帳號長時間不結束的交易（會讓資料庫清不掉已刪的列），必要時中斷 |
| 開檔的人 | 客戶資料帶 `=HYPERLINK(…)` 之類的公式 | 契約 §4 的規則與對照表，含欄名、全形、開頭空白與零寬字元 |
| 被封鎖的人 | 名單交出去後才退訂 | 每次讀都拿掉當下被封鎖的人（D-112）；已拿走的檔案收不回，畫面要寫明 |
| 服務可用性 | 重複按、大受眾、慢速下載 | 同一人同一受眾一次一份；人數與時間上限；做法 #3 |
| 平台寫入 | 任何能登入資料庫的外部帳號都能取 advisory lock、建 large object（PostgreSQL 對 `PUBLIC` 的預設，已用出件區帳號實測）；客戶寫入與受眾存檔會等 advisory lock，製作名單拿不到會一直跳過 | 帳號只給簽約的對象、可立即撤銷；README 寫明由超級使用者收回這些函式的做法。**既有送件帳號推得也一樣（未實測）**，建議開 backlog 一起處理 |
## 受影響的既有驗收測試（export-ui 審查時實跑找出，行號對過目前的 develop；開單時再跑一次）
| 測試檔 | 跟新契約哪裡矛盾 | 交給哪張單改寫 |
|---|---|---|
| `WA/shell/shell.test.tsx`（49 行）、`WA/field-registry-ui/states.test.tsx`（25 行） | 管理員導覽逐項相等、不可出現「匯出」；改為「封鎖名單」與「欄位管理」之間多「匯出紀錄」，編輯者與檢視者仍看不到 | export-list-ui |
| `WA/audience-builder-ui/list-view.test.tsx`（178、208 行） | 受眾頁不可出現「匯出名單」、檢視者的停用原因；改為管理員有可按的「匯出名單」，原因照設計稿 `docs/ui/export/index.html` 的 `ea-*` | export-list-ui |
| 後端沒有矛盾 | `A/user-auth-api/RoleMatrixAcceptanceTest` 只加新端點的列 | export-core-api（已加） |
## 檔案分工與派工順序（驗收目錄 = `A/<task_id>/` 或 `WA/<task_id>/`；同時跑 Docker 驗收的單不超過 2 張）
| task_id（負責） | 負責檔案 | 驗收重點 | 相依／平行／跟進行中的單重疊 |
|---|---|---|---|
| export-ui（designer） | `docs/ui/export.md`、`docs/ui/export/`、`docs/ui/audience.md`（預留位置的舊單名）、`docs/ui/design-system/customer-journey-platform/MASTER.md` | 見下「畫面與角色」 | 本單合併後；與後端平行。無重疊 |
| export-core-api（backend） | `V21__audience_export.sql`、`J/export/**`、`J/persistence/JdbcExportStore`、`J/audience/AudienceQueries`、`J/suppression/SuppressionSql`（加「有沒有值」）、`J/security/SecurityConfig`、`J/common/web/{ErrorCode,ApiExceptionHandler}`、`application.yml`、`application-test.yml`、`.env.example`、`.coverage-exempt`、`api/src/test/java/com/cdp/export/` | 契約 §1～§5（讀取方端點除外；角色與錯誤碼一次加好）：計數等式、識別碼挑選、狀態未知、版本固定；CSV 對照表逐列、BOM、結尾 CRLF、檔名、`HEAD`；下載中途失敗連線中斷（真的起伺服器測）；期限前一刻與那一刻、下載中到期、刪除失敗後補刪；「製作時發生」表逐列；三個設定的空白與超出範圍；**用多條真的連線測**：兩個執行個體同時清理、其中一個回滾，之後仍會刪完才寫 `purged_at`；一個正在做第 3 次時另一個輪詢，不加次數、不判 `FAILED`；錯誤與 log 不含名單內容 | 本單合併後。suppression-send-api 已合併（PR #438），無重疊；儲存測試放 `com/cdp/export/` |
| export-outbound-api（backend） | `V22__outbound.sql`、`J/export/**`、`J/persistence/JdbcExportStore`、`tools/outbound/**`、`compose.yaml`（`test` 服務多掛 `tools/outbound`，同 `tools/landing`）、`api/src/test/java/com/cdp/export/` | 契約 §3 的讀取方端點、§6 全部：權限逐項、兩個帳號互看不到、到期、收回、撤銷、同名重建（`MISSING`、重新放、收回各記幾筆）、放好後才封鎖；到期前開的交易、一次送多句、`DO` 區塊，到期後才開始的查詢都讀不到（改 `expires_at`，view 不看 `Clock`）；`REPEATABLE READ`、`SERIALIZABLE`、帳號改預設層級時兩個 view 都報 `0A000`（含沒有名單的帳號；查詢不要用永遠不成立的條件，那種不會執行檢查），`READ UNCOMMITTED` 正常；已開的 cursor 照契約 §6 的例外（宣告後才收回、封鎖的仍讀完）；**用多條真的連線測**：`READ COMMITTED` 交易中途被收回、有人被封鎖，下一個查詢就生效；撤銷時帳號正在自動重連，撤銷後沒有剩下的連線（中斷要給等待時間再確認）；執行者沒有中斷連線的權限時報錯但 `NOLOGIN` 已生效、還連著的讀到 0 列；V22 與撤銷腳本各用一次只有 `CREATEROLE` 的資料庫擁有者跑；三支腳本實跑，判斷式比照 `sender-revoke.sql`；README 寫：讀取工具的交易層級設定、`postgres_fdw` 不能直接接、三支腳本要用建立 V22 的同一個帳號跑（由超級使用者建的讀取帳號，核心帳號刪不掉）；`down` 的檔頭註解寫明先刪完讀取帳號，漏了不會報錯 | export-core-api 合併後（同改 `J/export/**`）。無重疊；`compose.yaml` 是受保護檔 |
| export-list-ui（frontend） | `W/pages/exports/**`、`W/pages/audience/**`、`W/{App.tsx,router.ts}`、`W/components/**`、`W/api/{types,client}.ts`、`W/styles/app.css`、`web/tests/unit/` 下自己的測試 | 匯出、進度、下載、出件區、紀錄；三種角色；錯誤碼 | export-ui 合併後；契約 mock，與後端平行。**跟 canvas-audience-ui（PR #432）重疊**：`W/api/{types,client}.ts`、`W/styles/app.css`、`W/components/CanvasIcons.tsx`；跟排在它後面的 entry-hold-ui、suppression-list-ui 另重疊 `App.tsx`、`router.ts`、`components/**`，跟 canvas-message-type-ui 重疊 `app.css`。排在這四張之後 |
| export-integration（frontend＋qa 寫測試） | `WA/integration/export-integration/`、`A/export-integration/` | 布告欄驗收條件 4（匯出部分）、5、6：上傳退訂名單 → 匯出沒有他們 → 放到出件區 → 以帳號讀到、讀不到其他 → 到期都讀不到、紀錄還在 | 以上全部、suppression-integration |
## 畫面與角色（designer 要補）
| 畫面 | 管理員 | 編輯者、檢視者 |
|---|---|---|
| 受眾頁標頭「匯出名單」（UI 規格原本預留的位置） | 可按；製作中的那一份看得到進度 | 停用＋一行原因（只有管理員能匯出） |
| 匯出：勾識別碼（旁邊寫幾人有、幾人有兩個以上）、勾屬性（預設全不勾，標敏感等級，高度敏感不可選）、摘要（受眾幾人 → 扣封鎖 → 扣沒識別碼 → 放進名單、其中狀態未知幾人） | 可用。確認前寫明是明文個資、7 天與 180 天 | 直接開網址：整頁說明 |
| 匯出紀錄（清單、單筆）：狀態、計數、下載、期限、誰下載過、放到出件區與收回、製作失敗與重做 | 導覽「資料設定」多一項 | 導覽不列；直接開網址：整頁說明 |
| 出件區：選帳號、已撤銷與已刪除的帳號、一個帳號都沒有（請維運建立）、之後又有 N 人被封鎖（`suppressed_since` 為 `null` 時寫暫時算不出來） | 在單筆匯出裡 | 看不到 |
## 自行決定（可逆、在範圍內）
| 項目 | 決定 |
|---|---|
| 勾了好幾種識別碼 | 有其中一種就放進名單，沒有的留空；每種各有幾人列在摘要。同一種有好幾個時只給最近加入的一個，一人一列，不會重複發送 |
| 狀態未知怎麼算 | 平台只有退訂欄位這個訊號：每個退訂欄位都沒值的人。沒指定退訂欄位時全部算未知 |
| 出件區看得到哪些 | 名單放給指定的帳號，不是所有帳號共用一區（D-105「指定的名單」取較嚴的） |
| 出件區遇到固定快照的交易 | 報錯，不回 0 列：回空的會被讀取方當成功、默默漏送；也不放行，放行就收不回、新封鎖的人還看得到（違反 D-105、D-112 的原意）。代價：`postgres_fdw` 不能直接接，要支援等於放寬 D-112，得先問甲方 |
| CSV 7 天 | 平台不留檔，7 天後不再產生；快照照 D-104 留到 180 天。兩個期限都只能用設定調短 |
| 製作的那幾秒內有人改欄位型別 | 不擋，照製作當下的型別算（同預覽與受眾人數）。要擋就得讓改型別也查匯出、跟建立匯出互鎖，為幾秒的空檔不值得；人數不對時摘要看得出來，重做一份即可 |
| 客戶 ID、手機格式、提前刪除 | 不輸出平台客戶 ID；手機一律 `+886…`；沒有「提前刪除」，可以收回出件區 |
## 待甲方決定：無（已定案 D-104、D-105、D-111、D-112）。需要調查：耗時（10 萬客戶、100 萬事件下製作、下載、出件區分批讀、`suppressed_since`）併入 `audience-perf-test`；其他無（各行銷平台要的手機格式與欄名是 DESIGN-04 需調查 6，等有實際對象再查）
## 風險：出件區讀取沒有逐次紀錄（view 寫不了紀錄），只知道何時放給誰 → 需要時由維運開資料庫稽核；資料庫備份裡的名單不受 7／180 天控制 → 部署時備份保留期要一起定；V21、V22 只加不改，V22 建角色需要 `CREATEROLE`（V12 時已有，若之後收回就由維運先建角色）；資料庫還原後 `PUBLIC` 會重新有 `TEMPORARY`，建立腳本會擋
