# 契約：旅程管理、版本與畫布（v1）

<!-- 前後端唯一的真相。設計取捨見 docs/design/DESIGN-03.md（v0.2.0）、DESIGN-05.md（v0.3.0）、journey-delete.md（§3.6）、audience.md（§4.2，v0.5.0）、suppression.md（§4.4，v0.5.0）；定義格式正本見 spec 03；業務規則見 docs/domain/rules.md。§2 屬第一版（v0.2.0），§3～§5 屬第二版（v0.3.0，D-055） -->

- 通用規則：`journey-engine.md` §1、§5；憑證與角色：`auth.md` §1、§2
- 旅程（journey）有一個生命週期狀態；版本（version）發佈後不可變（spec 03 §1）。Enrollment 綁定建立當下的最新版本，之後發佈新版不影響（spec 02 §2）
- 第二版起發佈一律經管理員審核（D-056）：送審 → 管理員核准才建立版本並上線（§3.2）；審核規則集中在 §3.3（D-060、D-061）

## §1 資料模型

| 型別 | 欄位 | 型別 | 規則 |
|---|---|---|---|
| `JourneyStatus` | — | enum | `DRAFT`（從未發佈）`ACTIVE`（接受新進入）`ABORTED`（已停止，終態，§3.5）；其餘 spec 03 §2 狀態不在本版出現 |
| `JourneySummary` | `journey_id` `name` | string | |
| | `status` | `JourneyStatus` | |
| | `latest_version` | int \| null | `DRAFT` 為 `null` |
| | `has_draft` | bool | 有未發佈的草稿（§3） |
| | `review_status` | `PENDING` \| `REJECTED` \| null | 目前草稿的審核狀態（§3.2）：取「這份草稿的審核」（定義見 §3 `Draft` 下一條）最新一筆，送審中 `PENDING`、被退回 `REJECTED`；其他（含沒有草稿、新草稿尚未送審）`null` |
| | `updated_at` | time | |
| | `published_at` | time \| null | 最新版本的發佈時間 |
| | `latest_review` | `ReviewBrief` \| null | 第二版：`review_status` 不為 `null` 時帶出那一筆審核的摘要（待審清單顯示送審者與等待時間，等待時間由前端以 `submitted_at` 計算）；其他為 `null`。第一版一律 `null` |
| | `has_entry_hold` | bool | v0.5.0：有受眾入口暫停中（§4.3 的 `OPEN`）。一定有值、不為 `null`；沒有受眾入口、`DRAFT`、`ABORTED` 都是 `false`。列表與明細都帶，`VIEWER` 以上都看得到，編輯者據此找管理員；人數只有 `ADMIN` 查得到（§4.3） |
| `JourneyDetail` | （`JourneySummary` 全部欄位）＋`description` | string \| null | |
| | `versions` | `{ version, published_at }[]` | 新到舊 |
| | `stopped_at` `stop_reason` | time \| null、string \| null | 僅 `ABORTED` 有值 |
| | `stopped_by` | `UserRef` \| null | 僅 `ABORTED` 有值；金鑰呼叫為 `null` |
| `JourneyVersion` | `journey_id` `name` | string | |
| | `version` | int | |
| | `description` | string \| null | |
| | `settings` | object | spec 03 §3 |
| | `entry_node` | string | |
| | `nodes` | `Node[]` | spec 03 §4：`id` `type` `name`（string \| null）`config` `outputs` |
| | `layout` | `Layout` \| null | 畫布座標；v0.1.0 建立的版本為 `null`（前端自動排版） |
| | `published_at` | time | |
| | `audiences` | `{ segment_id, name, version }[]` | v0.5.0：這個版本用到的受眾（含間接引用）與固定的版本（§4.2），`name` 為目前名稱（已刪除者照常帶出）；沒有為 `[]` |
| `Layout` | `nodes` | `{ [node_id]: { "x": number, "y": number } }` | 只放畫面座標，引擎不讀；未列的節點由前端自動排版 |
| `ReviewBrief`（第二版） | `review_id` `status` `submitted_by` `submitted_at` `decided_by` `decided_at` `reason` | 同 `Review` 的同名欄位 | 列表用的摘要，完整內容查 §3.2 `/reviews` |
| `UserRef` | `user_id` `display_name` | string | 後端帶出使用者目前的顯示名稱（停用者照常帶出），不需呼叫 `/users` |
| `Review`（第二版，§3.2） | `review_id` | string（ULID） | |
| | `journey_id` | string | |
| | `action` | `ReviewAction` | `PUBLISH`（其他值見 §3.3） |
| | `status` | `ReviewStatus` | `PENDING`（送審中）`APPROVED` `REJECTED` `WITHDRAWN`（撤回，或旅程停止而取消）；後三者為終態 |
| | `revision` | int \| null | 送審當下的草稿 `revision`（核准的就是這份內容）；§3.3 第 3 列的金鑰紀錄為 `null` |
| | `base_version` | int \| null | 送審當下的 `latest_version` |
| | `note` | string \| null | 送審說明（選填），≤ 200 字 |
| | `submitted_by` `submitted_at` | `UserRef` \| null、time | `null` 只出現在 §3.3 第 3 列的金鑰紀錄 |
| | `decided_by` `decided_at` | `UserRef` \| null、time \| null | `PENDING` 為 `null`；旅程停止造成的 `WITHDRAWN` 為停止者 |
| | `reason` | string \| null | 退回原因（`REJECTED` 必有）、核准備註（選填）、撤回原因（選填；停止造成者為「旅程已停止」）；使用者輸入者皆 ≤ 200 字 |
| | `version` | int \| null | `APPROVED` 建立的版本號 |
| | `transactional_nodes` | `TransactionalNode[]` | v0.5.0（§4.4）：送審當下標成交易通知的發送節點，之後不變；沒有為 `[]`；v0.5.0 前的紀錄一律 `[]` |

## §2 唯讀（第一版）

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| GET | `/api/v1/journeys` | `status`（選填，逗號分隔）、`q`（選填，名稱包含，不分大小寫）、`cursor`、`limit`（1–100，預設 20） | `200` `Page<JourneySummary>`，依 `updated_at` 新到舊 | `400` |
| GET | `/api/v1/journeys/{journey_id}` | — | `200` `JourneyDetail` | `404` `JOURNEY_NOT_FOUND` |
| GET | `/api/v1/journeys/{journey_id}/versions/{version}` | — | `200` `JourneyVersion` | `404` `JOURNEY_NOT_FOUND`（旅程或版本不存在） |

- 圖形軌跡：前端以 `EnrollmentDetail` 的 `journey_id`＋`journey_version` 取 `JourneyVersion` 畫圖，疊上 `trace`（推導規則見 `journey-engine.md` §4.5）
- 第一版沒有 `journey` 表（V8 屬第二版），`JourneySummary`／`JourneyDetail` 由 `journey_definition`（spec 07 §3）推導；第二版改讀 `journey` 表（spec 07 §12），欄位語意不變：

