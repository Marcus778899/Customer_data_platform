# 契約：封鎖名單（v1，v0.5.0）

<!-- 前後端唯一的真相。設計取捨見 docs/design/suppression.md；規則 docs/domain/rules.md「封鎖名單」「訊息類型」；DDL 語意 spec 07 §12「V20」。發送節點的訊息類型與審核資料在 journeys.md §4.4 -->

- 通用規則、錯誤格式與錯誤碼：`journey-engine.md` §1、§5；角色：`auth.md` §2（所有 `GET` = `VIEWER` 以上；加入 = `EDITOR` 以上；解除、退訂欄位 = `ADMIN`；都含管理金鑰，操作者記為 `null`）
- 識別碼正規化：`profiles.md` §1.1；遮罩：`journey-engine.md` §4.4（所有角色相同，不提供原值）
- 名單匯出與出件區（`export.md`）沿用本檔 §1 的「被封鎖」

## §1 怎樣算被封鎖

一筆封鎖（`Suppression`）指向一個對象：某位客戶（`PROFILE`），或某個識別碼。客戶**被封鎖** = 至少一筆未解除的封鎖指向他本人，或指向他目前擁有的任一識別碼。

- 每次判斷都查當下的資料：識別碼現在不屬於任何人也照樣記住，之後經任何入口（`PUT /profiles`、收件區）歸到某位客戶，寫入成功後他就是被封鎖的，不需其他動作
- 被封鎖後所有管道的行銷訊息都不發，不分是哪個識別碼被封鎖；交易通知照發（`journeys.md` §4.4）
- 被封鎖的人照常留在客戶、受眾人數與樣本、旅程裡
- 同一個人可以有多筆未解除的封鎖（每次上傳的每個相異識別碼各一筆；客戶頁標記最多一筆；每條退訂規則 `rule_id` 最多一筆），筆數沒有上限；全部解除才算沒被封鎖

## §2 資料模型

| 型別 | 欄位 | 型別 | 規則 |
|---|---|---|---|
| `Suppression` | `suppression_id` | string（ULID） | |
| | `target` | `{ "type", "value", "masked" }` | `type` = `PROFILE` 或 `IdentifierType`；`PROFILE` 的 `value` = 客戶 ID（不遮罩），識別碼依遮罩規則 |
| | `profile_id` `profile_name` `profile_identifier` | string \| null、其餘同 `journey-engine.md` §4.1 | 現在對到的客戶；還沒認到 = 三者皆 `null` |
| | `source` | enum | `MANUAL`（客戶頁標記）`IMPORT`（上傳名單）`FIELD`（送件資料的退訂欄位） |
| | `import_id` `rule_id` | string \| null | `IMPORT`、`FIELD` 各自必有，其他 `null` |
| | `source_name` | string \| null | `IMPORT` = 檔名（沒給為 `null`）；`FIELD` = 欄位顯示名稱；`MANUAL` = `null` |
| | `note` | string \| null | 加入時的說明（`IMPORT` 取那次上傳的），≤ 200 字；`FIELD` 為 `null` |
| | `status` | enum | `ACTIVE`（封鎖中）`LIFTED`（已解除，終態） |
| | `created_by` `created_at` | `UserRef` \| null、time | `null` = 管理金鑰；`FIELD` 且由資料寫入觸發者也是 `null`（系統） |
| | `lifted_by` `lifted_at` `lift_reason` | `UserRef` \| null、time \| null、string \| null | `LIFTED` 時 `lifted_at`、`lift_reason` 必有；`ACTIVE` 皆 `null` |
| `ProfileSuppression` | `suppressed` | bool | §1 |
| | `active_count` | int | 這位客戶未解除的封鎖總筆數 |
| | `active` | `Suppression[]` | 其中最新的 100 筆，新到舊 |
| | `lifted` | `Suppression[]` | 最近解除的 20 筆，依 `lifted_at` 新到舊 |
| | `as_of` | time | 讀取時間；解除時原樣帶回（§3） |
| `ImportResult` | `total` | int | `values` 的長度 = `added` + `duplicated` + `invalid` |
| | `added` | int | 會加入（預覽）或已加入的筆數，每個相異識別碼一筆 = `matched` + `unmatched` |
| | `duplicated` `invalid` | int | 正規化後在這次上傳內重複的；格式不對或空白的 |
| | `matched` `unmatched` | int | 現在認得的客戶的識別碼；還不認得、先記住的 |
| | `already_suppressed` | int | `added` 裡，這次之前對象就已經被封鎖的（還不認得的看同一識別碼）；照樣加一筆 |
| | `invalid_rows` | `{ "row": int, "message": string }[]` | `row` = 在 `values` 的位置，從 1 起；前 100 筆；`message` 不含輸入值 |
| `SuppressionImport` | `import_id` `type` `file_name` `note` | string、`IdentifierType`、string \| null、string \| null | |
| | `total` `added` `duplicated` `invalid` | int | 上傳當下 |
| | `active_count` | int | 這次加入、現在還沒解除的筆數 |
| | `created_by` `created_at` | 同 `Suppression` | |
| `SuppressionRule` | `rule_id` `field_id` `key` `display_name` | string（`display_name` 為目前名稱） | |
| | `values` | string[] \| null | 代表退訂的值；`null` = 只要有值就算（§5） |
| | `status` | enum | `ACTIVE`、`REMOVED`（終態） |
| | `active_count` | int | 由這條規則加入、現在還沒解除的筆數；同一欄位的舊規則不算在內 |
| | `created_by` `created_at` `removed_by` `removed_at` | `UserRef` \| null、time（`removed_at` 可 null） | |

