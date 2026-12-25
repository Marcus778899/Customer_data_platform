# 設計：使用者帳號稽核紀錄（user-audit-design）
<!-- #269、D-098（只留紀錄、不擋）。J = api/src/main/java/com/cdp、A = api/src/test/java/com/cdp/acceptance -->
- 契約：`auth.md` §2、§4.1；schema 語意：spec 07 §12「V13」；規則：`rules.md`「帳號稽核」
- 現況：`UserController` → `UserService.create`（單一 `INSERT`，無交易）、`update`（`TransactionTemplate`，`lockActiveAdminIds` → `lockById` → `AppUserStore.update`）都不知道呼叫者是誰；`app_user` 沒有建立者欄位。`ReviewPolicy.checkApprove` 只比對送審者與核准者是否同一人，本設計不改它
## 做法
| # | 決策 | 理由 |
|---|---|---|
| 1 | 新表 `app_user_audit`（V13），每個動作一列：`USER_CREATED`、`ROLE_CHANGED`、`STATUS_CHANGED`、`PASSWORD_RESET`；只記實際有變的 | 只在 `app_user` 加 `created_by` 看不到升權與重複變更 |
| 2 | 重設密碼也記 | 管理員重設別人的密碼後能以該帳號送審，與自建分身是同一種繞過 |
| 3 | 只存使用者 ID、動作、角色／狀態的前後值、時間；名稱在查詢時 `LEFT JOIN app_user`（同 `JdbcJourneyReviewStore.SELECT`） | 紀錄不含 email、姓名、密碼與雜湊 |
| 4 | 紀錄與帳號變更同一交易：`create` 改包 `tx.execute`（`DuplicateKeyException` 在交易外接，仍轉 `EMAIL_TAKEN`）；`update` 以 `lockById` 取得的 `current` 為前值、`AppUserStore.update` 之後寫入，與 `updated_at` 共用同一個 `now()` | 不會有「改了卻沒紀錄」；鎖內取值，並行修改的前後值接得起來 |
| 5 | 呼叫者：`UserController` 收 `Authentication`，以 `Caller.of(auth).userId()`（`J/journey/Caller`，金鑰為 null）傳入 `UserService.create(req, actorId)`、`update(userId, req, actorId)` | 沿用旅程審核的「null = 管理金鑰」慣例；不從請求內容取，呼叫端無法冒名 |
| 6 | `UserAuditStore`（`J/user/`，同 `AppUserStore` 直接用 `JdbcClient`）：`insert(UserAuditRecord)`、`list(String userId, String actorId, PageCursor after, int limit) → List<UserAuditEntry>`；`UserAuditService.list(userId, actorId, cursor, limit) → Page<UserAuditEntry>`；`UserAuditController`（`GET /api/v1/user-audit`）。`UserRef`、`Page`、`PageCursor` 沿用，游標與 `seq` 排序同 `JdbcJourneyReviewStore.list` | 同一套分頁；骨架不先提交（本單禁區含程式碼，只有一張實作單，不需先佔檔案） |
| 7 | 查核准與送審者的關聯用既有 `Review.submitted_by`／`decided_by` 的 `user_id` 查本 API（步驟見契約 §4.1），`Review` 不加欄位 | `/reviews` 開放 `VIEWER`，帳號稽核只給 `ADMIN`，不可混在一起 |
| 8 | `SecurityConfig` 明列 `GET /api/v1/user-audit` → `admin` | 端點明確宣告權限，不靠 `anyRequest` |
## 業務規則與術語：`rules.md` 新增「帳號稽核」5 條；`glossary.md` 加「帳號稽核紀錄」；`README.md` 核心規則加 1 行、檔案清單補章名
## 設定（寫進 .env.example，這裡不寫值）：無
## 威脅與對策
| 資產 | 威脅 | 對策 |
|---|---|---|
| 旅程審核的可信度 | `ADMIN` 建分身、升權或重設他人密碼後自送自核：分身送審本人核准、本人送審分身（`ADMIN`）核准，或兩個都是分身 | 不擋（D-098）；四種動作都留紀錄，送審者與核准者兩個方向都查、並往上查各自的操作者（契約 §4.1 三步） |
| 稽核紀錄 | `ADMIN` 事後修改或刪除紀錄；建帳號後改顯示名稱掩飾 | 沒有寫入、修改、刪除的 API，程式只 `INSERT`；紀錄以不可變的 `user_id` 對人，不靠名稱 |
| 稽核紀錄內容 | 非管理員查看；從紀錄外洩密碼或個資 | 角色矩陣只開 `ADMIN`（驗收逐角色驗 `403`）；不存密碼、雜湊、email、姓名（做法 #3） |
| 操作者身分 | 冒名；用管理金鑰操作以隱藏身分 | 操作者只取自驗過的憑證；金鑰操作記為 null，見「風險」 |
## 受影響的既有驗收測試
無。已 grep `A/` 的 `/api/v1/users`、`app_user`、`information_schema`：使用者 API 的請求、回應、錯誤碼都不變；`A/user-auth-api/LastAdminAcceptanceTest` 會 `delete from app_user`，所以稽核表**不設外鍵**；`SchemaV6AppUserAcceptanceTest` 的升級目標固定 V6。單元測試 `api/src/test/java/com/cdp/user/UserServiceTest.java`（建構子與方法簽名）由實作單自行更新
## 檔案分工
| 檔案 | 負責 |
|---|---|
| `api/src/main/resources/db/migration/V13__app_user_audit.sql`（新）；`J/user/`：`UserAuditAction`、`UserAuditRecord`、`UserAuditEntry`、`UserAuditStore`、`UserAuditService`、`UserAuditController`（新）、`UserService`、`UserController`；`J/security/SecurityConfig`；`api/src/test/java/com/cdp/user/**` | user-audit-api（backend） |
## 派工順序
| task_id | 角色 | 驗收重點 | 驗收目錄 | 相依／平行 |
|---|---|---|---|---|
| user-audit-api | backend | 四種動作各寫一筆且前後值正確、一次 `PATCH` 多項變更的筆數與順序；沒變、只改名稱、`400`／`404`／`EMAIL_TAKEN`／`LAST_ADMIN` 不寫；session 與金鑰的 `actor`；角色 `401`／`403`；篩選、分頁、`400`；回應與資料表都不含 email、密碼、雜湊；**端到端**（核准都仍 `200`、不擋，再依契約 §4.1 步驟查得到）：①管理員建分身 → 分身送審 → 本人核准（步驟 1）；②管理員建 `ADMIN` 分身 → 本人送審 → 分身核准（步驟 2）；③管理員建兩個分身，一個送審、`ADMIN` 那個核准（步驟 3，兩邊 `actor` 相同） | `A/user-audit-api/` | 本設計合併後；與 landing-event-import、前端單平行（檔案不重疊；V13 若先被用掉就改用下一號）。同時跑 Docker 驗收的單不超過 2 張 |

