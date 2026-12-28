# 契約：欄位與事件管理（資料字典，v1，v0.5.0）

<!-- 前後端唯一的真相。設計取捨見 docs/design/audience.md；語意正本 spec 06 §1；規則 docs/domain/rules.md「欄位管理」；DDL 語意 spec 07 §12「V16」 -->

- 通用規則、錯誤格式：`journey-engine.md` §1、§5；角色：`auth.md` §2（寫入只有 `ADMIN`，含管理金鑰）
- 受眾與旅程能選的欄位、事件只有 `ACTIVE` 的；下拉一律由本契約的 API 產生（D-101）。唯一可以打代碼的地方是管理員在這裡新增

## §1 資料模型

| 型別 | 欄位 | 型別 | 規則 |
|---|---|---|---|
| `DefinitionStatus` | — | enum | `PENDING`（系統看到、待管理員確認）`ACTIVE`（可選用）`DISABLED`（停用：不能新選，§4） |
| `Sensitivity` | — | enum | `PUBLIC`（一般）`INTERNAL`（內部）`PII`（個資）`RESTRICTED`（高度敏感）；效果見 §3 |
| `DataType` | — | enum | `STRING` `NUMBER` `BOOLEAN` `DATE`（`YYYY-MM-DD`）`DATETIME`（ISO-8601 帶時區）`ENUM` `ARRAY` |
| `FieldDefinition` | `field_id` | string（ULID） | |
| | `scope` | `PROFILE` \| `EVENT` | 客戶屬性／事件屬性 |
| | `event_name` | string \| null | `EVENT` 必有，`PROFILE` 為 `null` |
| | `key` | string | `^[a-z][a-z0-9_]*$`、≤ 100 字；同一 `scope`＋`event_name` 內唯一，建立後不可改 |
| | `ref` | string | 條件裡的寫法：`PROFILE` = `key`；`EVENT` = `properties.<key>`（條件節點引用觸發事件時寫 `trigger.properties.<key>`，`journeys.md` §4） |
| | `display_name` | string \| null | 1–50 字；`PENDING` 可為 `null`。例外：升級時以代碼當名稱的（§5）可能超過 50 字，照樣回傳，改名時才受 50 字限制 |
| | `data_type` | `DataType` | `PENDING` 為系統推測值（§2） |
| | `sensitivity` | `Sensitivity` | `PENDING` 一律 `PII` |
| | `allowed_values` | string[] | 只有 `ENUM` 有值（1–100 個、不重複、各 1–200 字）；其他 `[]` |
| | `description` | string \| null | ≤ 200 字 |
| | `status` | `DefinitionStatus` | |
| | `needs_review` | bool | `true` = 升級時自動啟用、管理員還沒確認過（§5）；任何一次成功的 `PATCH` 後為 `false` |
| | `operators` | string[] | 這個型別在**受眾**可用的運算子（`audience.md` §3） |
| | `journey_operators` | string[] | 在**旅程**條件（條件節點、`event_filter`、`global_exit`）可用的運算子，逐型別見下表；前端照這個欄位列選項 |
| | `used_by_count` | `{ "audiences": int, "journeys": int }` | 引用它的受眾（最新版本）數、`ACTIVE` 旅程（最新版本）數；沒有為 0。旅程固定的受眾版本不算在內，所以兩者都是 0 時改型別仍可能被擋（§4） |
| | `first_seen_at` `last_seen_at` | time \| null | 還沒看過資料為 `null`；`last_seen_at` 誤差 ≤ 1 分鐘 |
| | `updated_by` `updated_at` | `UserRef` \| null、time | `null` = 系統或管理金鑰 |
| `EventDefinition` | `event_name` | string | 同 `key` 規則；識別用，不可改 |
| | `display_name` `description` `status` `needs_review` `used_by_count` `first_seen_at` `last_seen_at` `updated_by` `updated_at` | | 同上 |
| | `property_count` | int | 這個事件 `ACTIVE` 的屬性數 |
| | `recent_count` | int | 近 30 天筆數（依 `occurred_at`） |

