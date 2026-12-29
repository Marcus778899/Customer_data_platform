# 契約：旅程引擎 v0.1.0 — 認證、旅程建立、事件攝取、軌跡查詢（v1）

<!-- 前後端唯一的真相。設計取捨見 docs/design/DESIGN-01.md、DESIGN-03.md；欄位語意正本見 docs/spec/ -->

> v0.2.0 起：認證與角色改由 `auth.md` 定義（取代本檔 §1.1、§1.2，BE-06 合併起生效）；客戶與旅程 API 見 `profiles.md`、`journeys.md`；錯誤碼仍只在本檔 §5。

## §1 通用

- Base URL：前端一律用相對路徑 `/api`（dev server 轉給後端，見 `web/vite.config.ts`）；後端 port 為環境變數 `API_PORT`
- Auth：§1.1（D-013）
- 沒有租戶欄位（D-051、D-063）：請求 body 帶 `tenant_id` 一律忽略、不回錯，回應不含 `tenant_id`；REFACTOR-01 合併前後端仍在內部寫入舊欄位，對外行為相同
- 跨域：不開 CORS（同源經 proxy）
- JSON 欄位 `snake_case`；時間為 ISO-8601 UTC（`2026-10-18T02:00:00Z`）；期間為 ISO-8601 Duration（`PT1H`）；ID 為 ULID 字串
- 所有時間都取自後端注入的 `Clock`（含 `received_at`、`as_of`）：正式環境 = 系統時間；測試快轉時 = 模擬時間，同一筆回應不會混用兩種時間
- 每個回應都有標頭 `X-Request-Id`；請求帶合法的 `X-Request-Id`（1–64 字元 `[A-Za-z0-9._-]`）會沿用，否則後端產生
- 型別欄的 `T | null` 表示可為 `null`；沒寫 `null` 的欄位一定有值

### §1.1 認證與角色（D-013；v0.1.0，BE-06 起由 `auth.md` 取代）

| 角色 | 憑證 | 可用 API |
|---|---|---|
| `INGEST`（外部系統） | 標頭 `Authorization: Bearer <金鑰>`，金鑰 = 環境變數 `CDP_INGEST_API_KEY` | §3.2 |
| `ADMIN`（建旅程、腳本、測試） | 標頭 `Authorization: Bearer <金鑰>`，金鑰 = 環境變數 `CDP_ADMIN_API_KEY` | §3.1、§4 |
| `SUPPORT`（客服，軌跡頁） | §1.2 登入取得的 cookie `CDP_SESSION` | §4、§1.2 |

- 不需認證：`POST /api/v1/auth/login`、`POST /api/v1/auth/logout`；其他 `/api/**` 都需要
- 帶了 `Authorization` 就只看它、不看 cookie；session 只能用於 `GET`，寫入 API（§3）只收 Bearer
- `401` `UNAUTHENTICATED`：沒帶憑證、金鑰不符、session 不存在或逾時；回應標頭 `WWW-Authenticate: Bearer`
- `403` `FORBIDDEN`：憑證有效但角色不在上表（例：`SUPPORT` 呼叫 §3、`INGEST` 呼叫 §4）
- 先驗認證再驗輸入：未認證一律 `401`，不會先回 `400`／`404`

### §1.2 客服登入（v0.1.0，BE-06 起由 `auth.md` §3 取代）

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| POST | `/api/v1/auth/login` | `Content-Type: application/json`；`{ "username", "password" }` 皆必填 | `204`，`Set-Cookie: CDP_SESSION=…; Path=/api; HttpOnly; Secure; SameSite=Strict`；每次登入換新 session id | `400` `VALIDATION_FAILED`、`401` `INVALID_CREDENTIALS`（不區分帳號或密碼錯）、`415` `UNSUPPORTED_MEDIA_TYPE` |
| POST | `/api/v1/auth/logout` | — | `204`，清除 cookie；沒有 session 也回 `204` | — |
| GET | `/api/v1/auth/me` | — | `200` `{ "username": string }` | `401` `UNAUTHENTICATED`；`403` `FORBIDDEN`（Bearer 金鑰呼叫；只開給 `SUPPORT`） |

