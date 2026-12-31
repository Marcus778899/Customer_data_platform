# 契約：受眾（v1，v0.5.0）

<!-- 前後端唯一的真相。設計取捨見 docs/design/audience.md；語意正本 spec 06；規則 docs/domain/rules.md「受眾」；DDL 語意 spec 07 §12「V17」「V19」。受眾接旅程的節點設定在 journeys.md §4.2 -->

- 通用規則、錯誤格式與錯誤碼：`journey-engine.md` §1、§5；角色：`auth.md` §2；可用的欄位與事件：`fields.md`
- 只有動態受眾（存條件、成員隨資料變動）；匯出名單見 `export.md`；封鎖名單（`suppression.md`）不影響受眾的成員、人數與樣本
- 白話說明由前端依條件與 `display_name` 產生（句型見 `docs/ui/audience.md`），API 不回

## §1 資料模型

| 型別 | 欄位 | 型別 | 規則 |
|---|---|---|---|
| `AudienceSummary` | `segment_id` `name` | string | `name` 1–100 字，未刪除的受眾之間不重複（去前後空白） |
| | `description` | string \| null | ≤ 200 字 |
| | `version` | int | 最新版本，從 1 開始；條件每次改變 +1 |
| | `updated_by` `updated_at` | `UserRef` \| null、time | `null` = 管理金鑰 |
| | `definition` | `Definition` | 最新版本的條件（列表也帶，供產生白話說明） |
| | `used_by_count` | `{ "audiences": int, "journeys": int }` | `used_by` 兩個清單的筆數 |
| | `references` | `{ segment_id, name }[]` | 條件與排除直接引用的受眾 |
| `Audience` | （`AudienceSummary` 全部）＋`created_by` `created_at` | 同上 | |
| | `used_by` | `{ "audiences": {segment_id,name}[], "journeys": {journey_id,name,version,segment_version}[] }` | 引用它的受眾（最新版本）；直接或間接使用它的 `ACTIVE` 旅程最新版本（`segment_version` = 該旅程固定的版本）與未刪除旅程的草稿（`version`、`segment_version` = `null`；送審中的草稿 `segment_version` = 送審時固定的版本） |
| `Definition` | `tree` | `Node` | 必填；群組或單一葉節點 |
| | `exclusions` | `{ "type": "segment", "segment_id" }[]` | 0–20 個；在任一個裡就排除 |

`Node` 群組：`{ "op": "AND"|"OR"|"NOT", "children": Node[] }`；`NOT` 恰一個子節點，其他 1 個以上；群組層數 ≤ 5、葉節點 ≤ 50（算法見下）。不認得的鍵 → `400`。

| 上限 | 算法 | 例 |
|---|---|---|
| 群組層數 ≤ 5 | 從 `tree` 到最深的群組，一路經過幾個群組（含根群組與 `NOT`）；葉節點不算一層。`event_filter` 裡的群組接著外層往下數，不重新起算。與 `journeys.md` §4 同一種算法 | 單一葉節點 = 0；`AND[葉]` = 1；`AND[OR[NOT[葉]]]` = 3；`AND[behavior{event_filter: AND[葉]}]` = 2、`event_filter` 只是單一葉節點則 = 1；5 個群組層層相包、最內層放葉節點 = 5，可以；6 個 → `400` |
| 葉節點 ≤ 50 | `tree` 的葉節點＋各 `event_filter` 內的葉節點；`behavior` 本身算 1，`segment` 算 1（不展開）。`exclusions` 不算 | `behavior` 帶 2 個篩選條件 = 3 |
| 引用層數 ≤ 5、展開後葉節點 ≤ 200 | §5 | |