| 欄位 | 第一版推導（每個 `journey_id` 取 `version` 最大的一列 = 最新列） | 第二版 |
|---|---|---|
| `name` `description` | 最新列 | 最新版本（`latest_version`）；`DRAFT` 取草稿 |
| `status` | 最新列的 `status`（v0.1.0 建立的一律 `ACTIVE`） | `journey.status` |
| `latest_version` | `max(version)` | `journey.latest_version` |
| `published_at` | 最新列的 `published_at` | 最新版本的 `published_at` |
| `updated_at` | 最新列的 `created_at` | `journey.updated_at`（建立、存草稿、發佈、停止、§3.1 同步時更新） |
| `has_draft` | 一律 `false` | `journey.draft` 不為 `null` |
| `review_status` | 一律 `null`（第一版沒有審核，列表不顯示「待審核」） | 依 §1 定義，由 `journey.draft` 與「這份草稿的審核」（§3）推導 |
| `versions` | 該 `journey_id` 全部列 | 同左 |

- `q`、`status` 篩選與排序都套在推導後的值上；第二版另加篩選 `review_status`（選填，`PENDING`／`REJECTED`），管理員的「待審核」清單 = `?review_status=PENDING`

## §3 草稿與送審（第二版）

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| POST | `/api/v1/journeys/drafts` | `{ "name" }` | `201` `{ "journey_id", "status": "DRAFT", "revision": 1 }`；草稿內容為只有 `StartNode` 的骨架 | `400` |
| GET | `/api/v1/journeys/{journey_id}/draft` | — | `200` `Draft` | `404` `JOURNEY_NOT_FOUND`／`DRAFT_NOT_FOUND` |
| PUT | `/api/v1/journeys/{journey_id}/draft` | `{ "revision", "definition", "layout" }` | `200` `Draft`（`revision` +1）；沒有草稿時以最新版本為底建立（`revision` 帶 `0`） | `400`（只驗結構：`definition` 是物件、`nodes` 是陣列、≤ 200 個節點、整包 ≤ 256 KB）、`404`、`409` `DRAFT_CONFLICT`（`revision` 不是目前值）、`409` `DRAFT_IN_REVIEW`（送審中，§3.2）、`409` `JOURNEY_ABORTED` |
| DELETE | `/api/v1/journeys/{journey_id}/draft` | — | `204`（沒有也 `204`）；`DRAFT` 狀態的旅程不可刪草稿 → `409` `DRAFT_REQUIRED`（要刪除整個未發佈的旅程用 §3.6）；送審中 → `409` `DRAFT_IN_REVIEW` | `404` |
| POST | `/api/v1/journeys/{journey_id}/draft/validate` | — | `200` `ValidationReport`（不改資料） | `404` |
| DELETE | `/api/v1/journeys/{journey_id}` | — | `204`；刪除從未發佈的旅程（§3.6） | `404` `JOURNEY_NOT_FOUND`（不存在或已刪除）、`409` `JOURNEY_PUBLISHED`（`status` 不是 `DRAFT`）、`409` `DRAFT_IN_REVIEW`（送審中，先撤回） |

- 角色：寫入見 `auth.md` §2；讀取（`GET` 草稿、`/reviews`、§4 `field-keys`、§5 `node-stats`）同 §2 唯讀（`VIEWER` 以上）
- 新草稿的骨架：`definition` = `{ "name": <請求的 name>, "description": null, "settings": {}, "entry_node": "start", "nodes": [ { "id": "start", "type": "StartNode", "name": null, "config": {}, "outputs": {} } ] }`、`layout` = `null`、`revision` = 1；骨架本身 `validate` 不通過（缺 Source），可照常存檔
- 節點 `id` 由前端產生：旅程內唯一、符合 `^[a-z][a-z0-9_]*$`（spec 03 §4 的 snake_case）、≤ 64 字；不合 = `validate` 錯誤，存檔不擋；送審後 `id` 隨版本固定，§5 統計與軌跡都以它對應
- 沒有直接發佈的 API：經 §3.2 送審、核准
- 存檔時機（手動、自動、送審前先存）由前端決定，契約不變：每次 `PUT` 帶目前的 `revision`，別人已存過 → `409` `DRAFT_CONFLICT`（重新載入；可先 `GET` 草稿取 `updated_by`）；送審的 `revision` 用剛才 `PUT` 回傳的值；旅程已被刪除（§3.6）→ `404` `JOURNEY_NOT_FOUND`
- `Draft`：`journey_id`、`revision` int、`definition`（`name` `description` `settings` `entry_node` `nodes`，同 `JourneyVersion` 去掉 `version` `published_at`）、`layout`、`updated_at`、`updated_by`（`UserRef`；草稿寫入只收 session，見 `auth.md` §2）、`latest_review`（`Review` \| null：這份草稿最新一筆審核紀錄，「這份草稿的審核」定義見下；`status` = `PENDING` 時草稿鎖定）
- 這份草稿的審核：草稿建立（`POST /journeys/drafts`，或 `PUT` 在沒有草稿時建立）之後送審的 `Review`；§3.3 第 3 列的金鑰紀錄不算。草稿被 `DELETE` 或核准清除後，之前的審核不再屬於任何草稿：再建立的新草稿 `latest_review` 為 `null`、§1 `review_status`／`latest_review` 為 `null`，直到它自己送審
- `ValidationReport`：`valid` bool、`errors` `Issue[]`、`warnings` `Issue[]`、`transactional_nodes` `TransactionalNode[]`（v0.5.0，§4.4：現在送審會列給管理員看的節點，送審對話框用；草稿有其他錯誤時照樣回）；規則 = spec 03 §6 中本版支援者（§4）＋ journey-engine §3.1 規則（「無迴圈」改為 spec 03 §6 規則 7）
- `Issue`：`field` string（JSON 路徑，例 `definition.nodes[3].outputs.yes`）、`message` string（繁體中文一句，可直接顯示）、`rule` int \| null（spec 03 §6 規則編號；該表沒有編號的檢查，例 §4 的 `config` 必填，為 `null`）、`node_id` string \| null（錯誤所在節點；`settings`、`name` 等不屬於單一節點者為 `null`；規則 7 每個違規的迴圈一筆，取迴圈中在 `nodes` 陣列最前的節點，`message` 列出迴圈全部節點 id）
- 送審、核准的 `400` `VALIDATION_FAILED`：`errors` 每筆同 `Issue`（journey-engine §5 的 `{ field, message }` 再加 `rule`、`node_id`）
- 名稱與描述只能經草稿送審、核准後修改（`name` 屬於版本）

### §3.1 旅程列的同步（第二版）

journey-engine §3.1 `POST /api/v1/journeys` 第二版仍可用（金鑰、demo-seed），在建立版本的同一交易內更新 `journey` 列：

| 該旅程的狀態 | 效果 |
|---|---|
| 新旅程（省略 `journey_id`） | 插入 `journey`：`status` = `ACTIVE`、`latest_version` = 1 |
| `DRAFT` | 建立版本 1，`status` → `ACTIVE`、`latest_version` = 1；草稿保留 |
| `ACTIVE` | `latest_version` = 新版本號 |
| `ABORTED` | `409` `JOURNEY_ABORTED`，不建版本 |

