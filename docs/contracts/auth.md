# 契約：登入、使用者與角色（v2，v0.2.0；單一租戶 D-051）

<!-- 前後端唯一的真相。設計取捨見 docs/design/DESIGN-03.md、DESIGN-05.md（v0.3.0 #152、#153）、login-proxy.md（§3 來源 IP，D-091）、journey-delete.md（§2 刪除旅程）；取代 journey-engine.md §1.1、§1.2（BE-06 合併起生效） -->

- Base URL、JSON 慣例、時間、`X-Request-Id`、錯誤格式：同 `journey-engine.md` §1、§5
- 跨域：不開 CORS（同源經 proxy）
- 單一租戶（D-051）：一套環境 = 一家公司；沒有工作區、沒有租戶標頭；沒有 `tenant_id`，同 `journey-engine.md` §1

## §1 憑證

| 憑證 | 怎麼帶 | 角色 |
|---|---|---|
| 攝取金鑰（D-019） | `Authorization: Bearer <金鑰>`，金鑰 = 環境變數 `CDP_INGEST_API_KEY` | `INGEST` |
| 管理金鑰 | `Authorization: Bearer <金鑰>`，金鑰 = 環境變數 `CDP_ADMIN_API_KEY` | 等同使用者角色 `ADMIN`（腳本、demo-seed、開第一個帳號） |
| 使用者 session | cookie `CDP_SESSION`（§3 登入取得） | 該使用者目前的角色 `VIEWER`／`EDITOR`／`ADMIN` |

- 金鑰強度（v0.3.0 起，#152）：兩把金鑰去前後空白後須 ≥ 32 字元、不含 `CHANGE_ME`（不分大小寫）、彼此不同；任一不符 → 後端拒絕啟動，錯誤訊息只寫變數名稱與哪條不符，不印值
- 帶了 `Authorization` 就只看它、不看 cookie
- 先驗認證、再驗 CSRF（§1.1）、再驗角色、最後驗輸入：未認證 `401` `UNAUTHENTICATED`；角色不足 `403` `FORBIDDEN`
- session 每個請求都以當下的使用者資料判斷：使用者被停用 → 下一個請求即 `401`；角色變更 → 下一個請求即生效；管理員重設其密碼 → 該使用者所有 session 下一個請求即 `401`（§4，D-071）

### §1.1 CSRF（session 的寫入請求）

- session 呼叫非 `GET` 的 API（`/auth/login`、`/auth/logout` 除外）須帶標頭 `X-XSRF-TOKEN`，值 = cookie `XSRF-TOKEN`（`Path=/`、非 HttpOnly、`Secure`、`SameSite=Strict`）；前端每次送出前讀 cookie 當下的值，不快取
- 登入、登出成功會使舊值失效（回應可能清除該 cookie）；前端登入成功後先呼叫 `GET /api/v1/auth/me`，其回應一定帶新的 `XSRF-TOKEN`；其他回應也可能更新它
- 缺或不符（含只帶標頭、沒有 cookie）→ `403` `CSRF_INVALID`（前端重呼 `/auth/me` 取新值後重試一次）；未認證的請求不檢查 CSRF，照上方回 `401`
- Bearer 請求不檢查 CSRF

## §2 角色矩陣（`✓` = 可用；`ADMIN` ⊇ `EDITOR` ⊇ `VIEWER`；管理金鑰同 `ADMIN`）