## §2 端點

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| GET | `/api/v1/audiences` | `q`（名稱包含，不分大小寫）、`cursor`、`limit`（1–100，預設 20） | `200` `Page<AudienceSummary>`，依 `updated_at` 新到舊 | `400` |
| POST | `/api/v1/audiences` | `name` `description`? `definition` | `201` `Audience` | `400`、`409` `AUDIENCE_NAME_TAKEN` |
| GET | `/api/v1/audiences/{segment_id}` | — | `200` `Audience` | `404` `AUDIENCE_NOT_FOUND` |
| GET | `/api/v1/audiences/{segment_id}/versions/{version}` | — | `200` `{ segment_id, name, version, definition, created_by, created_at }` | `404` `AUDIENCE_NOT_FOUND` |
| PUT | `/api/v1/audiences/{segment_id}` | `version`（讀到的版本）`name` `description` `definition` | `200` `Audience`；`definition` 有變才 `version` +1 | `400`、`404`、`409` `AUDIENCE_CONFLICT`（`version` 不是最新）／`AUDIENCE_CYCLE`／`AUDIENCE_NAME_TAKEN` |
| DELETE | `/api/v1/audiences/{segment_id}` | — | `204`；之後所有端點 `404` | `404`、`409` `AUDIENCE_IN_USE`（`used_by` 不為空） |
| GET | `/api/v1/audiences/{segment_id}/estimate` | — | `200` `Estimate`（最新版本） | `404`、`503` `AUDIENCE_QUERY_TIMEOUT` |
| GET | `/api/v1/audiences/{segment_id}/sample` | — | `200` `Sample` | 同上 |
| POST | `/api/v1/audiences/estimate` | `definition`、`segment_id`?（編輯中的受眾，供循環檢查） | `200` `Estimate`；不存檔 | `400`、`409` `AUDIENCE_CYCLE`、`503` |
| POST | `/api/v1/audiences/sample` | 同上 | `200` `Sample` | 同上 |

- `GET /api/v1/settings`（角色 `VIEWER` 以上）→ `200` `{ "time_zone": "Asia/Taipei" }`；只放前端需要的非機密設定
- 列表不帶人數（每格由前端各自呼叫 `/estimate`，同時最多 2 個）
- `Estimate`：`{ "count", "matched", "excluded", "total", "as_of" }`；`matched` = 符合條件樹、`excluded` = 其中被排除的、`count` = `matched` − `excluded`、`total` = 全部客戶數；是 `as_of` 當下的精確計數、不抽樣
- `Sample`：`{ "items": SampleRow[], "columns": Column[], "as_of" }`；每次呼叫重新隨機挑，最多 20 位、不重複；成員不足 20 位時全部回
- `Column`（為什麼符合）：`{ "key", "path", "kind", "label", "data_type" }`，依條件樹順序；`path` 同 §6，前端用它找回條件產生文字

| 葉節點 | `kind` | `label` | 值 |
|---|---|---|---|
| `attribute`（同欄位只列第一次） | `ATTRIBUTE` | 欄位 `display_name` | 屬性原值 |
| `behavior` 的 `COUNT`／`AGGREGATE` | `BEHAVIOR` | 事件 `display_name` | 筆數／彙總結果（number） |
| `behavior` 的 `LAST_OCCURRED`／`FIRST_OCCURRED` | `BEHAVIOR` | 同上 | 時間（`DATETIME`） |
| `ANY`、`NEVER`、`segment`、`event_filter` 內的葉節點 | 不列 | | |

- 用到 `RESTRICTED` 欄位的（含彙總的欄位）整欄不列；彙總 `PII` 欄位的結果同樣遮罩
- `SampleRow`：`profile_id`、`profile_name`、`profile_identifier`（同 `journey-engine.md` §4.1）、`values`：`{ [Column.key]: { "value", "masked" } }`；遮罩依 `fields.md` §3，遮罩後的樣子同 §4.4；沒有值 = `{ "value": null, "masked": false }`
- 逾時：同時最多算 `CDP_AUDIENCE_QUERY_CONCURRENCY` 個，滿了先排隊。排隊超過 `CDP_AUDIENCE_QUERY_TIMEOUT`（預設 10 秒），或開始算之後單次查詢超過 `CDP_AUDIENCE_ESTIMATE_TIMEOUT`（預設 45 秒）→ `503` `AUDIENCE_QUERY_TIMEOUT`，兩種回應相同（前端提示稍後再試或簡化條件，不自動重試）。一次最久等兩者相加，用戶端與反向代理的等待上限要比它長

## §3 屬性條件 `{ "type": "attribute", "field", "operator", "value" }`

`field` = `FieldDefinition.ref`（客戶屬性鍵）。運算子依字典的 `data_type`：