- 以上都把 `updated_at` 設為現在；草稿與 `revision` 不變（之後核准的草稿會成為再下一版）；送審中的 `Review` 不受影響
- 只收管理金鑰（`auth.md` §2）；可否使用與紀錄見 §3.3 第 3 列（D-061）

### §3.2 審核（D-056；角色見 `auth.md` §2）

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| POST | `/api/v1/journeys/{journey_id}/draft/submit` | `{ "revision", "note"? }` | `201` `Review`（`PENDING`）；草稿鎖定 | `400` `VALIDATION_FAILED`（先跑 `validate`，有錯不建立）、`404` `DRAFT_NOT_FOUND`、`409` `DRAFT_CONFLICT`／`REVIEW_PENDING`（已有送審中）／`JOURNEY_ABORTED` |
| POST | `/api/v1/journeys/{journey_id}/reviews/{review_id}/approve` | `{ "reason"? }` | `200` `Review`（`APPROVED`，含 `version`）；同一交易：以送審的草稿建立新版本、`status` → `ACTIVE`、`latest_version` = 新版本、清除草稿 | `400` `VALIDATION_FAILED`（重驗失敗，維持 `PENDING`）、`403` `SELF_APPROVAL_FORBIDDEN`（§3.3）、`404` `REVIEW_NOT_FOUND`、`409` `REVIEW_NOT_PENDING` |
| POST | `/api/v1/journeys/{journey_id}/reviews/{review_id}/reject` | `{ "reason" }`（1–200 字，必填） | `200` `Review`（`REJECTED`）；草稿解鎖，內容與 `revision` 不變 | `400`、`404` `REVIEW_NOT_FOUND`、`409` `REVIEW_NOT_PENDING` |
| POST | `/api/v1/journeys/{journey_id}/reviews/{review_id}/withdraw` | `{ "reason"? }` | `200` `Review`（`WITHDRAWN`）；草稿解鎖 | `403` `FORBIDDEN`（非送審者且非 `ADMIN`）、`404` `REVIEW_NOT_FOUND`、`409` `REVIEW_NOT_PENDING` |
| GET | `/api/v1/journeys/{journey_id}/reviews` | `cursor`、`limit`（1–100，預設 20） | `200` `Page<Review>`，依 `submitted_at` 新到舊（審核紀錄：誰、何時、原因；停止不在其中，見下） | `404` `JOURNEY_NOT_FOUND` |

- 狀態轉移：草稿（可編輯）—送審→ `PENDING` —核准→ `APPROVED`（新版本上線、草稿清除）／—退回→ `REJECTED`／—撤回→ `WITHDRAWN`；後兩者草稿回到可編輯，修改後再送審建立新的 `Review`
- 送審期間草稿鎖定（`PUT`／`DELETE` 草稿 → `409` `DRAFT_IN_REVIEW`）；要改內容先撤回。核准的內容一定等於送審時的 `revision`
- 一個旅程同時最多一筆 `PENDING`（DB 部分唯一索引，spec 07 §12）；核准、退回、撤回以「`status` 仍為 `PENDING`」為條件更新，兩位管理員同時處理時後到者得 `409` `REVIEW_NOT_PENDING`（重新載入）
- 旅程停止（§3.5）時，送審中的 `Review` 同交易轉 `WITHDRAWN`（`decided_by` = 停止者、`reason` = 「旅程已停止」）
- 憑證限制見 `auth.md` §2；審核紀錄不可修改或刪除；使用者停用後紀錄照常保留
- 審核紀錄畫面：每筆 `Review` 一列，操作者取 `decided_by`（`PENDING` 取 `submitted_by`；`null` = 管理金鑰），時間取 `decided_at`（`PENDING` 取 `submitted_at`），原因取 `reason`（`PENDING` 取 `note`），版本取 `version`（未核准取 `base_version`）。停止不審核（D-060），不在本 API：前端以 `JourneyDetail` 的 `stopped_by`／`stopped_at`／`stop_reason` 自行併入一列（動作「停止」）；停止造成的 `WITHDRAWN` 照常在本 API

### §3.3 審核規則（D-060 1A、2A；D-061；審核規則只寫在本節）

| # | 規則 | 內容 |
|---|---|---|
| 1 | 送審者不可核准自己的 `Review`（D-060） | `decided_by` = `submitted_by` 的核准 → `403` `SELF_APPROVAL_FORBIDDEN`（退回、撤回不受限）；只有一位啟用中的 `ADMIN` 時，他送審的旅程須等增設第二位管理員才能核准（D-057 開通時建兩位） |
| 2 | 每次發佈都要審核，停止不審核（D-060） | 每次發佈（含已上線旅程發新版）`action` = `PUBLISH`；停止由 `EDITOR` 以上直接執行（§3.5），紀錄在 `JourneyDetail.stopped_by`／`stopped_at`／`stop_reason` |
| 3 | 管理金鑰經 journey-engine §3.1 建立旅程版本（D-061） | 開關 `CDP_ADMIN_KEY_JOURNEY_CREATE`：`true`（預設）= 允許，建立版本的同一交易寫一筆 `Review`（`PUBLISH`、`APPROVED`、`revision`／`submitted_by`／`decided_by` = `null`、`submitted_at` = `decided_at` = 建立時間、`reason` = 「管理金鑰建立」、`version` = 新版本）；`false` = `403` `ADMIN_KEY_JOURNEY_CREATE_DISABLED`，不建版本、不寫紀錄，旅程一律經草稿送審。第二版（BE-08）起生效，第一版不讀此變數 |

### §3.5 停止 `POST /api/v1/journeys/{journey_id}/stop`

- Request：`{ "reason" }`（1–200 字）；成功 `200` `JourneyDetail`（`status` = `ABORTED`、`stopped_by` = 呼叫者）；已停止再停 → `200`（不改原因）；`DRAFT` → `409` `JOURNEY_NOT_PUBLISHED`（要移除未發佈的旅程用 §3.6 刪除）；是否需審核見 §3.3 第 2 列
- 效果（spec 05 §5 旅程層）：立即不再接受新進入；未推送的發送與已推送未送出的發送都取消（`DeliveryStatus` = `CANCELLED`、`cancel_reason` = `JOURNEY_STOPPED`），每則在該 Enrollment 的發送紀錄（`journey-engine.md` §4 `delivery_history`、`/deliveries`）留一筆，含停止前已走完、訊息仍待送的 Enrollment；進行中的 Enrollment 由背景轉 `ABORTED`（`termination_reason` 含停止原因），完成時間取決於數量，不同步等待；不可恢復

### §3.6 刪除旅程 `DELETE /api/v1/journeys/{journey_id}`（#276）