| API | `INGEST` | `VIEWER` | `EDITOR` | `ADMIN` |
|---|---|---|---|---|
| `POST /api/v1/events`、`/events/batch`（journey-engine §3.2） | ✓ | | | |
| `PUT /api/v1/profiles/{id}`（profiles §2） | ✓ | | | ✓（僅管理金鑰；session 不可） |
| `GET /api/v1/enrollments*`（journey-engine §4）、`GET /api/v1/profiles*`（profiles §3）、`GET /api/v1/journeys*`（journeys §2；第二版含草稿與審核紀錄） | | ✓ | ✓ | ✓ |
| `POST /api/v1/journeys`（journey-engine §3.1） | | | | ✓（僅管理金鑰；session 不可，D-056 發佈須經審核；可依 D-061 關閉，見 journeys §3.3 第 3 列） |
| journeys §3 草稿寫入（`POST /journeys/drafts`、`PUT`／`DELETE …/draft`）、`draft/validate`、`draft/submit`（送審）；§3.6 刪除未發佈的旅程（`DELETE /journeys/{journey_id}`，不經審核）；§3.5 停止（依 D-060 不經審核） | | | ✓ | ✓（草稿寫入、`validate`、送審、刪除僅 session；停止另收管理金鑰） |
| journeys §3.2 `withdraw`（撤回送審） | | | ✓（僅自己送審的） | ✓ |
| journeys §3.2 `approve`（核准）、`reject`（退回） | | | | ✓（不可核准自己送審的，依 D-060） |
| `GET /api/v1/audiences*`、`GET /api/v1/fields*`、`GET /api/v1/event-definitions`（v0.5.0；`PENDING` 只有 `ADMIN`，fields §2）、`GET /api/v1/settings`（audience §2） | | ✓ | ✓ | ✓ |
| `POST`／`PUT`／`DELETE /api/v1/audiences*`（含 `/estimate`、`/sample` 的 `POST`；audience §2） | | | ✓ | ✓ |
| `POST`／`PATCH /api/v1/fields*`、`/api/v1/event-definitions*`（fields §2）；`GET`／`POST /api/v1/entry-holds*`（journeys §4.3） | | | | ✓ |
| `GET /api/v1/suppressions*`、`/suppression-imports`、`/suppression-rules`、`/profiles/{id}/suppression`（v0.5.0，suppression §3～§5） | | ✓ | ✓ | ✓ |
| 加入封鎖：`POST /api/v1/suppressions`、`/suppression-imports`、`/suppression-imports/preview`（D-102） | | | ✓ | ✓ |
| 解除封鎖與退訂欄位：`POST /api/v1/suppressions/{id}/lift`、`/suppression-imports/{id}/lift`、`/suppression-rules*`（全部 `POST`）（D-102） | | | | ✓ |
| 名單匯出（v0.5.0，`export.md` §3，D-104）：`GET /api/v1/exports`、`/exports/{id}`、`/exports/{id}/events`、`/outbound-readers` | | | | ✓ |
| 同上：`POST /api/v1/exports*`、`GET /exports/{id}/csv`、`PUT`／`DELETE /exports/{id}/readers/{name}` | | | | ✓（僅 session，管理金鑰 `403`：紀錄要對得到人） |
| §4 `/api/v1/users*` | | | | ✓ |
| §4.1 `GET /api/v1/user-audit`（v0.4.0） | | | | ✓ |
| §3 `/api/v1/auth/*` | | session（不分角色） | | |

- journeys §3 草稿寫入、`draft/validate`、§3.6 刪除與 §3.2 的送審、撤回、核准、退回只收 session（草稿、刪除與審核紀錄要對得到人，含 `ADMIN`）；以 Bearer（含管理金鑰）呼叫 → `403` `FORBIDDEN`。管理金鑰在旅程上只能經 journey-engine §3.1 建立版本與 §3.5 停止（`stopped_by` 為 `null`）
- 不需認證：`POST /api/v1/auth/login`、`POST /api/v1/auth/logout`；其他 `/api/**` 未列者：未認證 `401`；`INGEST`、`VIEWER`、`EDITOR` `403` `FORBIDDEN`；`ADMIN`（含管理金鑰）不擋，交給路由（不存在 `404`、方法不符 `405`）

## §3 登入

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| POST | `/api/v1/auth/login` | `{ "email", "password" }` 皆必填；`email` 不分大小寫 | `204`，`Set-Cookie: CDP_SESSION=…; Path=/api; HttpOnly; Secure; SameSite=Strict`（每次換新 id）與 `XSRF-TOKEN` | `400` `VALIDATION_FAILED`、`401` `INVALID_CREDENTIALS`（帳號不存在、停用、密碼錯一律同一碼）、`429` `LOGIN_RATE_LIMITED`（見下）、`415` |
| POST | `/api/v1/auth/logout` | — | `204`，清除 cookie；沒有 session 也回 `204` | — |
| GET | `/api/v1/auth/me` | — | `200` `CurrentUser` | `401`；`403`（Bearer 呼叫） |
| POST | `/api/v1/auth/password` | `{ "current_password", "new_password" }` | `204`；其他 session 不登出（與 §4 管理員重設不同，見 D-071） | `400` `VALIDATION_FAILED`（密碼規則見下）、`401` `INVALID_CREDENTIALS`（舊密碼錯）、`403` `CSRF_INVALID`、`429` `LOGIN_RATE_LIMITED`（v0.4.0，見 §3「改密碼限速」） |