- session 閒置逾時 = 環境變數 `CDP_SESSION_IDLE_TIMEOUT`；後端重啟後 session 全部失效
- 前端：任何 API 回 `401` `UNAUTHENTICATED` → 導向登入，登入後回原頁；cookie 為 HttpOnly，前端讀不到，用 `/me` 判斷是否已登入

## §2 共用列舉

| 型別 | 值 |
|---|---|
| `EnrollmentStatus` | `PENDING` `ACTIVE` `WAITING` `SUSPENDED` `COMPLETED` `GOAL_MET` `EXITED` `FAILED` `ABORTED`（語意見 spec 02 §3；v0.1.0 實際會出現 `ACTIVE` `WAITING` `COMPLETED` `FAILED`） |
| `DeliveryStatus` | `PENDING`（已排入、尚未送） `SENT` `SKIPPED` `FAILED` `CANCELLED`；`PENDING`、`FAILED` 目前不會出現，見 §4 |
| `CancelReason` | `JOURNEY_STOPPED`（旅程停止，`journeys.md` §3.5） `ENROLLMENT_ENDED`（`goal`／`global_exit` 使旅程進度中途結束，spec 02 §3）；v0.3.0 起 |
| `SkipReason` | `CONSENT` `FREQUENCY_CAP` `QUIET_HOURS` `PRIORITY_LOST` `BUDGET_EXCEEDED` `KILL_SWITCH`（以上目前沒有守門，不會出現）；`SUPPRESSED`（客戶在封鎖名單、訊息是行銷；v0.5.0 起，`journeys.md` §4.4） |
| `MessageType` | `TRANSACTIONAL`（交易通知） `MARKETING`（行銷訊息）；v0.5.0 起由發送節點指定（`journeys.md` §4.4） |
| 節點 `type` | v0.1.0 只接受 `StartNode` `EventSourceNode` `WaitDelayNode` `SendMessageNode` `EndNode`；第二版增加的型別見 `journeys.md` §4 |

## §3 寫入 API（只收 Bearer，角色見 §1.1；另可回 `401`／`403`；v0.2.0 起角色見 `auth.md` §2）

### §3.1 建立旅程版本 `POST /api/v1/journeys`

- Request：spec 03 §2 頂層結構去掉 `version`、`status`：`journey_id`（省略 = 新旅程，後端產生）、`name`（必填）、`description`、`settings`（物件，v0.1.0 不評估）、`entry_node`、`nodes[]`（`id` `type` `name` `config` `outputs`，見 spec 03 §4）
- 規則：`entry_node` 指向唯一的 `StartNode`；`StartNode.outputs.next` 指向 `EventSourceNode`（v0.5.0 起也可為 `AudienceSourceNode`，`journeys.md` §4.2；可為陣列）；每個 `outputs` 目標都存在；無迴圈；每條路徑終於 `EndNode`；`EventSourceNode.config.event_name` 必填、`event_filter`（v0.3.0 起）、`profile_filter`（v0.5.0 起）可省略，規則見 `journeys.md` §4、§4.2；`WaitDelayNode.config.duration` 為正的 Duration；`SendMessageNode.config` 需 `template_id`、`channel_id`，`message_type` 選填（v0.5.0，`journeys.md` §4.4），`outputs` 需 `sent`（`skipped` 可省略）；`node.name` 可省略
- 成功 `201`：`{ "journey_id", "version", "status": "ACTIVE", "published_at" }`；同 `journey_id` 再送 = 新版本，進行中的 Enrollment 不受影響
- 錯誤：`400` `VALIDATION_FAILED`（含 `journey_id` 不是 ULID）；`404` `JOURNEY_NOT_FOUND`（帶了 `journey_id` 但該旅程不存在；要建新旅程請省略 `journey_id`）；v0.2.0 第二版起另有 `409` `JOURNEY_ABORTED`（旅程已停止）與 `403` `ADMIN_KEY_JOURNEY_CREATE_DISABLED`（D-061，`journeys.md` §3.3 第 3 列），旅程列的同步見 `journeys.md` §3.1

### §3.2 事件攝取 `POST /api/v1/events`、`POST /api/v1/events/batch`