紀錄（含已解除的）不提供修改或刪除。

## §3 查詢、標記與解除

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| GET | `/api/v1/profiles/{profile_id}/suppression` | — | `200` `ProfileSuppression` | `404` `PROFILE_NOT_FOUND` |
| GET | `/api/v1/suppressions` | 皆選填：`status`（預設 `ACTIVE`）、`source`、`matched`（bool：有沒有認到客戶）、`import_id`、`rule_id`、`q`（1–200 字，不可全是空白；見下「用 `q` 查人」）、`cursor`、`limit`（1–100，預設 20） | `200` `Page<Suppression>`＋`suppressed_customers`（目前被封鎖的客戶數）＋`unmatched_identifiers`（未解除、還沒認到客戶的相異識別碼數），兩個數字不受篩選影響；依 `created_at` 新到舊 | `400` |
| GET | `/api/v1/suppressions/{suppression_id}` | — | `200` `{ "suppression": Suppression, "same_person": Suppression[], "active_count": int, "as_of": time }`：`same_person` = 同一人未解除的封鎖，最新的 100 筆，新到舊（自己未解除時也算在內）；沒認到客戶時 = 同一識別碼的；`active_count` = 總筆數 | `404` `SUPPRESSION_NOT_FOUND` |
| POST | `/api/v1/suppressions` | `profile_id`、`note`? | `201` `Suppression`（`MANUAL`）；這位客戶已有未解除的 `MANUAL` → `200` 回原來那筆，不改內容 | `400`、`404` `PROFILE_NOT_FOUND` |
| POST | `/api/v1/suppressions/{suppression_id}/lift` | `active_count`、`as_of`（管理員看到的，取自上面兩個查詢）、`reason`（去前後空白後 1–200 字），皆必填 | `200` `{ "lifted_count": int }`：這個人的封鎖全部解除 | `400`、`404` `SUPPRESSION_NOT_FOUND`、`409` `SUPPRESSION_LIFTED`（帶的這筆已解除，先檢查這項）／`SUPPRESSION_CHANGED`（跟管理員看到的不同） |

- **用 `q` 查人**：`q` 依 `profiles.md` §3 的四種比對（正規化後完全相同，不做部分比對）換成候選的客戶 ID 與識別碼，回傳下面兩類的聯集，同一筆只列一次。歸屬看查詢當下；跟其他篩選是「且」（要查已解除的須帶 `status=LIFTED`）；排序與分頁照本端點；都沒有 → `200` 空清單
  - 候選對到現在的客戶：這個人的封鎖全部列出，`target` 是他本人或他目前擁有的任一識別碼都算，不限於 `q` 的那一個
  - 還不認得的識別碼：`target` 就是候選識別碼的那些
- 例：Amy 的客戶 ID 是 `01JCXYZPR0F11E000000000001`，擁有 `EMAIL` `amy@example.com`、`PHONE` `+886912345678`、`MEMBER_ID` `M-10023`。名單上有三筆：S1 上傳 `amy@example.com`（封鎖中）；S2 上傳 `+886987654321`（封鎖中，還不認得）；S3 在 Amy 的客戶頁標記（已解除）

| `q`（其他篩選不帶） | 結果 |
|---|---|
| `Amy@Example.com`、`0912-345-678`、`M-10023`、Amy 的客戶 ID | S1（四種都一樣；加上 `status=LIFTED` → S3） |
| `0987-654-321` | S2；這支電話之後歸到 Amy，本列與上一列的五種查法都回 S1、S2 |
| `amy@`、`M-100`（只有一部分） | 空 |
| `amy.work@example.com`（Amy 也在用，但平台沒有這筆識別碼） | 空：平台不知道這是 Amy |