| `data_type` | `operator` | `value` |
|---|---|---|
| `STRING` | `EQ` `NEQ` `CONTAINS` `NOT_CONTAINS` `STARTS_WITH` `ENDS_WITH`；`IN` `NOT_IN` | string（1–200 字）；string[]（1–100 個） |
| `NUMBER` | `EQ` `NEQ` `GT` `GTE` `LT` `LTE`；`BETWEEN` | number；`[小, 大]` 含兩端（可相等，前大後小 → `400`；日期的 `[早, 晚]` 與 §4 的 `BETWEEN` 同） |
| `BOOLEAN` | `EQ` | boolean |
| `DATE` `DATETIME` | `BEFORE` `AFTER`（不含當下）；`BETWEEN`（含兩端） | 同型別字串；`[早, 晚]` |
| | `WITHIN_LAST` `MORE_THAN_AGO` `WITHIN_NEXT` | 期間（§3.1） |
| `DATE` | `ANNIVERSARY_WITHIN_NEXT`（每年的這一天在未來 N 天內，生日用；2/29 在平年算 2/28） | `P<n>D`，1–366 天 |
| `ENUM` | `EQ` `NEQ`；`IN` `NOT_IN` | `allowed_values` 之一；1 個以上 |
| `ARRAY` | `CONTAINS_ANY` `CONTAINS_ALL`；`NOT_CONTAINS`；`IS_EMPTY` | string[]（1–100 個）；一個 string；不帶。元素是數字也送字串，見下 |
| 全部 | `IS_NULL` `IS_NOT_NULL` | 不帶 `value` |

- 缺值（沒有這個鍵或 `null`）與型別不符（定義見下）的資料：只有 `IS_NULL`／`IS_NOT_NULL`、`IS_EMPTY`（缺值或 `[]` 成立）會判斷，其他運算子**一律不成立**（含 `NEQ`、`NOT_IN`、`NOT_CONTAINS`）；`IS_NULL` 只看有沒有值，型別不符算有值。包在 `NOT` 群組裡則翻成成立。`event_filter` 內的條件同樣適用
- 型別不符 = 資料的 JSON 值不是欄位 `data_type` 該有的樣子（例：`NUMBER` 欄位的資料是 `"500"`）：

| `data_type` | 相符的值 |
|---|---|
| `STRING` `ENUM` | 字串（`ENUM` 的值不在 `allowed_values` 仍算相符） |
| `NUMBER`／`BOOLEAN`／`ARRAY` | number／boolean／陣列 |
| `DATE`／`DATETIME` | 有效的 `YYYY-MM-DD` 字串／有效的 ISO-8601 帶時區字串 |

- 與旅程的關係：受眾依字典型別判斷，旅程引擎不看字典、只看 JSON 值（`journeys.md` §4）。同名運算子在資料型別相符時結果必須相同；型別不符時受眾以上面的規則為準，旅程維持 `journeys.md` §4.1，會不同的只有：

| 資料型別不符時 | 受眾 | 旅程 | 例 |
|---|---|---|---|
| `NEQ`、`NOT_IN` | 不成立 | 成立 | `NUMBER` 欄位、資料 `"500"`、`NEQ 500`（§4.1 向量 9） |
| `CONTAINS`：`STRING` 欄位、資料是陣列 | 不成立 | 陣列含此值就成立 | 資料 `["a","b"]`、`CONTAINS "a"`（向量 15、26、27；受眾的 `ARRAY` 欄位用 `CONTAINS_ANY`） |

- 旅程的 `segment` 條件與「進入受眾就觸發」走受眾的計算，一律依本節
- `ARRAY` 的元素比對：`value` 一律是字串；元素是字串時要完全相同，元素是 number 時把 `value` 當數字比（`"5"` 符合 `5`、`5.0`；`value` 不是數字寫法就不符合），其他型別的元素不符合
- 文字比對分大小寫、不去空白；`%`、`_` 是一般字元

### §3.1 時間