| `data_type` | `operators`（受眾，語意 `audience.md` §3） | `journey_operators`（旅程，語意 `journeys.md` §4） |
|---|---|---|
| `STRING` | `EQ` `NEQ` `CONTAINS` `NOT_CONTAINS` `STARTS_WITH` `ENDS_WITH` `IN` `NOT_IN` | `EQ` `NEQ` `CONTAINS` `IN` `NOT_IN` |
| `NUMBER` | `EQ` `NEQ` `GT` `GTE` `LT` `LTE` `BETWEEN` | `EQ` `NEQ` `GT` `GTE` `LT` `LTE` |
| `BOOLEAN` | `EQ` | `EQ` |
| `DATE` | `BEFORE` `AFTER` `BETWEEN` `WITHIN_LAST` `MORE_THAN_AGO` `WITHIN_NEXT` `ANNIVERSARY_WITHIN_NEXT` | （無） |
| `DATETIME` | 同 `DATE`，沒有 `ANNIVERSARY_WITHIN_NEXT` | （無） |
| `ENUM` | `EQ` `NEQ` `IN` `NOT_IN` | `EQ` `NEQ` `IN` `NOT_IN` |
| `ARRAY` | `CONTAINS_ANY` `CONTAINS_ALL` `NOT_CONTAINS` `IS_EMPTY` | `CONTAINS` |
| 全部另加，排在最後 | `IS_NULL` `IS_NOT_NULL` | `IS_NULL` `IS_NOT_NULL` |

兩個清單依上表順序回傳。旅程要比日期請先建受眾再引用。

## §2 端點

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| GET | `/api/v1/fields` | 皆選填：`scope`、`event_name`、`status`（可多個，逗號分隔，預設 `ACTIVE`） | `200` `{ "items": FieldDefinition[] }`，依 `display_name`（`null` 以 `key` 代替）再 `key` 排序；不分頁（上限見 §4） | `400`；`403` `FORBIDDEN`（非 `ADMIN` 的 `status` 含 `PENDING`） |
| POST | `/api/v1/fields` | `scope` `event_name`? `key` `display_name` `data_type` `sensitivity` `allowed_values`? `description`? | `201` `FieldDefinition`（`ACTIVE`） | `400`、`404` `EVENT_DEFINITION_NOT_FOUND`、`409` `DEFINITION_EXISTS`（任何狀態已有同鍵）／`DISPLAY_NAME_TAKEN` |
| PATCH | `/api/v1/fields/{field_id}` | `display_name`? `data_type`? `sensitivity`? `allowed_values`? `description`? `status`?（`ACTIVE`／`DISABLED`） | `200` `FieldDefinition` | `400`、`404` `FIELD_NOT_FOUND`、`409` `DISPLAY_NAME_TAKEN`／`FIELD_IN_USE`（§4） |
| GET | `/api/v1/fields/{field_id}/values` | — | `200` `{ "items": string[], "as_of" }`：條件「值」的建議 | `404` `FIELD_NOT_FOUND` |
| GET | `/api/v1/event-definitions` | `status`（同上） | `200` `{ "items": EventDefinition[] }`，排序同上 | 同 `GET /fields` |
| POST | `/api/v1/event-definitions` | `event_name` `display_name` `description`? | `201` `EventDefinition`（`ACTIVE`） | `400`、`409` `DEFINITION_EXISTS`／`DISPLAY_NAME_TAKEN` |
| PATCH | `/api/v1/event-definitions/{event_name}` | `display_name`? `description`? `status`? | `200` `EventDefinition` | `400`、`404` `EVENT_DEFINITION_NOT_FOUND`、`409` `DISPLAY_NAME_TAKEN` |