- 解除以人為單位、一個交易、不限筆數：帶他任一筆未解除的 `suppression_id`（客戶頁取 `active[0]`），同一人（範圍同 `same_person`）的全部一起解除，每一筆都記下操作者、時間與原因
- 他目前未解除的筆數不等於 `active_count`，或有 `created_at` 晚於 `as_of` 的 → `409` `SUPPRESSION_CHANGED`，一筆都不解除；畫面重讀後再決定，看完才新加的封鎖不會在不知情下被解除。與解除同時寫入、來不及看到的那筆會留著，他仍被封鎖
- 解除立即生效；之前被擋下的訊息不補送
- 解除後可以再被加入，產生新的一筆

## §4 上傳名單

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| POST | `/api/v1/suppression-imports/preview` | `type`（`IdentifierType`）、`values`（string[]，1–50,000 個） | `200` `ImportResult`；不寫入 | `400` |
| POST | `/api/v1/suppression-imports` | 同上＋`file_name`?（≤ 200 字）、`note`?（≤ 200 字） | `201` `{ "import": SuppressionImport, "result": ImportResult }`；一個交易 | `400`（含沒有任何可用的識別碼，`errors[].field` = `values`） |
| GET | `/api/v1/suppression-imports` | `cursor`、`limit`（1–100，預設 20） | `200` `Page<SuppressionImport>`，依 `created_at` 新到舊 | `400` |

- 一次上傳只收一種識別碼。檔案由前端在瀏覽器讀取、解碼、取出選定的那一欄，API 只收 JSON，不收檔案
- 格式不對 = 不符 `profiles.md` §1.1，或 `EMAIL` 正規化後超過 320 字元。這些列略過並列出，不影響其他列；同一份檔案再傳一次會再加一批，已封鎖的人狀態不變

## §5 送件資料的退訂欄位

管理員指定某個客戶屬性是「退訂欄位」與代表退訂的值；客戶資料寫入時（`PUT /profiles` 與收件區），這個屬性**從不是退訂值變成退訂值** → 同一交易加一筆 `FIELD` 封鎖，`target` = 該客戶（同一條規則對他已有未解除的就不再加；別條規則的不算，見下「重新指定」）。新客戶第一次寫入就帶退訂值也算。

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| GET | `/api/v1/suppression-rules` | `status`（預設 `ACTIVE`） | `200` `{ "items": SuppressionRule[] }`，依 `created_at` 新到舊；不分頁 | `400` |
| POST | `/api/v1/suppression-rules/preview` | `field_id`、`values`（string[] \| null，必填） | `200` `{ "matched", "already_suppressed", "with_value", "as_of" }`：現在符合退訂值的客戶數、其中已被封鎖的、這個欄位有值的客戶數；不寫入 | `400`、`404` `FIELD_NOT_FOUND`、`409` `SUPPRESSION_RULE_EXISTS`、`503` `SERVICE_UNAVAILABLE`（逾時） |
| POST | `/api/v1/suppression-rules` | 同上 | `201` `SuppressionRule`；同一交易把現在就符合的客戶全部封鎖（`active_count`） | 同上 |
| POST | `/api/v1/suppression-rules/{rule_id}/remove` | — | `200` `SuppressionRule`（`REMOVED`）：之後不再加入；已加入的封鎖**不變** | `404` `SUPPRESSION_RULE_NOT_FOUND`、`409` `SUPPRESSION_RULE_REMOVED` |

| 欄位 `data_type` | `values` |
|---|---|
| `BOOLEAN` | 恰一個：`["true"]` 或 `["false"]`（例：欄位是「同意行銷」時選 `false`） |
| `STRING` `ENUM` `NUMBER` | 1–20 個，各 1–200 字、去前後空白後不重複；或 `null` |
| `DATE` `DATETIME`（例：退訂日期） | 只能 `null` |
| `ARRAY` | 不能指定 → `400` |