- `CurrentUser`：`user_id` string、`email` string、`display_name` string、`role` `VIEWER` \| `EDITOR` \| `ADMIN`
- 密碼規則：12–72 字元（UTF-8 位元組數 ≤ 72）；不檢查複雜度
- session 閒置逾時 = `CDP_SESSION_IDLE_TIMEOUT`；後端重啟 session 全失效
- 登入失敗限速（D-045）：
  | 項目 | 規則 |
  |---|---|
  | 計算維度 | 請求的 `email`（轉小寫）；帳號不存在也計數、回應與存在者相同；不依來源 IP（v0.3.0 依 D-084 修改，見本節末） |
  | 計數 | 密碼錯（`401` `INVALID_CREDENTIALS`）才 +1；`400` 不計；距上次失敗超過 `CDP_LOGIN_LOCKOUT` 先歸零再計；登入成功歸零 |
  | 門檻與鎖定 | 計數達 `CDP_LOGIN_MAX_FAILURES` → 鎖定到「最後一次失敗 + `CDP_LOGIN_LOCKOUT`」；鎖定中的嘗試不計數、不延長 |
  | 超限回應 | 鎖定中任何登入（含正確密碼）→ `429` `LOGIN_RATE_LIMITED`，標頭 `Retry-After` = 剩餘秒數（整數，無條件進位）；不跑 BCrypt |
  | 併發 | 同一 `email` 的「計數 + 進行中的嘗試」達門檻、但尚未鎖定時，新的嘗試也回 `429` `LOGIN_RATE_LIMITED`、`Retry-After: 1`；不計數、不跑 BCrypt（同時最多門檻數個嘗試在比對密碼） |
  | 範圍 | 只限 `POST /auth/login`（`/auth/password` 不計）；計數存記憶體，後端重啟歸零（同 session） |
- v0.3.0 修改（#153；D-084 採建議案 A，取代上表「計算維度」與「範圍」兩列，其他列不變）：
  | 項目 | 規則 |
  |---|---|
  | 帳號鎖定 | 計數與鎖定改以「`email` ＋ 來源 IP」為單位：鎖住的只有該來源對該帳號的嘗試，其他來源輸入正確密碼照常登入 |
  | 來源鎖定 | 同一來源 IP 跨所有 `email` 的密碼錯誤數，在 `CDP_LOGIN_LOCKOUT` 內達 `CDP_LOGIN_IP_MAX_FAILURES` → 該來源所有登入 `429` `LOGIN_RATE_LIMITED`（`Retry-After` 同上表規則），不跑 BCrypt |
  | 全域併發 | 同時在比對密碼的請求達上限（伺服器 CPU 核心數）→ 新請求 `429` `LOGIN_RATE_LIMITED`、`Retry-After: 1`，不計數 |
  | 來源 IP | 見下方「來源 IP」（D-091 取代原「未設定 = 私有網段」） |
  | 記憶體 | 計數表有筆數上限，滿了淘汰最久未用的；過期清理只在新增時做，單次請求成本不隨筆數成長 |
- 來源 IP（D-091，資安 v0.3.0 M-1／M-2；「帳號鎖定」「來源鎖定」都用它）：
  | 項目 | 規則 |
  |---|---|
  | 信任的代理 | 環境變數 `CDP_TRUSTED_PROXIES` **必填**，無預設值。`-` = 不信任任何代理（直接對外的部署）；否則為以 `,` 分隔的代理**確切位址** |
  | 格式 | 去前後空白後：恰為 `-`，或 1～10 項、每項去空白後為 IPv4 點分十進位（四段 0–255）或 IPv6 文字位址（可壓縮、可內嵌 IPv4）。拒絕：未設定或空白、空項、`-` 與位址混用、網段（含 `/`）、主機名稱、`[ ]`、zone id（`%`）、萬用位址 `0.0.0.0`／`::`、佔位值（如 `CHANGE_ME`） |
  | 啟動檢查 | 不符上列任一條 → 後端拒絕啟動（同 §1 金鑰強度）；錯誤訊息寫變數名稱、第幾項、哪條不符 |
  | 比對 | 以位址值比對：IPv6 寫法不同（壓縮與否、大小寫）視為同一；IPv4-mapped IPv6（`::ffff:a.b.c.d`）視為該 IPv4 |
  | 取得來源 | 連線端位址在信任清單內 → 由右往左讀 `X-Forwarded-For`，第一個不在信任清單內的位址即來源；沒有該標頭 → 連線端位址。連線端不在清單內（含 `-`）→ 一律用連線端位址，帶來的 `X-Forwarded-For` 不採信 |
  | 計數鍵 | IPv4：完整位址；IPv6：截到 /64 前綴（同一段 /64 共用計數）；IPv4-mapped 視為 IPv4 |
  | 部署要求 | 信任的代理必須**覆寫**而不是附加 `X-Forwarded-For`，只留它看到的連線端位址（nginx 單層：`proxy_set_header X-Forwarded-For $remote_addr;`）；附加或原樣轉送時，用戶端自帶的值會被當成來源。多層代理時每一層的位址都要列入，且只有最外層覆寫 |
  | 不做 | 不依 email 設跨來源的全域上限（D-091） |