- Request（單筆）：spec 01 §3 欄位；v0.1.0 子集規則：`event_id` ULID 必填；`source_type` 必填；`source_id` 依 spec 01 §4；`name` 符合 `^[a-z][a-z0-9_]*$`；`occurred_at` 必填且不得超前伺服器時間 5 分鐘；`identity.profile_id` **必填**（v0.1.0 無身分解析，`identifiers` 可帶、只存不用）；`INTERNAL_OPERATION` 需 `context.actor_id`；`CUSTOMER_BEHAVIOR` 不得帶 `context.actor_id`／`actor_role`
- Request（批次）：`{ "events": [ … ] }`，1–500 筆
- 單筆回應：`202` `{ "event_id", "status": "ACCEPTED" | "DUPLICATE", "errors": [] }`；驗證失敗 `400`（§5，`code` = `VALIDATION_FAILED`）
- 批次回應：`202` `{ "accepted", "rejected", "results": [ { "event_id", "status", "errors": [ { "field", "message" } ] } ] }`，`accepted` 含 `DUPLICATE`，部分成功不整批失敗；超過 500 筆 `400` `BATCH_TOO_LARGE`
- 另一個入口：收件區（`landing.md`，v0.4.0）：經 PostgreSQL 送件、依識別碼認人、可標回填；與本端點共用 `event` 去重與派發。本端點行為不變（`identity.profile_id` 仍必填，不依識別碼認人）
- 攝取只落地；Enrollment 由後端非同步建立（輪詢間隔 `ENGINE_POLL_INTERVAL`）。`occurred_at` 早於接收 24 小時以上：`ACCEPTED` 但不建立 Enrollment（spec 01 §6）

## §4 查詢 API（唯讀，D-005；前端依此 mock；角色見 §1.1，所有端點另可回 `401`／`403`）

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| GET | `/api/v1/enrollments` | `q`（v0.1.0 必填；v0.2.0 起選填，省略 = 瀏覽最近的 Enrollment〔D-030〕；精確比對 `profile_id` 或 `enrollment_id`）、`status`（選填，逗號分隔多個 `EnrollmentStatus`）、`journey_id`（v0.2.0 起，選填）、`cursor`（選填）、`limit`（1–100，預設 20） | `200` `Page<EnrollmentSummary>`，依 `enrolled_at` 新到舊；查無 = `items: []`（不是 404） | `400` |
| GET | `/api/v1/enrollments/{enrollment_id}` | — | `200` `EnrollmentDetail` | `404` `ENROLLMENT_NOT_FOUND` |
| GET | `/api/v1/enrollments/{enrollment_id}/deliveries` | `cursor`、`limit`（1–100，預設 50） | `200` `Page<Delivery>`，依 `attempted_at` 新到舊 | `400`、`404` `ENROLLMENT_NOT_FOUND` |

發送紀錄（`Delivery`）在有結果時（送出、沒發、取消）才寫入，寫入後不再改變；同一筆不會出現在兩頁（`delivery_history` 算第一頁）。訊息排入後、有結果之前（含一直送不出去）查不到紀錄，所以目前不會回 `PENDING`、`FAILED`。

### §4.1 資料模型