- 欄位須是 `ACTIVE` 的客戶屬性（`scope` = `PROFILE`），否則 `400`；同一欄位最多一條 `ACTIVE` 規則（→ `409` `SUPPRESSION_RULE_EXISTS`）、全部最多 10 條（→ `400`）。要改值就移除再指定
- 比對：把資料的值（字串、數字、布林）轉成文字，去前後空白、不分大小寫後與 `values` 相同就算；`true` 與 `"TRUE"`、`1` 與 `"1"` 相同；數字依資料的寫法，`1.0` 與 `1` 不同。`values` = `null` 時去空白後不是空字串就算。缺值、物件、陣列不算
- 值改回不是退訂值、屬性被刪除、欄位停用、規則被移除：都不解除既有封鎖。欄位停用時規則照常作用；規則 `ACTIVE` 時欄位不能改型別（`fields.md` §4）
- 管理員解除後，來源重複送退訂值不會再封鎖；要先變成不是退訂值、再變回退訂值才會（D-110）
- **重新指定**：同一欄位移除後再指定 = 新的規則（新 `rule_id`），現在符合的客戶每人加一筆，不管舊規則留下的還在不在、有沒有被解除過。例：客戶 A 因規則 R1 被封鎖 → 移除 R1（A 仍被封鎖，R1 的 `active_count` = 1）→ 重新指定得到 R2：R2 的 `active_count` = 1、A 的 `active_count` = 2；只整批解除 R1（§6）後 A 仍因 R2 被封鎖
- 資料寫入與指定同時發生時，不漏任何一位：指定成功後，凡是值為退訂值、且之後沒有被管理員解除過的客戶都有封鎖
- 指定與改型別、停用同一個欄位同時發生時，依先後處理，不會都用舊資料通過：指定先成功 → 改型別 `409` `FIELD_IN_USE`，停用照常成功；改型別或停用先成功 → 指定依新的型別與狀態檢查，不符就 `400`
- 送件方不必改格式；沒有退訂欄位、或值不是退訂值的客戶 = 未封鎖（含「不知道有沒有同意」的人）

## §6 整批解除（D-109）

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| POST | `/api/v1/suppression-imports/{import_id}/lift` | `reason`（同 §3） | `200` `{ "lifted_count": int, "import": SuppressionImport }`：解除這次上傳加入、還沒解除的全部 | `400`、`404` `SUPPRESSION_IMPORT_NOT_FOUND`、`409` `SUPPRESSION_LIFTED`（沒有可解除的） |
| POST | `/api/v1/suppression-rules/{rule_id}/lift` | `reason` | `200` `{ "lifted_count": int, "rule": SuppressionRule }`；規則須先移除 | `400`、`404` `SUPPRESSION_RULE_NOT_FOUND`、`409` `SUPPRESSION_RULE_ACTIVE`（還沒移除）／`SUPPRESSION_LIFTED` |

只解除那一批自己加的；同一個人另有別的封鎖（別次上傳、客戶頁標記、退訂欄位）就仍被封鎖。只有 `ADMIN`；每一筆都記下操作者、時間與原因。

## §7 範例

`POST /api/v1/suppression-imports` `{ "type": "EMAIL", "values": ["Amy@Example.com", "amy@example.com", "bob@example.com", "not-an-email"], "file_name": "退訂-12月.csv" }`（只認得 amy）→ `201`

```json
{ "import": { "import_id": "01JG0IMPORT0000000000000A1", "type": "EMAIL", "file_name": "退訂-12月.csv", "note": null,
    "total": 4, "added": 2, "duplicated": 1, "invalid": 1, "active_count": 2,
    "created_by": { "user_id": "01JD0USER0000000000000001", "display_name": "營運小組" }, "created_at": "2026-12-28T03:00:00Z" },
  "result": { "total": 4, "added": 2, "duplicated": 1, "invalid": 1, "matched": 1, "unmatched": 1, "already_suppressed": 0,
    "invalid_rows": [ { "row": 4, "message": "格式不正確" } ] } }
```

之後 `PUT /api/v1/profiles/01JCXYZPR0F11E000000000009` `{ "identifiers": [ { "type": "EMAIL", "value": "bob@example.com" } ] }` → `200`；接著 `GET /api/v1/profiles/01JCXYZPR0F11E000000000009/suppression` → `200`

```json
{ "suppressed": true, "active_count": 1, "lifted": [], "as_of": "2026-12-28T03:05:00Z",
  "active": [ { "suppression_id": "01JG0SUPPRESSION00000000B1", "target": { "type": "EMAIL", "value": "b***@example.com", "masked": true },
    "profile_id": "01JCXYZPR0F11E000000000009", "profile_name": null,
    "profile_identifier": { "type": "EMAIL", "value": "b***@example.com", "masked": true },
    "source": "IMPORT", "import_id": "01JG0IMPORT0000000000000A1", "rule_id": null, "source_name": "退訂-12月.csv", "note": null,
    "status": "ACTIVE", "created_by": { "user_id": "01JD0USER0000000000000001", "display_name": "營運小組" },
    "created_at": "2026-12-28T03:00:00Z", "lifted_by": null, "lifted_at": null, "lift_reason": null } ] }
```

`POST /api/v1/suppressions/01JG0SUPPRESSION00000000B1/lift` `{ "active_count": 1, "as_of": "2026-12-28T03:05:00Z", "reason": "客戶來電要求恢復" }`：編輯者 → `403` `FORBIDDEN`；管理員 → `200` `{ "lifted_count": 1 }`；沒帶 `reason` → `400`，`errors[0].field` = `reason`