- 只限從未發佈（`status` = `DRAFT`）的旅程；已發佈過的（`ACTIVE`／`ABORTED`）不可刪，只能捨棄草稿（§3）、停止（§3.5）。角色見 `auth.md` §2（`EDITOR` 以上、只收 session；不限建立者）；不經審核
- 檢查順序（同一交易、先鎖旅程列）：不存在或已刪除 → `404` `JOURNEY_NOT_FOUND`；`status` ≠ `DRAFT` → `409` `JOURNEY_PUBLISHED`；有 `PENDING` 審核 → `409` `DRAFT_IN_REVIEW`（被退回、已撤回的審核不擋）
- 效果：旅程連同草稿與畫布座標從此不可見：列表（含 `?review_status=`）不再出現；`GET` 旅程、草稿、`/reviews` 與其他 `/journeys/{journey_id}/…` 端點（含寫入、journey-engine §3.1 帶此 `journey_id`）一律 `404`（審核動作 `REVIEW_NOT_FOUND`，其餘 `JOURNEY_NOT_FOUND`）；再刪一次也是 `404`。沒有復原 API
- 紀錄：後端記下刪除者與時間（不在 API 回應中）；既有審核紀錄保留不刪（§3.2「不可修改或刪除」），只是不再能經 API 讀到；不新增 `Review`（`action` 仍只有 `PUBLISH`）
- 併發：與草稿存檔、送審、核准、§3.1 同步、停止都以同一旅程列的鎖排隊，後到者看到前者的結果（例：先刪後存草稿 → `404`；先送審後刪 → `409` `DRAFT_IN_REVIEW`；金鑰先建立版本後刪 → `409` `JOURNEY_PUBLISHED`）；刪除不帶 `revision`，別人剛存的草稿一併刪除

## §4 第二版支援的節點與條件

| `type` | `config` 必填 | `outputs` 必填 |
|---|---|---|
| v0.1.0 五種 | journey-engine §3.1（`profile_filter` 自 v0.5.0 支援，§4.2） | 同左 |
| `AudienceSourceNode`（v0.5.0，進入受眾就觸發） | `segment_id`；`mode` = `ON_ENTER`（省略同）；`debounce`（期間 `P<n>D`／`PT<n>H`，1 小時–365 天；省略 = `P1D`） | `next` |
| `EventSourceNode` 的 `event_filter` | 選填（D-085；`WaitForEventNode` 同，D-087）：`null`／省略 = 不篩選；否則為下方條件樹子集，葉節點 `field` 只能是 `properties.<鍵>`（欄位根見下方「條件欄位的根」） | — |
| `WaitForEventNode` | `event_name`；`timeout`（正 Duration 或 `null` = 不逾時）；`event_filter`（選填，D-087：規則同 `EventSourceNode` 那列；不符合篩選的事件不算等到，繼續等到逾時） | `occurred`；`timeout` 不為 `null` 時 `timeout` 必填 |
| `ConditionNode` | `condition`（下表子集） | `yes` `no` |
| `SplitTestNode` | `variants`（2–10 個；`port` snake_case、`weight` 正整數、總和 100、`label`；至多一個 `is_control`）；`assignment_seed` 省略或 `STABLE` | 每個 `variants[].port` |
| `MergeNode` | — | `next` |
| `ExitNode` | `reason`（1–200 字） | — |
| `GoalNode` | `goal_id` | — |

- 條件樹子集（spec 06 §2～§4）：根可以是群組或單一葉節點；群組 `op` = `AND` `OR` `NOT`（`NOT` 恰一個子節點），群組層數 ≤ 5（算法見 `audience.md` §1；`condition`、每個 `event_filter` 各自從自己的根起算）；葉節點支援 `type: "attribute"`，`field` 依下條；`ConditionNode.condition` 自 v0.5.0 另支援 `segment` 葉節點（§4.2）；`operator` = `EQ` `NEQ` `IN` `NOT_IN` `GT` `GTE` `LT` `LTE` `CONTAINS` `IS_NULL` `IS_NOT_NULL`；`behavior` 葉節點（請改建成受眾再引用）與其他位置的 `segment` 葉節點 → 驗證錯誤
- 條件欄位的根（兩種寫法對應不同的判斷對象，不是同一件事的兩種寫法）：
  | 用在哪裡 | 判斷對象 | `field` 寫法 |
  |---|---|---|
  | `EventSourceNode`／`WaitForEventNode` 的 `event_filter`（D-085、D-087） | 正在比對的那一筆事件（事件本身） | `properties.<鍵>`（事件的 `properties`）；不可用客戶屬性 |
  | `ConditionNode.condition`、`settings.global_exit` 的 `attribute` 葉節點 | 這筆旅程進度：客戶屬性＋觸發事件（建立 Enrollment 的那筆，journey-engine `EnrollmentDetail.trigger_snapshot`） | 客戶屬性鍵（不加前綴）或 `trigger.properties.<鍵>` |
  - `<鍵>` 與客戶屬性鍵皆符合 `^[a-z][a-z0-9_]*$`；不合 = `validate` 錯誤
- 比較語意（v0.5.0 起前端依 `fields.md` 的 `data_type`、`journey_operators` 決定可選的比較與輸入方式；引擎仍只看實際 JSON 值，字典型別不符不擋送審；送出時 `value` 的 JSON 型別依 `data_type`，不依運算子：`NUMBER` 送 number（含 `EQ`、`NEQ`）、`BOOLEAN` 送 boolean、其他送 string；`IN`／`NOT_IN` 為該型別的陣列）：`GT` `GTE` `LT` `LTE` 只在實際值與 `value` 都是 number 時比較；`EQ` `NEQ` `IN` `NOT_IN` 以 JSON 值相等比較（`500` 與 `"500"` 不相等）；`CONTAINS` = 實際值為字串且包含 `value`，或為陣列且含 `value`（v0.5.0 起 `value` 為字串、陣列元素為 number 時依數值比較，同 `audience.md` §3「`ARRAY` 的元素比對」；`value` 為 number 時仍只符合 number 元素）；欄位不存在或為 `null` 時 `IS_NULL` 成立、`IS_NOT_NULL` 不成立，其他運算子一律不成立（含 `NEQ`、`NOT_IN`）；型別不合 = 不成立，不報錯
- 條件的驗證錯誤：`Issue.field` 指到出錯的那一層，路徑 = `definition.nodes[<陣列索引>].config.<event_filter｜condition>` 接每層 `.children[<n>]`，葉節點再接 `.field`／`.operator`／`.value`／`.type`，群組接 `.op`／`.children`（例 `definition.nodes[0].config.event_filter.children[1].value`）；節點以陣列索引定位，`node_id` 另外帶出
- `settings` 支援：`reentry`（spec 03 §3，五種 `mode`；省略 = `UNLIMITED`）；`goal`（`condition` 只支援 `{ "type": "event", "event" }`）；`global_exit`（條件為 `event`〔`since` 只支援 `ENROLLMENT`〕或上列 `attribute` 葉節點）；其他鍵存而不用
- 訊息節點的管道與範本：本版**沒有**清單、預覽 API（沒有範本／管道資料表，spec 03 §6 規則 10、11 不執行）。`SendMessageNode.config.template_id`、`channel_id` 由使用者手動輸入：去前後空白後 1–100 字、符合 `^[A-Za-z0-9_.:-]+$`，不合 = `validate` 錯誤；發送一律經 Mock 通道（journey-engine §4.1 `channel_type` = `MOCK`）。清單 API 等真實通道（v0.6.0 LINE，D-059）再定。訊息類型 `message_type` 見 §4.4
- 欄位與事件來源（v0.5.0，D-101）：事件名稱與條件欄位一律從 `fields.md` 的 `ACTIVE` 項目下拉選，前端不提供手動輸入；規則見 §4.2「字典檢查」
- 條件欄位建議清單（v0.5.0 起前端不再使用，端點保留到下一版移除）`GET /api/v1/journeys/field-keys?event_name=<名稱>`（選填；角色同 §2）→ `200` `{ "profile_attributes": string[], "event_properties": string[], "as_of" }`：`profile_attributes` = 任取 1000 位客戶的 `attributes` 鍵聯集；`event_properties` = 帶 `event_name` 時該事件最近 1000 筆 `properties` 的鍵聯集（`ix_event_name_time`），未帶為 `[]`；皆字母序。只是建議、不保證完整
- 迴圈：允許，但每個強連通分量須含 `WaitDelayNode` 或 `WaitForEventNode`（spec 03 §6 規則 7）
- `EnrollmentStatus` 本版會出現 `GOAL_MET` `EXITED` `ABORTED`；`TraceEntry.out_port` 會出現各節點的出口名