- 平台時區 = `CDP_TIME_ZONE`（IANA 名稱），由 `GET /api/v1/settings` 提供（§2）。使用者在畫面選的日期或日期時間（`DATETIME` 屬性的 `value`、`ABSOLUTE` 的 `from`／`to`）一律由前端以**平台時區**換成帶時區的字串，不用瀏覽器時區：同一個受眾不因誰編輯而不同。畫面顯示「某件事何時發生」仍用瀏覽器時區（D-016）
- 期間：`P<n>D`（1–3650）或 `PT<n>H`（1–8760），一天固定 24 小時；`DATE` 只收 `P<n>D`。沒有月、年：前端提供這些單位時換算成 30、365 天，說明文字寫天數
- 「現在」= 同一次計算共用的後端時間（`as_of`）。`DATETIME` 與事件：`WITHIN_LAST` = `[現在 − 期間, 現在]`、`MORE_THAN_AGO` = 早於 `現在 − 期間`（不含）、`WITHIN_NEXT` = `[現在, 現在 + 期間]`
- `DATE` 以時區 `CDP_TIME_ZONE` 的今天計，單位為日，邊界規則相同（`P7D` 的 `WITHIN_NEXT` = 今天到第 7 天，都含）

## §4 行為條件

`{ "type": "behavior", "event", "occurrence", "operator"?, "value"?, "aggregation"?, "time_window"?, "event_filter"? }`；一律以 `occurred_at` 計算，含回填與遲到事件，不含晚於現在的

| `occurrence` | 成立 | `operator`／`value` | 沒有符合的事件時 |
|---|---|---|---|
| `ANY` | 至少一筆 | 不帶 | 不成立 |
| `NEVER` | 一筆都沒有 | 不帶 | 成立 |
| `COUNT` | 筆數比較 | `EQ` `NEQ` `GT` `GTE` `LT` `LTE`：一個非負整數；`BETWEEN`：`[小, 大]` 兩個非負整數，含兩端 | 以 0 比較 |
| `AGGREGATE` | `aggregation` 的結果比較 | 同上，值為 number（可為負數、小數） | `SUM`、`DISTINCT_COUNT` 以 0 比較；`AVG` `MAX` `MIN` 不成立 |
| `LAST_OCCURRED` `FIRST_OCCURRED` | 最近／第一次的時間 | `WITHIN_LAST` `MORE_THAN_AGO`；期間 | 不成立（「很久沒買」不含從未買過） |

- `aggregation`：`{ "function": "SUM"|"AVG"|"MAX"|"MIN"|"DISTINCT_COUNT", "field": "properties.<鍵>" }`，只有 `AGGREGATE` 帶且必填；前四種只能用 `NUMBER` 欄位，資料不是 number 的那筆略過；`DISTINCT_COUNT` 任何型別，`null` 不計
- `event_filter`：條件樹，葉節點只能是 `attribute`、`field` = `properties.<鍵>`（該事件的屬性），運算子同 §3；群組層數與葉節點數併入 §1 上限（算法見 §1）
- `time_window`：省略或 `null` = 全部時間；`LAST_OCCURRED`／`FIRST_OCCURRED` 不可帶

| `kind` | 欄位 | 區間 |
|---|---|---|
| `RELATIVE` | `last`（期間） | `[現在 − last, 現在]` |
| `ABSOLUTE` | `from` `to`（ISO-8601 帶時區，`from` < `to`） | `[from, to)` |
| `PROFILE_RELATIVE` | `anchor_field`（`DATE`／`DATETIME` 客戶屬性）`offset`（期間）`direction`（`BEFORE`／`AFTER`） | `AFTER`：`[錨點, 錨點 + offset)`；`BEFORE`：`[錨點 − offset, 錨點)`；`DATE` 錨點取當天 0 時（`CDP_TIME_ZONE`）；錨點缺值 → 整個條件不成立（含 `NEVER`） |

## §5 受眾條件 `{ "type": "segment", "segment_id", "is_member": bool }` 與版本

- `is_member` 必填；`exclusions` 不帶 `is_member`
- 受眾引用受眾一律看被引用者的**最新版本**；旅程使用受眾則固定送審當下的版本（含間接引用的，`journeys.md` §4.2）
- 循環：儲存或試算會形成循環（含引用自己）→ `409` `AUDIENCE_CYCLE`（帶 `errors`，§6），`detail` 為可直接顯示的一句，依序寫出受眾名稱，頭尾相同（`甲 → 丙 → 乙 → 甲`；引用自己 `甲 → 甲`）；同時儲存兩個互相引用的受眾也必須擋下一個
- 引用不存在或已刪除的受眾 → `400`；引用層數、展開後葉節點超過上限 → `400`（先查循環，再查上限）：