| 型別 | 欄位 | 型別 | 規則 |
|---|---|---|---|
| `Page<T>` | `items` | `T[]` | |
| | `next_cursor` | string \| null | 不透明字串，原樣帶回 `cursor`；`null` = 沒有下一頁 |
| `EnrollmentSummary` | `enrollment_id` `journey_id` `profile_id` `current_node_id` `current_node_type` | string | |
| | `journey_version` | int | 建立時綁定 |
| | `journey_name` | string | §4.2；不為 `null`（§3.1 `name` 必填） |
| | `current_node_name` | string \| null | §4.2 |
| | `profile_name` | string \| null | v0.3.0 起（#180）：客戶目前的 `attributes.name`（`profiles.md` §1 顯示名稱），僅在它是字串且依 §4.4 為明文時帶出；不明文、不存在或非字串為 `null`（不回遮罩值）。`EnrollmentDetail` 同樣帶此欄 |
| | `profile_identifier` | `Identifier` \| null | v0.3.0 起（#180）：該客戶依 `profiles.md` §1 排序（`type`、`value`）的第一個識別碼，`value` 依 §4.4 遮罩、帶 `masked`（同 `profiles.md` `Identifier`）；沒有識別碼為 `null`。客戶標示的退回順序（姓名 → 此識別碼 → 「未具名客戶」）由前端依 `docs/ui/` 處理；v0.5.0 起姓名一律先用 `profile_name`（目前姓名，與列表、客戶頁一致），沒有值才用 `trigger_snapshot` 裡的姓名，快照原值只放「進階資訊」。`EnrollmentDetail` 同樣帶此欄 |
| | `status` | `EnrollmentStatus` | |
| | `enrolled_at` `updated_at` | time | |
| | `terminated_at` | time \| null | 未結束為 `null` |
| `EnrollmentDetail` | （`EnrollmentSummary` 全部欄位） | | |
| | `termination_reason` | string \| null | 人可讀，規則同 §4.3 |
| | `wake_condition` | `WakeCondition` \| null | 僅 `WAITING` 有值 |
| | `variables` | object | 旅程變數，v0.1.0 為 `{}`；已遮罩（§4.4） |
| | `trigger_snapshot` | object | `event_id` `event_name` `source_type`（string；v0.5.0 起進入受眾觸發者為 `AUDIENCE`，`journeys.md` §4.2）`occurred_at`（time）`properties`（object，事件屬性，已遮罩）`profile_snapshot`（object，已遮罩；v0.1.0 一律 `{}`） |
| | `trace` | `TraceEntry[]` | 全部軌跡，依 `seq` 由舊到新 |
| | `delivery_history` | `Delivery[]` | 最新 50 筆，新到舊（Q6） |
| | `delivery_history_next_cursor` | string \| null | 更舊紀錄用 `/deliveries?cursor=` 續查 |
| | `as_of` | time | 產生此回應時的後端時間（Q4） |
| | `masked_paths` | string[] | 被遮罩的值的路徑（§4.4），沒有則 `[]` |
| `WakeCondition` | `type` | `TIMER` \| `EVENT` \| `SIGNAL` | v0.1.0 只有 `TIMER` |
| | `wake_at` | time \| null | `TIMER`：預計喚醒時間；實際喚醒最多晚一個輪詢間隔 |
| | `event_name` `signal_name` | string \| null | v0.2.0 起使用，v0.1.0 為 `null` |
| | `timeout_at` | time \| null | 同上 |
| `TraceEntry` | `seq` | int | Enrollment 內遞增，從 1 開始 |
| | `node_id` `node_type` | string | `node_type` 為完整型別名，例 `WaitDelayNode` |
| | `node_name` | string \| null | §4.2 |
| | `entered_at` | time | |
| | `exited_at` | time \| null | 仍在此節點為 `null`（= 目前節點） |
| | `out_port` | string \| null | 出口名，v0.1.0：`next`、`sent`；仍在節點或終點為 `null` |
| | `decision_reason` | string | 必有，§4.3 |
| | `evaluated` | object | 判斷時實際取到的值，鍵 `snake_case`，可能為 `{}`；已遮罩（§4.4） |
| `Delivery` | `idempotency_key` | string | 這筆發送的唯一鍵 |
| | `node_id` `trace_seq` | string、int | 對應 `TraceEntry.node_id` 與 `seq`（Q3） |
| | `node_name` | string \| null | §4.2 |
| | `template_id` `channel_id` | string | 旅程定義裡的值；v0.1.0 無模板／通道名稱 |
| | `channel_type` | string | v0.1.0 一律 `MOCK` |
| | `message_type` | `MessageType` \| null | v0.5.0 起的發送紀錄（含取消、略過）一定有值；之前的紀錄為 `null`，不回填 |
| | `status` | `DeliveryStatus` | |
| | `skip_reason` | `SkipReason` \| null | `SKIPPED` 時必有 |
| | `cancel_reason` | `CancelReason` \| null | v0.3.0 起：`CANCELLED` 時表示取消原因；其他狀態為 `null`；v0.3.0 前已取消的舊紀錄可為 `null`（原因未記錄） |
| | `attempted_at` | time | `SKIPPED`：判斷不發的時間。`CANCELLED`：取消的時間（未送出的訊息在取消當下即留一筆，見 `journeys.md` §3.5、spec 05 §5） |
| | `delivery_id` | string \| null | 服務商訊息 id，`SENT` 時有值 |

### §4.2 名稱來源（Q2）

`journey_name`、`node_name`、`current_node_name` 由後端從該 Enrollment **綁定版本**（`journey_version`）的旅程定義帶出（spec 03 §2 `name`、§4 `nodes[].name`）；之後改版不影響。`node.name` 未填時為 `null`，前端自行以 `node_type` 顯示。