### §4.1 比較語意的測試向量（前後端共用）

上方「比較語意」的範例，引擎（`ConditionEvaluator`）與前端條件試算（只在瀏覽器判斷、不呼叫 API）都要得到同一結果；單一葉節點，`actual` 為欄位實際的 JSON 值，「—」= 欄位不存在。試算的樣本輸入怎麼轉成 JSON 型別由前端決定（v0.5.0 起依欄位的 `data_type`，同上），本表只定轉換後的判斷。受眾的條件依欄位型別判斷，資料型別不符時與本表不同（例向量 9），差異全列在 `audience.md` §3，本表不因此改變。

| # | `actual` | `operator` | `value` | 結果 | 說明 |
|---|---|---|---|---|---|
| 1 | `600` | `GT` | `500` | 成立 | |
| 2 | `500` | `GT` | `500` | 不成立 | 剛好等於不算大於 |
| 3 | `500` | `GTE` | `500` | 成立 | |
| 4 | `400` | `LT` | `500` | 成立 | |
| 5 | `500.0` | `EQ` | `500` | 成立 | 數字依數值比較 |
| 6 | `"600"` | `GT` | `500` | 不成立 | 字串不比大小 |
| 7 | `600` | `GT` | `"500"` | 不成立 | 同上 |
| 8 | `"500"` | `EQ` | `500` | 不成立 | 型別不同即不相等 |
| 9 | `"500"` | `NEQ` | `500` | 成立 | 同上 |
| 10 | `"Gold"` | `EQ` | `"gold"` | 不成立 | 分大小寫、不去空白 |
| 11 | `"gold"` | `IN` | `["gold", "vip"]` | 成立 | |
| 12 | `500` | `IN` | `["500"]` | 不成立 | 逐項依 `EQ` 規則 |
| 13 | `"silver"` | `NOT_IN` | `["gold", "vip"]` | 成立 | |
| 14 | `"hello world"` | `CONTAINS` | `"world"` | 成立 | 字串包含，分大小寫 |
| 15 | `["a", "b"]` | `CONTAINS` | `"a"` | 成立 | 陣列含此值 |
| 16 | `600` | `CONTAINS` | `"6"` | 不成立 | 數字不做包含 |
| 17 | `true` | `EQ` | `"true"` | 不成立 | 布林與字串不同 |
| 18 | — | `IS_NULL` | — | 成立 | |
| 19 | `null` | `IS_NULL` | — | 成立 | |
| 20 | `""` | `IS_NULL` | — | 不成立 | 空字串不是空值 |
| 21 | — | `IS_NOT_NULL` | — | 不成立 | |
| 22 | — | `NEQ` | `"gold"` | 不成立 | 缺值時只有 `IS_NULL` 成立 |
| 23 | — | `NOT_IN` | `["gold"]` | 不成立 | 同上 |
| 24 | — | `GT` | `500` | 不成立 | 同上 |
| 25 | — | `NOT` 群組包 `EQ` | `"gold"` | 成立 | 內層不成立，`NOT` 翻成成立（與 #22 不同） |
| 26 | `[5, 7]` | `CONTAINS` | `"5"` | 成立 | v0.5.0：陣列元素是數字時依數值比較 |
| 27 | `[5.0]` | `CONTAINS` | `"5"` | 成立 | 同上 |
| 28 | `[5]` | `CONTAINS` | `"abc"` | 不成立 | 不是數字寫法 |
| 29 | `["1"]` | `CONTAINS` | `1` | 不成立 | 反過來不轉換 |

### §4.2 受眾接旅程（v0.5.0，D-100、D-101；受眾本身見 `audience.md`）

| 用法 | 設定 | 行為 |
|---|---|---|
| 事件觸發限定受眾 | `EventSourceNode.config.profile_filter` = `null` 或單一葉節點 `{ "type": "segment", "segment_id", "is_member" }`（其他形狀 → 驗證錯誤） | 事件派發時判斷；與 `event_filter` 都要符合才建旅程進度。觸發的那筆事件已計入行為條件。查詢失敗算派發失敗，照事件派發重試（§4.4 的表） |
| 旅程中途判斷 | `ConditionNode.condition` 內的 `segment` 葉節點，可與 `attribute` 混用 | 走到節點當下判斷；`evaluated.segment_memberships` = `{ "<segment_id>": bool }`（明文，屬 journey-engine §4.4 引擎鍵） |
| 進入受眾就觸發 | `AudienceSourceNode` | 見下 |

**進入受眾就觸發**

| # | 規則 |
|---|---|
| 1 | 核准（或金鑰建立版本）當下已在受眾內的人記為「已在內」，不建旅程進度；這一步與建立版本同一交易，計算逾時 → `503` `AUDIENCE_QUERY_TIMEOUT`，版本不建立、審核維持 `PENDING` |
| 2 | 之後每 `CDP_AUDIENCE_SCAN_INTERVAL` 重算一次，從不在變成在的人各建一筆旅程進度，綁定當下最新版本（單次人數超過門檻時先暫停，§4.3）；兩次重算之間進出的人不算 |
| 3 | 抖動抑制：距上次進入觸發（或第 1 條記為「已在內」的時間）未滿 `debounce` 又進入 → 不觸發，也不補；要再離開、於期滿後再進入才觸發。之後仍套用 `settings.reentry` |
| 4 | 已觸發（含管理員已放行，§4.3）、還沒建立旅程進度的人照常建立，之後離開受眾也一樣（仍套用 `settings.reentry`；例外只有第 6 條）；建立失敗會一直重試，不會重複建立。還沒建立前又觸發一次 → 併成一筆 |
| 5 | 發新版：同一節點 `id`、受眾與固定版本都沒變 → 延續原本的進出紀錄；任一改變 → 以核准當下重新套用第 1 條。兩種情況下，第 4 條的人都照常建立並綁定最新版本，不論在不在新的受眾內；在新受眾內的同時記為「已在內」，建立後不會因為這次發佈再觸發 |
| 6 | 停止旅程，或新版本移除這個入口（節點）→ 不再重算、尚未建立的不再建立；之後把同一個入口加回來也不補，以加回那次核准當下重新套用第 1 條 |
| 7 | 軌跡：`trigger_snapshot` 的 `source_type` = `AUDIENCE`、`event_name` = `audience_entered`、`event_id` = 後端產生的 ULID、`occurred_at` = 重算時間、`properties` = `{}`；第一筆 `evaluated` 含 `segment_id`、`segment_version`（明文） |
| 8 | 不能搭配 `settings.reentry` 的 `DEDUP_KEY`、`DEDUP_KEY_WITH_COOLDOWN`（沒有事件屬性可去重）→ 驗證錯誤；可與 `EventSourceNode` 並存於 `StartNode.next` |