| 上限 | 算法 | 例 |
|---|---|---|
| 引用層數 ≤ 5 | 沿引用（`segment` 葉節點與 `exclusions` 同樣算）往下走，最長那條路經過幾次引用；受眾自己不算一層 | 沒引用別人 = 0；A 引用 B = 1；A→B→C = 2；A→B→C→D→E→F = 5（共 6 個受眾），可以；再多一個 → `400` |
| 展開後葉節點 ≤ 200 | §1 的算法，但每個 `segment` 葉節點與 `exclusions` 換成被引用受眾的全部葉節點（含它的排除，層層展開），本身不另計；同一受眾引用兩次算兩次 | 引用一個 50 葉的受眾 3 次 = 150 |

- 改受眾時，直接或間接引用它的受眾（最新版本）也要仍在這兩個上限內，否則這次儲存 → `400`（`errors[].field` = `definition`，`message` 寫出超過的受眾名稱）；試算只查送來的條件本身。已存的受眾因此一定算得出來

## §6 驗證錯誤

`400` `VALIDATION_FAILED`，`errors[].field` 路徑從 `definition` 起，例 `definition.tree.children[1].value`、`definition.tree.children[0].event_filter.children[0].field`、`definition.exclusions[0].segment_id`；`message` 為可直接顯示的中文一句，提到欄位時用 `display_name`。引用 `PENDING`、`DISABLED` 或不存在的欄位、事件都是驗證錯誤；例外：同一受眾上一版已在用、後來才停用的可沿用（`fields.md` §4，試算帶 `segment_id` 時同樣適用）；只改 `name`、`description` 而 `definition` 沒變時不重驗條件

`409` `AUDIENCE_CYCLE`（試算、樣本、儲存相同）也帶 `errors`，格式與路徑同上：送來的條件裡，每個會繞回這個受眾的直接引用各一筆，`field` 指到該引用的 `segment_id`（`definition.tree.children[2].segment_id`、`definition.exclusions[0].segment_id`；`tree` 就是單一葉節點時 `definition.tree.segment_id`），`message` 為可直接顯示的一句，說明哪個受眾已經用到這個受眾。§2 其他 `409` 不帶 `errors`

```json
{ "type": "about:blank", "title": "Conflict", "status": 409, "code": "AUDIENCE_CYCLE",
  "detail": "受眾互相引用形成循環：高價值沉睡客戶 → VIP 名單 → 高價值沉睡客戶", "request_id": "01JF0REQUEST00000000000001",
  "errors": [ { "field": "definition.tree.children[2].segment_id",
    "message": "「VIP 名單」已經用到「高價值沉睡客戶」，不能再反過來引用它，請改選別的受眾。" } ] }
```

## §7 範例

「近一年消費滿 5 萬、超過 90 天沒買、排除某受眾」：`POST /api/v1/audiences/estimate`

```json
{ "definition": {
    "tree": { "op": "AND", "children": [
      { "type": "behavior", "event": "order_completed", "occurrence": "AGGREGATE",
        "aggregation": { "function": "SUM", "field": "properties.amount" }, "operator": "GTE", "value": 50000,
        "time_window": { "kind": "RELATIVE", "last": "P365D" } },
      { "type": "behavior", "event": "order_completed", "occurrence": "LAST_OCCURRED", "operator": "MORE_THAN_AGO", "value": "P90D" } ] },
    "exclusions": [ { "type": "segment", "segment_id": "01JF0SEGMENT00000000000B1" } ] } }
```

→ `200` `{ "count": 42, "matched": 45, "excluded": 3, "total": 300, "as_of": "2026-12-26T03:00:00Z" }`

`GET /api/v1/audiences/01JF0SEGMENT00000000000A1/sample` → `200`

```json
{ "columns": [ { "key": "c1", "path": "definition.tree.children[0]", "kind": "ATTRIBUTE", "label": "會員等級", "data_type": "ENUM" },
    { "key": "c2", "path": "definition.tree.children[1]", "kind": "BEHAVIOR", "label": "完成訂單", "data_type": "NUMBER" } ],
  "items": [ { "profile_id": "01JCXYZPR0F11E000000000001", "profile_name": "王小明",
    "profile_identifier": { "type": "EMAIL", "value": "a***@example.com", "masked": true },
    "values": { "c1": { "value": "GOLD", "masked": false }, "c2": { "value": 62300, "masked": false } } } ],
  "as_of": "2026-12-26T03:00:00Z" }
```