- 停用項目的名稱：所有角色都可查 `status=ACTIVE,DISABLED`，前端用它把既有受眾、旅程裡的停用欄位與事件寫成顯示名稱並標「已停用」（不可新選）；非 `ADMIN` 的結果不含 `display_name` 為 `null` 的停用項目（從沒啟用過，不會被用到）
- 變成 `ACTIVE` 時，合併請求後 `display_name` 必須有值；原狀態是 `PENDING`，或 `display_name` 原為 `null`（從待確認直接停用過）時，欄位的 `data_type`、`sensitivity` 必須在請求裡明寫（管理員確認過，不是沿用推測值）。不符 → `400`。`PENDING` 可直接改 `DISABLED`（不使用）；不能改回 `PENDING`
- `display_name` 在同一 `scope`＋`event_name`（事件為全部事件）的 `ACTIVE` 之間不可重複；存檔時去前後空白，字數與重複都以去掉後的名稱判斷，回應也是去掉後的
- `/values`：`ENUM` 回 `allowed_values`；`ACTIVE` 且 `PUBLIC`／`INTERNAL` 的 `STRING`／`ARRAY` 回最近 1000 筆資料裡的相異值，≤ 50 個、字母序，一律以字串回：`STRING` 只取字串值；`ARRAY` 取字串與 number 元素，number 寫成數字字串（`5`、`2.5`），可原樣當條件的 `value` 送出（比對規則 `audience.md` §3）；其他（含 `PII`、`RESTRICTED`）一律 `[]`

### 自動登記

客戶屬性與事件經任何入口（`PUT /profiles`、事件 API、收件區，含回填）寫入成功後，字典還沒有的事件名稱、事件屬性、客戶屬性在 `CDP_FIELD_FLUSH_INTERVAL` 內出現為 `PENDING`；已有的（任何狀態）只更新 `last_seen_at`，不改其他欄位。不影響寫入本身的回應。推測型別：看第一個非 `null` 的值，之後遇到不同型別且仍是 `PENDING` → 改為 `STRING`

| 值 | 推測 |
|---|---|
| number／boolean／陣列 | `NUMBER`／`BOOLEAN`／`ARRAY` |
| 字串符合 `YYYY-MM-DD`／ISO-8601 帶時區 | `DATE`／`DATETIME` |
| 其他（含物件） | `STRING` |

## §3 敏感等級的效果（D-106、D-107）

| 等級 | 誰能用在條件 | 受眾樣本 | 名單匯出（`export.md` §3，只有 `ADMIN`） | 一般畫面（客戶頁、軌跡頁） |
|---|---|---|---|---|
| `PUBLIC` `INTERNAL` | 編輯者以上 | 明文（兩者系統行為相同，`INTERNAL` 提醒不適合給公司以外的人看） | 可勾選 | 不變（`journey-engine.md` §4.4 明文清單） |
| `PII` | 編輯者以上 | 遮罩 | 可勾選，輸出原值 | 同上 |
| `RESTRICTED` | 只有 `ADMIN` | 不列出此欄 | 不能匯出（依建議案，設計 `export.md` 待決定 1） | 同上 |

- 非 `ADMIN` 在受眾或旅程使用 `RESTRICTED` 欄位 → 驗證錯誤（`400`，`message` 說明需由管理員設定）；下拉仍列出，由前端標示不可選。看已存好的受眾人數與樣本不受此限

## §4 停用、改型別與上限

- 停用（`DISABLED`）隨時可以：已存的受眾與已上線的旅程照常計算；之後新引用到它 → 驗證錯誤；同一個受眾的上一版、同一旅程的線上版本已經在用的可以沿用（移除後就不能再加回）。停用事件不改它的屬性的 `status`，但事件與屬性都是 `ACTIVE` 時屬性才能新選；事件重新啟用後，屬性恢復原本各自的狀態
- `data_type` 在欄位使用中時不可改 → `409` `FIELD_IN_USE`。任一成立就算使用中：