**固定版本**：送審時記下這份草稿用到的受眾（含間接引用）當下的最新版本，核准時用同一份建立版本；之後受眾再改，已上線與送審中的旅程都不變，要套用須重新送審。金鑰建立版本以建立當下為準。用到的受眾已刪除 → 驗證錯誤。

**送審前人數** `GET /api/v1/journeys/{journey_id}/draft/audience-counts`（角色同 §2）→ `200` `{ "items": [ { "node_id", "segment_id", "name", "version", "count" } ], "cancelled_holds", "as_of" }`（`cancelled_holds` 見 §4.3）：每個 `AudienceSourceNode` 一筆 = 現在已在受眾內、不會進入的人數：這個入口已觸發或已放行、還沒建立的人（上表第 4 條）會進入，所以**不算**；等待放行的人照算，發佈會不會取消他們看 `cancelled_holds`；草稿送審中用固定的版本，否則用最新版本；沒有這種節點 = `[]`；錯誤 `404` `JOURNEY_NOT_FOUND`／`DRAFT_NOT_FOUND`、`503` `AUDIENCE_QUERY_TIMEOUT`（每個入口各算一次，上限同 `audience.md` §2；任何一個逾時就整個回 `503`）。節點還沒選受眾或受眾已刪除的略過。

**字典檢查**（`validate`、送審、核准；存草稿不擋；金鑰建立版本不查，D-061）

| 位置 | 必須 `ACTIVE` |
|---|---|
| `event_name`、`settings.goal`／`global_exit` 的 `event` | 事件 |
| `event_filter` 的 `properties.<鍵>` | 該節點事件的屬性 |
| `trigger.properties.<鍵>` | 任一 `EventSourceNode` 的事件的屬性 |
| 客戶屬性鍵 | 客戶屬性 |

同一旅程線上版本已在用、後來才停用的可沿用（`fields.md` §4）。不符 → `Issue`（`rule` = `null`，`message` 寫明需請管理員到欄位管理啟用）。例外：`trigger.properties.<鍵>`（條件節點、`global_exit` 的屬性條件）而旅程沒有任何進入事件可以比對時，`message` 改寫下一步、不帶欄位代碼；錯誤碼、`field`、`node_id`、`rule` 不變。看旅程全部的入口節點，依序判斷，符合就不往下看：

| 順序 | 情況 | `message` |
|---|---|---|
| 1 | 至少一個 `EventSourceNode` 選了事件（有沒有受眾入口都一樣） | 不是例外：那些事件都沒有這個屬性時，照原本的寫法 |
| 2 | 沒有 `EventSourceNode`，有 `AudienceSourceNode` | 條件用到事件的屬性，但這個旅程用受眾進入，沒有事件可以比對。請改選客戶資料的欄位，或移除這個條件。 |
| 3 | 其他（`EventSourceNode` 都還沒選事件，或還沒有入口節點） | 條件用到事件的屬性，但還沒選進入旅程的事件。請先選事件。 |

`RESTRICTED` 欄位在 `validate`、送審時依呼叫者角色檢查（`fields.md` §3）。

### §4.3 大量進入時暫停入口（v0.5.0，D-108）

單次重算裡，一個 `AudienceSourceNode` 會觸發的人數（已扣除 §4.2 第 3 條抑制的人）**大於** `CDP_AUDIENCE_ENTRY_HOLD_THRESHOLD`（整數 ≥ 1，預設 1000）→ 這批人全部不建旅程進度，入口暫停，等管理員放行或略過。發佈當下記為「已在內」的人不計；同一旅程的其他入口與已在旅程裡的人不受影響。

| 情況 | 規則 |
|---|---|
| 暫停期間新進入受眾的人 | 不論多少都併入等待名單，不自動進旅程 |
| 暫停期間離開受眾的人 | 移出等待名單，不算觸發過（不受抖動抑制）；再進入就再併入 |
| 多次超過門檻 | 同一入口最多一筆暫停，人數隨每次重算更新；名單變少（含 0）也維持暫停，等管理員處理 |
| 放行 | 等待名單的人全部建旅程進度（不再比門檻），綁定建立當下的最新版本；還沒建完就發新版或停止，依 §4.2 第 4～6 條；抖動抑制從放行時起算；仍套用 `settings.reentry` |
| 略過 | 等待名單的人改記為「已在內」，不建旅程進度，抖動抑制從略過時起算；之後離開、期滿再進入才會觸發 |
| 放行或略過之後 | 入口恢復，下次重算重新比門檻 |
| 發新版 | §4.2 第 5 條「延續」的入口：暫停與等待名單照舊；重新起算、或節點被移除的：暫停轉 `CANCELLED`，等待名單的人依第 1 條處理，不進旅程 |
| 停止旅程 | 暫停轉 `CANCELLED`，等待名單的人不進旅程 |