- 改密碼限速（v0.4.0，#155，資安 v0.2.0 L-2；取代上表「範圍」中「`/auth/password` 不計」）：
  | 項目 | 規則 |
  |---|---|
  | 計算維度 | 目前 session 的 `user_id`（與登入計數分開，互不影響） |
  | 計數與鎖定 | `current_password` 錯（`401` `INVALID_CREDENTIALS`）才 +1；距上次失敗超過 `CDP_LOGIN_LOCKOUT` 先歸零；改密碼成功歸零；達 `CDP_LOGIN_MAX_FAILURES` → 鎖定到「最後一次失敗 + `CDP_LOGIN_LOCKOUT`」，鎖定中的嘗試不計數、不延長 |
  | 超限回應 | 鎖定中任何 `POST /auth/password`（含正確舊密碼）→ `429` `LOGIN_RATE_LIMITED`，`Retry-After` 同上表；不跑 BCrypt、不改密碼；session 不登出 |
  | 併發與記憶體 | 同上表「併發」（以 `user_id` 取代 `email`）；計數存記憶體，後端重啟歸零 |
- 前端：任何 API 回 `401` `UNAUTHENTICATED` → 導向登入；`429` 的倒數只屬於送出時的 `email`，使用者改了 `email` 就解除停用（#145）

## §4 使用者管理（`ADMIN`）

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| GET | `/api/v1/users` | — | `200` `{ "items": User[] }`，依 `email` 排序，含停用者 | — |
| POST | `/api/v1/users` | `{ "email", "display_name", "role", "password" }` | `201` `User` | `400`、`409` `EMAIL_TAKEN` |
| PATCH | `/api/v1/users/{user_id}` | `{ "display_name"?, "role"?, "status"?, "password"? }`（`status` = `ACTIVE`／`DISABLED`） | `200` `User` | `400`、`404` `USER_NOT_FOUND`、`409` `LAST_ADMIN`（會使啟用中的 `ADMIN` 變成 0 位） |

- `User`：`user_id`（ULID）、`email`（存小寫）、`display_name`（1–100 字）、`role`、`status`、`created_at`、`updated_at`
- 請求帶 `password` 且成功（`200`）時，該使用者所有現有 session 立即失效，下一個請求回 `401` `UNAUTHENTICATED`（D-071）；管理金鑰呼叫時一樣；管理員以 session 重設**自己**的密碼時，自己目前的 session 也失效（本次仍回 `200`，前端成功後導向登入頁）。只改 `display_name`／`role`／`status` 不使 session 失效（停用、改角色照 §1 在下一個請求生效）；回錯誤時不改資料、session 不失效
- 不提供刪除（停用即可；歷史紀錄的 `updated_by` 需要對得到人）
- 第一位 `ADMIN` 由維運以管理金鑰建立（帳號開通方式見 D-057）

### §4.1 帳號稽核紀錄（v0.4.0，#269；D-098：只留紀錄、不擋任何操作；設計 `docs/design/user-audit.md`）

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| GET | `/api/v1/user-audit` | 皆選填：`user_id`（被操作的帳號）、`actor_id`（操作者）、`cursor`、`limit`（1–100，預設 20）；兩個篩選同時給 = 都要符合 | `200` `Page<UserAudit>`（`journey-engine.md` §4），依 `at` 新到舊；查無（含不存在的 ID）= `items: []` | `400` `VALIDATION_FAILED`（`user_id`／`actor_id` 不是 1–64 個英數字元〔含空字串〕、`limit`、`cursor`） |