### §4.3 `decision_reason` 與 `termination_reason`（Q5）

可直接給客服看：繁體中文、純文字（無 HTML／Markdown）、一句完整句、≤ 200 字；寫出實際判斷依據的值與時間（ISO-8601 UTC），不寫內部堆疊或 SQL。只能引用節點設定與 §4.4 引擎鍵的值（事件名、期間、時間、ID），**不得**引用事件屬性、客戶屬性或旅程變數的值（文字無法事後遮罩）。

### §4.4 個資遮罩（D-014）

後端在回應前遮罩，所有角色相同（不提供解除遮罩）。只有 `EnrollmentDetail` 含個資；`EnrollmentSummary`、`Delivery` 只有 ID、名稱、狀態與時間（`profile_name` 已依本節判斷），不遮罩。

**明文清單**（v0.3.0 起，#184；規則見 `docs/domain/rules.md`「遮罩」）：程式內建預設 = `name`；`.env` 的 `CDP_TRACE_PLAIN_KEYS` **未設定** = 內建預設，**有設定** = 以其取代內建清單（D-083）。下表的「明文清單」皆指這份。

| 範圍 | 明文的鍵 |
|---|---|
| `variables`、`trigger_snapshot.properties`、`trigger_snapshot.profile_snapshot` | 明文清單列出的鍵；未列 = 遮罩（D-021 白名單） |
| `trace[].evaluated` | 上列鍵＋引擎鍵 `event_id` `event_name` `duration` `wake_at` `template_id` `channel_id` `idempotency_key`；v0.5.0 起另有 `segment_id` `segment_version` `segment_memberships`（整棵子樹）、`message_type` `skip_reason` |
| 其他欄位（`trigger_snapshot` 的 `event_id` `event_name` `occurred_at` `source_type`、`profile_id`、各 ID 與時間） | 全部明文 |

- `CDP_TRACE_PLAIN_KEYS` 有設定時的解析：以逗號切開、去前後空白，捨棄空字串與 `-`；值為 `-`（或空字串）= 沒有明文鍵、全部遮罩；變數不存在 = 內建預設
- 逐層比對：物件的鍵在明文清單 → 整棵子樹明文；否則往下走；陣列元素沿用所屬鍵的判定。只遮「值」，鍵名一律保留
- 遮罩後的值一律是字串：符合 `^[^@\s]+@[^@\s]+$` 的字串 → 首字＋`***@`＋網域（`a***@example.com`）；其他字串、數字、布林 → `"***"`；`null` 保持 `null`
- `masked_paths`：每個被遮罩的值一條，點號＋`[索引]`（0 起算）路徑，例 `trigger_snapshot.properties.email`、`trace[1].evaluated.phone`、`variables.items[0].name`；前端以此判斷該值是遮罩、不靠比對 `***`

### §4.5 圖形軌跡的推導（v0.2.0）

前端以 `journey_id`＋`journey_version` 取 `journeys.md` §2 的 `JourneyVersion`，疊上 `trace`：

| 要畫的東西 | 推導 |
|---|---|
| 走過的節點 | `trace[].node_id` 的集合；同一節點多次 = 多筆（循環），依 `seq` 列出每次的 `entered_at`／`exited_at`／`out_port`／`decision_reason` |
| 走過的連線 | 對每個 `out_port` 不為 `null` 的 `trace[i]`：`nodes[trace[i].node_id].outputs[out_port]`；發送節點的 `out_port` = `skipped` 而沒有接線時改用 `outputs.sent`（v0.5.0，`journeys.md` §4.4）；與 `trace[i+1].node_id` 不一致時不畫（定義與軌跡對不上，不推測）。`StartNode` 不寫軌跡：`entry_node` → `trace[0].node_id` 視為已走過 |
| 第幾次經過（visit） | 後端不提供，前端自行計算：`trace[i]` 的 visit = 1 ＋ `seq` 比它小且 `node_id` 相同的筆數（`trace` 是完整軌跡，算得出來）。這不是冪等鍵的 `visitSeq`（後者 = `seq`） |
| 目前位置 | `status` 非終態：`exited_at` 為 `null` 的那筆（= `current_node_id`）；終態：最後一筆，以 `status` 表示結束方式 |
| 旅程停止（v0.5.0，#354） | 進行中的旅程進度轉 `ABORTED` 時，補完原本未離開的那一列（`exited_at` = 停止時間、`out_port` = `null`、`decision_reason` = 停止原因），不另加一列；沒有未離開的列才新增一列。v0.5.0 前停止的舊資料是兩列（一列未離開、一列停止），不回填：`ABORTED` 時同節點的兩列視為同一步 |
| 每步時間與原因 | `TraceEntry` 原值（`evaluated` 已遮罩，`masked_paths` 同 §4.4） |