| `EntryHold` 欄位 | 型別 | 規則 |
|---|---|---|
| `hold_id` | string（ULID） | |
| `journey_id` `journey_name` `node_id` `node_name` | string（`node_name` 可為 `null`） | 名稱為目前最新版本的；節點已移除時為暫停當時的 |
| `segment_id` `segment_name` `segment_version` | string、string、int | |
| `status` | enum | `OPEN`（等待處理）`RELEASED`（已放行）`SKIPPED`（已略過）`CANCELLED`（停止或發新版造成） |
| `waiting_count` | int | `OPEN`：等待名單目前人數；其他：結束當下的人數 |
| `threshold` | int | 觸發暫停時的門檻 |
| `held_at` `updated_at` | time | 開始暫停；最近一次重算更新的時間 |
| `resolved_by` `resolved_at` | `UserRef` \| null、time \| null | 放行、略過的人；結束的時間（含取消）。`OPEN` 兩者皆 `null`；`RELEASED` `SKIPPED` `CANCELLED` 的 `resolved_at` 必有值；`resolved_by` 在管理金鑰操作與 `CANCELLED` 為 `null` |
| `note` | string \| null | 放行或略過時的說明，≤ 200 字，沒填為 `null`；`CANCELLED` 必有值，畫面直接顯示，為下列之一（白話中文，不含任何 ID、代碼）：「旅程已停止，等待的客戶不會進入。」「新版本改了這個入口的受眾，等待的客戶不會進入。」「新版本拿掉了這個入口，等待的客戶不會進入。」 |

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| GET | `/api/v1/entry-holds` | `status`（逗號分隔，預設 `OPEN`）、`journey_id`（選填）、`cursor`、`limit`（1–100，預設 20） | `200` `Page<EntryHold>`＋`open_count`（全部 `OPEN` 筆數，不受篩選影響）；依 `held_at` 新到舊 | `400` |
| GET | `/api/v1/entry-holds/{hold_id}` | — | `200` `EntryHold` | `404` `ENTRY_HOLD_NOT_FOUND` |
| POST | `/api/v1/entry-holds/{hold_id}/release` | `waiting_count`（管理員看到的人數，必填）、`note`? | `200` `EntryHold`（`RELEASED`）；旅程進度由背景逐筆建立 | `400`、`404`、`409` `ENTRY_HOLD_CHANGED`（目前人數比 `waiting_count` 多）／`ENTRY_HOLD_CLOSED`（不是 `OPEN`） |
| POST | `/api/v1/entry-holds/{hold_id}/skip` | 同上 | `200` `EntryHold`（`SKIPPED`） | 同上 |

- `waiting_count` 為整數 ≥ 0；放行與略過都接受 0。目前人數 ≤ `waiting_count` 就成功，處理的是當下的等待名單，回應的 `waiting_count` 為實際人數。目前人數為 0 時照樣轉 `RELEASED`／`SKIPPED`、入口恢復，不建任何旅程進度；帶 0 但目前已有人 → `409` `ENTRY_HOLD_CHANGED`
- 四個端點都只有 `ADMIN`（含管理金鑰）。紀錄不提供刪除；已刪除的旅程不列出、以 `hold_id` 查為 `404`
- 管理員從哪裡知道：`open_count` 供導覽或旅程列表顯示待處理數（前端在載入頁面時查，沒有推播或寄信）；旅程列表與旅程頁看 `has_entry_hold`（§1），旅程頁再以 `journey_id` 查明細。開始暫停時後端另記 `log.warn`（只含 ID 與人數）
- 送審前人數（§4.2）的回應另帶 `cancelled_holds`：`{ "node_id", "waiting_count" }[]`，發佈這份草稿會取消的暫停與人數（沒有為 `[]`），讓送審與核准的人知道這些人不會進旅程

### §4.4 訊息類型與封鎖（v0.5.0，D-102、D-103；「被封鎖」見 `suppression.md` §1）

`SendMessageNode.config.message_type`：`MARKETING`（行銷訊息）｜`TRANSACTIONAL`（交易通知：訂單、出貨、驗證碼）；省略或 `null` = `MARKETING`，其他值 → 驗證錯誤（`Issue.field` 接 `.config.message_type`；金鑰建立版本同樣檢查）。§4.4 上線前建立的版本與草稿一律是 `MARKETING`。

| 客戶在封鎖名單 | `MARKETING` | `TRANSACTIONAL` |
|---|---|---|
| 是 | 不發，沒有例外 | 照發 |
| 否（含不知道有沒有同意） | 照發 | 照發 |

**檢查兩次**

| 時間點 | 被封鎖時 | 旅程接著怎麼走 |
|---|---|---|
| 走到發送節點 | 不排入發送；軌跡 `out_port` = `skipped`、`decision_reason` 說明客戶在封鎖名單，`evaluated` 含 `message_type`、`skip_reason`（明文，屬 journey-engine §4.4 引擎鍵）；發送紀錄留一筆 `SKIPPED`、`skip_reason` = `SUPPRESSED` | 走 `outputs.skipped`；沒接線就走 `outputs.sent` 的下一步，`out_port` 仍記 `skipped` |
| 真正送出前（已排入、還沒交給通道） | 不送；發送紀錄 `SKIPPED`、`SUPPRESSED` | 不回頭：旅程早已走 `sent`，軌跡不改，有沒有送出以發送紀錄為準 |

- 封鎖的寫入（`suppression.md` §3～§5，或讓識別碼歸到客戶的寫入）成功回應之後才開始「送出前」檢查的訊息，一定不送；檢查之後才封鎖的那一則可能送出、收不回，記 `SENT`。送出失敗後重試會重新檢查
- 走到節點時被擋、之後解除封鎖：不補送。走到節點時沒被封鎖、送出前被封鎖又解除：以送出前那次檢查為準
- 封鎖只影響發送：照常進旅程、照常判斷受眾；停止（§3.5）與中途結束的取消對兩種類型都有效，且先於封鎖判斷（`CANCELLED`，不是 `SKIPPED`）
- 查封鎖時資料庫出錯 → 不送，不會當成沒被封鎖。暫時性錯誤（逾時、鎖、連線中斷）都會重試；怎麼重試、有沒有次數上限，看當時是哪一段在處理（下表）；其他錯誤不重試，照既有的節點失敗、佇列失敗處理（執行節點時的其他錯誤都是這樣，不只查封鎖）

| 出錯時正在 | 怎麼重試 | 一直失敗的話 |
|---|---|---|
| 事件派發：事件讓客戶進入旅程，或等到了事件，接著一路走到發送節點 | 整段退回，隔一段時間再試，**次數有上限**（`ENGINE_DISPATCH_MAX_ATTEMPTS`，D-024）。資料庫整個連不上、交易提交不了時**不計次**，恢復後照常派發（spec 07 §11 規則 5） | 次數用完就放棄這個事件：原本會因它進旅程的不進；正在等它的當作沒等到，到時走逾時，沒設逾時就繼續等。其他已處理成功的旅程不受影響（D-026） |
| 節點推進：等待到期後走到發送節點 | 停在原本的等待，隔一段時間再試，沒有次數上限 | 一直停在那裡，恢復後接著走 |
| 進入受眾就觸發：建立旅程進度後走到發送節點 | §4.2 第 4 條，沒有次數上限 | 恢復後照常進旅程 |
| 佇列：真正送出前 | 放回佇列再試，沒有次數上限 | 恢復後重新檢查封鎖再決定送不送 |

事件派發那一列（含次數上限）不只適用於查封鎖：入口判斷受眾（§4.2）、建立旅程進度、推進或結束旅程進度時的查詢或寫入失敗也一樣（執行節點時的非暫時性錯誤除外，見上）。例外：派發時找出事件是哪些旅程的入口、讀旅程定義、找出並鎖住這位客戶進行中的旅程進度，這幾個查詢遇到資料庫錯誤、或找到的旅程進度讀不出來時，跟「交易提交不了」一樣整段退回、**不計次**，下一輪再試；沒好之前，排在後面的事件也跟著等。

**給審核者的提示**：`TransactionalNode` = `{ "node_id", "node_name"（string | null）, "template_id", "channel_id", "change" }`，依 `nodes` 順序列出送審內容裡全部的 `TRANSACTIONAL` 節點。`change` 跟 `base_version`（送審當下的最新版本）的同一節點 `id` 比：