| `UserAudit` 欄位 | 型別 | 規則 |
|---|---|---|
| `audit_id` | string（ULID） | |
| `at` | time | `USER_CREATED` = 該 `User.created_at`；其他 = 該次 `PATCH` 後的 `User.updated_at` |
| `action` | enum | 見下表 |
| `user` | `UserRef`（`journeys.md` §1） | 被操作的帳號；`display_name` 為目前名稱 |
| `actor` | `UserRef` \| null | 操作者 = 呼叫時的 session 使用者；管理金鑰為 `null` |
| `old_value` `new_value` | string \| null | 見下表 |

| `action` | 何時寫一筆 | `old_value` → `new_value` |
|---|---|---|
| `USER_CREATED` | `POST /users` 成功 | `null` → 角色 |
| `ROLE_CHANGED` | `PATCH` 後角色與原本不同 | 原角色 → 新角色 |
| `STATUS_CHANGED` | `PATCH` 後狀態與原本不同 | 原狀態 → 新狀態 |
| `PASSWORD_RESET` | `PATCH` 帶 `password` 且成功（含管理員重設自己的） | `null` → `null` |

- 一次 `PATCH` 有多項變更 → 每項各一筆、`at` 相同，回應中的順序固定為 `PASSWORD_RESET`、`STATUS_CHANGED`、`ROLE_CHANGED`
- 不寫：請求失敗（`400`、`401`、`403`、`404`、`409`）、值與原本相同、只改 `display_name`、`POST /auth/password`（使用者自己改密碼）
- 紀錄與帳號變更同一交易：兩者一起成功或一起不生效。`/users` 的請求、回應、錯誤碼與 `journeys.md` §3.3 的核准規則都不變
- 不含 `email`、密碼與雜湊；沒有新增、修改、刪除紀錄的 API；紀錄一直保留，帳號停用後照常查得到
- 本功能上線前的操作沒有紀錄、不回填
- 追查某次核准是否用了分身：從 `Review`（`journeys.md` §3.2）取送審者 S = `submitted_by.user_id`、核准者 D = `decided_by.user_id`（任一為 `null` = 管理金鑰建立的版本，不適用），三步都要查；以 `at` 對照 `submitted_at`／`decided_at` 判斷先後
  1. 分身送審、本人核准：`?user_id=S&actor_id=D` 有結果
  2. 本人送審、分身核准：`?user_id=D&actor_id=S` 有結果
  3. 兩個都是同一人的分身，或中間隔了別的帳號：分別查 `?user_id=S` 與 `?user_id=D`，看各筆的 `actor`，再以 `actor.user_id` 當 `user_id` 往上查，直到 `actor` 為 `null`、查無紀錄或遇到已查過的帳號；兩邊出現同一個操作者，或一方出現在另一方的往上鏈中 = 兩個帳號有關係（是否為繞過由人判斷）

## §5 範例

`POST /api/v1/auth/login` `{ "email": "ops@example.com", "password": "…" }` → `204`

`GET /api/v1/auth/me` → `200`

```json
{ "user_id": "01JD0USER0000000000000001", "email": "ops@example.com", "display_name": "營運小組", "role": "EDITOR" }
```

`PATCH /api/v1/users/01JD0USER0000000000000002`（唯一啟用中的 `ADMIN`）`{ "role": "VIEWER" }` → `409` `{ …, "code": "LAST_ADMIN", "detail": "至少要保留一位啟用中的管理員。" }`

`GET /api/v1/user-audit?user_id=01JD0USER0000000000000003` → `200`（以管理金鑰建立後，由營運主管升權）

```json
{ "items": [
    { "audit_id": "01JD0AUDIT000000000000002", "at": "2026-12-20T03:00:00Z", "action": "ROLE_CHANGED",
      "user": { "user_id": "01JD0USER0000000000000003", "display_name": "王小明" },
      "actor": { "user_id": "01JD0USER0000000000000002", "display_name": "營運主管" },
      "old_value": "VIEWER", "new_value": "EDITOR" },
    { "audit_id": "01JD0AUDIT000000000000001", "at": "2026-12-20T02:00:00Z", "action": "USER_CREATED",
      "user": { "user_id": "01JD0USER0000000000000003", "display_name": "王小明" },
      "actor": null, "old_value": null, "new_value": "VIEWER" } ],
  "next_cursor": null }
```