## §5 錯誤格式

`Content-Type: application/problem+json`（RFC 9457，不受請求 `Accept` 影響）；HTTP status 區分大類，`code` 區分細項。

| 欄位 | 型別 | 規則 |
|---|---|---|
| `type` | string | 固定 `about:blank` |
| `title` | string | HTTP 狀態短語 |
| `status` | int | 同 HTTP status |
| `code` | string | 下表其一 |
| `detail` | string | 人可讀說明；5xx 不含內部訊息 |
| `request_id` | string | 同回應標頭 `X-Request-Id`，供回報 |
| `errors` | `{ field, message }[]` | 僅 `400`，與 `409` `AUDIENCE_CYCLE`（v0.5.0，`audience.md` §6）；`journeys.md` §3、§3.2 的驗證錯誤每筆另帶 `rule`、`node_id`；`field` 為 JSON 路徑（`identity.profile_id`、`events[3].occurred_at`、`cursor`） |

| HTTP | `code` | 何時 | 前端處理 |
|---|---|---|---|
| `400` | `VALIDATION_FAILED` | 欄位驗證失敗、JSON 無法解析、參數缺漏或型別錯 | 依 `errors` 標示欄位 |
| `400` | `BATCH_TOO_LARGE` | §3.2 批次超過 500 筆 | — |
| `401` | `UNAUTHENTICATED`／`INVALID_CREDENTIALS` | §1.1／§1.2 | 導向登入／顯示帳密錯誤 |
| `403` | `FORBIDDEN` | §1.1 | 此角色不可用 |
| `404` | `ENROLLMENT_NOT_FOUND`／`JOURNEY_NOT_FOUND` | §4／§3.1 | 這筆資料不存在，不必重試 |
| `404` | `NOT_FOUND` | 無此路由 | — |
| `403` | `CSRF_INVALID` | v0.2.0：session 寫入請求的 `X-XSRF-TOKEN` 缺或不符（`auth.md` §1.1） | 重取 `/auth/me` 後重試一次 |
| `404` | `PROFILE_NOT_FOUND`／`USER_NOT_FOUND`／`DRAFT_NOT_FOUND` | v0.2.0 起：`profiles.md`、`auth.md` §4、`journeys.md` §3 | 這筆資料不存在 |
| `409` | `IDENTIFIER_CONFLICT`／`EMAIL_TAKEN`／`LAST_ADMIN` | v0.2.0：`profiles.md` §2、`auth.md` §4 | 顯示衝突，不重試 |
| `409` | `DRAFT_CONFLICT`／`DRAFT_REQUIRED`／`JOURNEY_ABORTED`／`JOURNEY_NOT_PUBLISHED`／`JOURNEY_PUBLISHED` | 第二版：`journeys.md` §3（`JOURNEY_PUBLISHED`：刪除已發佈過的旅程，§3.6） | `DRAFT_CONFLICT`：重新載入草稿 |
| `409` | `DRAFT_IN_REVIEW`／`REVIEW_PENDING`／`REVIEW_NOT_PENDING` | 第二版：`journeys.md` §3.2 審核 | `REVIEW_NOT_PENDING`：重新載入審核紀錄 |
| `403` | `SELF_APPROVAL_FORBIDDEN` | 第二版：核准自己送審的（`journeys.md` §3.3，D-060） | 請另一位管理員核准 |
| `403` | `ADMIN_KEY_JOURNEY_CREATE_DISABLED` | 第二版：`CDP_ADMIN_KEY_JOURNEY_CREATE` = `false` 時以管理金鑰呼叫 §3.1（`journeys.md` §3.3 第 3 列，D-061） | 改經草稿送審 |
| `404` | `REVIEW_NOT_FOUND` | 第二版：`journeys.md` §3.2 | 這筆資料不存在 |
| `404` | `AUDIENCE_NOT_FOUND`／`FIELD_NOT_FOUND`／`EVENT_DEFINITION_NOT_FOUND`／`ENTRY_HOLD_NOT_FOUND` | v0.5.0：`audience.md`、`fields.md`、`journeys.md` §4.3 | 這筆資料不存在 |
| `409` | `AUDIENCE_CONFLICT`／`AUDIENCE_CYCLE`／`AUDIENCE_NAME_TAKEN`／`AUDIENCE_IN_USE` | v0.5.0：`audience.md` §2（`AUDIENCE_CONFLICT` 另見 `export.md` §3） | `AUDIENCE_CONFLICT`：重新載入；`AUDIENCE_CYCLE`：依 `errors` 標示欄位；其他顯示 `detail` |
| `409` | `DEFINITION_EXISTS`／`DISPLAY_NAME_TAKEN`／`FIELD_IN_USE` | v0.5.0：`fields.md` §2 | 顯示 `detail` |
| `409` | `ENTRY_HOLD_CHANGED`／`ENTRY_HOLD_CLOSED` | v0.5.0：`journeys.md` §4.3 | 重新載入後再決定 |
| `404` | `SUPPRESSION_NOT_FOUND`／`SUPPRESSION_IMPORT_NOT_FOUND`／`SUPPRESSION_RULE_NOT_FOUND` | v0.5.0：`suppression.md` | 這筆資料不存在 |
| `409` | `SUPPRESSION_LIFTED`／`SUPPRESSION_CHANGED`／`SUPPRESSION_RULE_EXISTS`／`SUPPRESSION_RULE_REMOVED`／`SUPPRESSION_RULE_ACTIVE` | v0.5.0：`suppression.md` §3、§5、§6 | 重新載入後再決定 |
| `404` | `EXPORT_NOT_FOUND`／`OUTBOUND_READER_NOT_FOUND` | v0.5.0：`export.md` §3 | 這筆資料不存在 |
| `409` | `EXPORT_IN_PROGRESS`／`EXPORT_NOT_READY`／`EXPORT_CSV_EXPIRED`／`EXPORT_EXPIRED`／`OUTBOUND_READER_REVOKED` | v0.5.0：`export.md` §3 | 顯示 `detail`，重新載入這份匯出 |
| `503` | `AUDIENCE_QUERY_TIMEOUT` | v0.5.0：受眾計算逾時（`audience.md` §2、`journeys.md` §4.2、`export.md` §3 預覽） | 提示稍後再試或簡化條件 |
| `429` | `LOGIN_RATE_LIMITED` | v0.2.0：登入失敗達上限（`auth.md` §3）；回應帶 `Retry-After` | 顯示稍後再試，不自動重試；`Retry-After` 可直接讀（同源，不受 CORS 暴露標頭限制；dev proxy 與部署的反向代理須原樣轉送） |
| `405` | `METHOD_NOT_ALLOWED` | 路由存在、方法不符；回應帶 `Allow` 標頭 | — |
| `406` | `NOT_ACCEPTABLE` | `Accept` 不接受 `application/json` | — |
| `413` | `PAYLOAD_TOO_LARGE` | 保留：請求大小上限未定案前不會出現 | — |
| `415` | `UNSUPPORTED_MEDIA_TYPE` | `Content-Type` 不是 `application/json`；回應帶 `Accept` 標頭 | — |
| 其他 `4xx` | `VALIDATION_FAILED` | 未列的框架 4xx，沿用原 status（`400` 以外不帶 `errors`） | — |
| `500` | `INTERNAL_ERROR` | 未預期錯誤 | 可重試 |
| `503` | `SERVICE_UNAVAILABLE` | 資料庫連不上；v0.5.0：退訂欄位的計算逾時（`suppression.md` §5） | 可重試 |