| 誰在用 | 條件 | 怎麼解除 |
|---|---|---|
| 退訂欄位 | 有 `ACTIVE` 的退訂規則指向此欄位（`suppression.md` §5） | 先移除退訂欄位的指定 |
| 受眾 | 未刪除受眾的最新版本引用此欄位 | 受眾改掉這個條件，或刪除受眾 |
| 旅程 | 旅程固定的受眾版本（`journeys.md` §4.2「固定版本」，含間接引用）引用此欄位，而且那一份固定版本屬於：(a) `ACTIVE` 旅程的最新版本；(b) `ACTIVE` 旅程的舊版本，還有沒結束的旅程進度；(c) 送審中的草稿 | (a) 改用新版受眾並重新發佈；(b) 等那些客戶走完；(c) 撤回或退回；或停止旅程 |

- 旅程條件直接用這個欄位（不經受眾）不算：旅程的比較不看 `data_type`（`journeys.md` §4.1）。`ABORTED` 旅程不算
- `FIELD_IN_USE` 的 `detail` 是可直接顯示的一整句中文，前端原樣顯示、不自行組句；不含 ID。依序列出受眾名稱（最多 5 個）、旅程（最多 5 個，每個旅程一次）；旅程寫出旅程名稱、它固定的受眾名稱與版本號，(b) (c) 另外註明是舊版本或送審中。同一旅程符合多項時依 (a)、(c)、(b) 取第一項。是退訂欄位時只回「這個欄位是退訂欄位，不能改型別；請先移除退訂欄位的指定。」，不列受眾與旅程。其他例：
  - 只有受眾：「受眾正在使用這個欄位，不能改型別：高價值沉睡客戶、VIP 名單」
  - 只有旅程：「旅程正在使用這個欄位，不能改型別：棄單挽回（固定用受眾「高價值沉睡客戶」第 2 版）、回購提醒（送審中，固定用受眾「VIP 名單」第 1 版）」
  - 都有：「受眾和旅程正在使用這個欄位，不能改型別。受眾：VIP 名單。旅程：棄單挽回（舊版本還有客戶在進行，固定用受眾「VIP 名單」第 1 版）」
- 提高 `sensitivity` 立即影響樣本；不影響已存受眾
- `PENDING` 上限 2,000 筆（事件＋欄位合計），超過不再登記、記 `log.warn`；管理員手動新增不受限

## §5 升級時的既有資料

| 對象 | 結果 |
|---|---|
| 任何旅程版本或未刪除旅程的草稿用到的事件、事件屬性、客戶屬性 | `ACTIVE`、`needs_review` = `true`、`display_name` = 代碼、`data_type` 依現有資料推測（沒有資料 = `STRING`）、`sensitivity` = `PII`；旅程照常，不需動作 |
| 客戶屬性 `name` | `ACTIVE`、`needs_review` = `true`、「姓名」、`STRING`、`PUBLIC`（D-082） |
| 其他已存在資料裡的 | `PENDING` |

## §6 範例

`PATCH /api/v1/fields/01JF0FIELD000000000000001`（`PENDING` 的 `member_tier`）

```json
{ "status": "ACTIVE", "display_name": "會員等級", "data_type": "ENUM", "sensitivity": "PUBLIC", "allowed_values": ["GOLD", "SILVER"] }
```

→ `200`

```json
{ "field_id": "01JF0FIELD000000000000001", "scope": "PROFILE", "event_name": null, "key": "member_tier", "ref": "member_tier",
  "display_name": "會員等級", "data_type": "ENUM", "sensitivity": "PUBLIC", "allowed_values": ["GOLD", "SILVER"], "description": null,
  "status": "ACTIVE", "needs_review": false, "operators": ["EQ", "NEQ", "IN", "NOT_IN", "IS_NULL", "IS_NOT_NULL"],
  "journey_operators": ["EQ", "NEQ", "IN", "NOT_IN", "IS_NULL", "IS_NOT_NULL"],
  "used_by_count": { "audiences": 0, "journeys": 0 },
  "first_seen_at": "2026-12-26T02:00:00Z", "last_seen_at": "2026-12-26T03:00:00Z",
  "updated_by": { "user_id": "01JD0USER0000000000000002", "display_name": "營運主管" }, "updated_at": "2026-12-26T03:05:00Z" }
```