| `change` | 何時 |
|---|---|
| `NEW` | 還沒有版本、那一版沒有這個發送節點，或那時是行銷 |
| `CHANGED` | 那時就是交易通知，但 `template_id` 或 `channel_id` 不同 |
| `UNCHANGED` | 都一樣 |

送審（`Review`）與送審前（`ValidationReport`）都帶；核准的 API 不變，只提示、不另外擋。金鑰建立版本的紀錄（§3.3 第 3 列）也帶，跟前一版比。

## §5 節點統計（第二版） `GET /api/v1/journeys/{journey_id}/versions/{version}/node-stats`

- 角色同 §2；無 query 參數；錯誤：`404` `JOURNEY_NOT_FOUND`（旅程或版本不存在；`DRAFT` 旅程沒有版本）、`400`（`version` 不是正整數）
- `200` `NodeStats`：`{ "journey_id", "version", "items": NodeStat[], "as_of" }`；`items` 依該版本 `nodes` 陣列順序，**每個節點都列**（沒人經過的為 0，`StartNode` 除外：它不寫軌跡，不列）
- 範圍：綁定此 `version` 的全部 Enrollment（含已結束），不分時間區間；即時計算，不快取（`as_of` = 計算時間）

| `NodeStat` 欄位 | 型別 | 定義（以 `node_trace` 與 `enrollment_record` 計） |
|---|---|---|
| `node_id` | string | |
| `entered` | int | 曾進入此節點的 Enrollment 數（同一 Enrollment 繞迴圈多次只算 1）＝畫面上的「人數」 |
| `visits` | int | 進入次數（軌跡列數；無迴圈時 = `entered`） |
| `current` | int | 目前停在此節點、尚未結束的 Enrollment 數（`status` 非終態且 `current_node_id` = 此節點） |
| `out_ports` | `{ [port]: int }` | 已離開的軌跡列依 `out_port` 計數；只列出現過的出口；終點節點為 `{}` |

- 終點節點（`EndNode` `ExitNode` `GoalNode`）的 `entered` = 在此結束的 Enrollment 數；中途結束者（停止的 `ABORTED`、`goal`／`global_exit` 造成的 `GOAL_MET`／`EXITED`）計入最後所在節點的 `entered`，不計入任何 `current`
- 只有計數，不含客戶資料、不遮罩
- 發送節點的 `out_ports.sent` = 走到時沒被擋、已排入發送的次數，不等於送達；送出前才被封鎖擋下的仍算在 `sent`（§4.4）

## §6 範例

`GET /api/v1/journeys/01JCXYZJOURNEY0000000001/versions/2` → `200`

```json
{ "journey_id": "01JCXYZJOURNEY0000000001", "version": 2, "name": "棄單挽回", "description": null,
  "settings": {}, "entry_node": "start_1", "published_at": "2026-10-18T01:00:00Z", "layout": null,
  "nodes": [ { "id": "start_1", "type": "StartNode", "name": null, "config": {}, "outputs": { "next": "src_1" } },
    { "id": "src_1", "type": "EventSourceNode", "name": "加入購物車", "config": { "event_name": "cart_item_added" }, "outputs": { "next": "wait_1" } },
    { "id": "wait_1", "type": "WaitDelayNode", "name": "等 3 天", "config": { "duration": "P3D" }, "outputs": { "next": "end_1" } },
    { "id": "end_1", "type": "EndNode", "name": null, "config": {}, "outputs": {} } ] }
```

`PUT /api/v1/journeys/01JCXYZJOURNEY0000000001/draft` `{ "revision": 3, … }`（目前為 4）→ `409` `DRAFT_CONFLICT`

`POST /api/v1/journeys/01JCXYZJOURNEY0000000001/reviews/01JD0REVIEW00000000000001/reject` `{ "reason": "等待時間請改為 2 天" }` → `200`

```json
{ "review_id": "01JD0REVIEW00000000000001", "journey_id": "01JCXYZJOURNEY0000000001", "action": "PUBLISH", "status": "REJECTED",
  "revision": 5, "base_version": 2, "note": null,
  "submitted_by": { "user_id": "01JD0USER0000000000000001", "display_name": "營運小組" }, "submitted_at": "2026-11-02T03:00:00Z",
  "decided_by": { "user_id": "01JD0USER0000000000000002", "display_name": "行銷主管" }, "decided_at": "2026-11-02T05:30:00Z",
  "reason": "等待時間請改為 2 天", "version": null, "transactional_nodes": [] }
```

`GET /api/v1/journeys/01JCXYZJOURNEY0000000001/draft` → `200`

```json
{ "journey_id": "01JCXYZJOURNEY0000000001", "revision": 4,
  "definition": { "name": "棄單挽回", "description": null, "settings": {}, "entry_node": "start_1", "nodes": [ "…同 JourneyVersion.nodes…" ] },
  "layout": { "nodes": { "start_1": { "x": 0, "y": 0 }, "src_1": { "x": 240, "y": 0 } } },
  "updated_at": "2026-11-02T02:50:00Z", "updated_by": { "user_id": "01JD0USER0000000000000001", "display_name": "營運小組" },
  "latest_review": null }
```

`DELETE /api/v1/journeys/01JCXYZJOURNEY0000000001`（`status` = `ACTIVE`）→ `409` `JOURNEY_PUBLISHED`

核准頁讀到的 `Review`（節錄）：`"base_version": 2, "transactional_nodes": [ { "node_id": "send_ship", "node_name": "出貨通知", "template_id": "tpl_ship", "channel_id": "mock_default", "change": "NEW" } ]`

`POST /api/v1/journeys/01JCXYZJOURNEY0000000001/draft/validate` → `200`

```json
{ "valid": false,
  "errors": [ { "field": "definition.nodes[3].outputs.no", "message": "「是 VIP？」的「否」出口還沒有連線。", "rule": 4, "node_id": "cond_vip" },
              { "field": "definition.nodes[5]", "message": "迴圈 send_c、merge_d 中沒有等待節點，會無限循環。", "rule": 7, "node_id": "send_c" } ],
  "warnings": [ { "field": "definition.settings.goal", "message": "旅程沒有設定目標，也沒有目標節點。", "rule": 13, "node_id": null } ],
  "transactional_nodes": [] }
```

`GET /api/v1/journeys/01JCXYZJOURNEY0000000001/versions/2/node-stats` → `200`

```json
{ "journey_id": "01JCXYZJOURNEY0000000001", "version": 2, "as_of": "2026-11-07T03:00:00Z",
  "items": [ { "node_id": "src_1", "entered": 120, "visits": 120, "current": 0, "out_ports": { "next": 120 } },
             { "node_id": "wait_1", "entered": 120, "visits": 120, "current": 30, "out_ports": { "next": 90 } },
             { "node_id": "cond_vip", "entered": 90, "visits": 90, "current": 0, "out_ports": { "yes": 20, "no": 70 } },
             { "node_id": "end_1", "entered": 0, "visits": 0, "current": 0, "out_ports": {} } ] }
```