- 過渡：`405`／`406` 的專用 code 與 `405` `Allow`、`415` `Accept` 標頭在 FIX-02 實作；之前 `405`／`406` 回 `VALIDATION_FAILED`、兩種標頭皆無（status 已正確）。前端與 §6 範例不依賴這兩個 code

## §6 範例

`POST /api/v1/auth/login` body `{ "email": "…", "password": "…" }` → `204`（帳密錯 → `401` `INVALID_CREDENTIALS`；欄位與回應見 `auth.md` §3、§5；BE-06 合併前仍是 §1.2 的 `username`）；以下 §4 範例皆帶 `CDP_SESSION` cookie

`GET /api/v1/enrollments?q=01JCXYZPR0F11E000000000001&status=WAITING,COMPLETED` → `200`

```json
{ "items": [ { "enrollment_id": "01JCXYZENROLL000000000001", "journey_id": "01JCXYZJOURNEY0000000001", "journey_version": 2,
  "journey_name": "棄單挽回", "profile_id": "01JCXYZPR0F11E000000000001", "status": "WAITING",
  "current_node_id": "wait_1", "current_node_name": "等 3 天", "current_node_type": "WaitDelayNode",
  "enrolled_at": "2026-10-18T02:00:00Z", "updated_at": "2026-10-18T02:00:00Z", "terminated_at": null } ],
  "next_cursor": null }
```