- 沒有畫面，不開前端單與整合單
## 自行決定（可逆、在範圍內；發版前甲方驗收時一起看，要改再說）
| 項目 | 決定 |
|---|---|
| 記哪些 | 建立、角色變更、停用／啟用、管理員重設密碼；不記改顯示名稱、使用者自己改密碼、登入登出 |
| 誰能查、怎麼查 | 只有 `ADMIN`（含管理金鑰），經 API；不做畫面（同使用者管理目前只有 API，D-057） |
| 保留多久 | 一直保留、不自動清理（同旅程審核紀錄）；量極小、不含個資明文 |
| V13 以前的帳號 | 不回填、不猜建立者；查無 `USER_CREATED` = 紀錄功能上線前建立 |
| 寫入失敗 | 紀錄寫不進去時整個操作失敗（`500`），不留下沒有紀錄的變更 |
## 待甲方決定／需要調查
- 待決定：無
- 需調查：無
## 風險
| 風險 | 對策 |
|---|---|
| 以管理金鑰建立或升權的帳號只能看到「管理金鑰」，對不到人 | 金鑰只由代管方維運持有（D-057）；分身間接建立的，沿操作者逐層查（契約 §4.1） |
| 有資料庫權限的人可直接改表 | 不在本設計範圍（同 `journey_review`）；送件帳號碰不到 `public` |