`GET /api/v1/enrollments/01JCXYZENROLL000000000001` → `200`（`CDP_TRACE_PLAIN_KEYS=cart_id,cart_total`）

```json
{ "enrollment_id": "01JCXYZENROLL000000000001", "journey_id": "01JCXYZJOURNEY0000000001", "journey_version": 2,
  "journey_name": "棄單挽回", "profile_id": "01JCXYZPR0F11E000000000001", "status": "WAITING",
  "current_node_id": "wait_1", "current_node_name": "等 3 天", "current_node_type": "WaitDelayNode",
  "enrolled_at": "2026-10-18T02:00:00Z", "updated_at": "2026-10-18T02:00:00Z", "terminated_at": null,
  "termination_reason": null,
  "wake_condition": { "type": "TIMER", "wake_at": "2026-10-21T02:00:00Z", "event_name": null, "timeout_at": null, "signal_name": null },
  "variables": {},
  "trigger_snapshot": { "event_id": "01JCXYZ8K3M4N5P6Q7R8S9T0AB", "event_name": "cart_item_added", "occurred_at": "2026-10-18T01:59:41Z",
    "source_type": "CUSTOMER_BEHAVIOR", "properties": { "cart_id": "CART-99201", "cart_total": 1580, "email": "a***@example.com", "phone": "***" },
    "profile_snapshot": {} },
  "trace": [
    { "seq": 1, "node_id": "src_1", "node_type": "EventSourceNode", "node_name": "加入購物車", "entered_at": "2026-10-18T02:00:00Z",
      "exited_at": "2026-10-18T02:00:00Z", "out_port": "next", "decision_reason": "收到事件 cart_item_added，建立 Enrollment。",
      "evaluated": { "event_id": "01JCXYZ8K3M4N5P6Q7R8S9T0AB" } },
    { "seq": 2, "node_id": "wait_1", "node_type": "WaitDelayNode", "node_name": "等 3 天", "entered_at": "2026-10-18T02:00:00Z",
      "exited_at": null, "out_port": null, "decision_reason": "等待 P3D，預計 2026-10-21T02:00:00Z 喚醒。",
      "evaluated": { "duration": "P3D", "wake_at": "2026-10-21T02:00:00Z" } } ],
  "delivery_history": [], "delivery_history_next_cursor": null, "as_of": "2026-10-18T02:00:05Z",
  "masked_paths": [ "trigger_snapshot.properties.email", "trigger_snapshot.properties.phone" ] }
```

`GET /api/v1/enrollments/01JNOTEXIST000000000000000` → `404`

```json
{ "type": "about:blank", "title": "Not Found", "status": 404, "code": "ENROLLMENT_NOT_FOUND",
  "detail": "找不到這筆 Enrollment。", "request_id": "01JCXYZREQ0000000000000001" }
```

`POST /api/v1/events`（`Authorization: Bearer <CDP_INGEST_API_KEY 的值>`）body = spec 01 §8 第一個範例加上 `"identity": { "profile_id": "01JCXYZPR0F11E000000000001" }` → `202` `{ "event_id": "01JCXYZ8K3M4N5P6Q7R8S9T0AB", "status": "ACCEPTED", "errors": [] }`

`GET /api/v1/enrollments?q=x`（未帶憑證）→ `401`

```json
{ "type": "about:blank", "title": "Unauthorized", "status": 401, "code": "UNAUTHENTICATED",
  "detail": "請先登入。", "request_id": "01JCXYZREQ0000000000000002" }
```
