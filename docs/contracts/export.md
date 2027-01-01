# 契約：名單匯出與出件區（v1，v0.5.0）

<!-- 唯一的真相：§1～§5 是前後端的 HTTP 介面，§6 是出件區帳號與核心之間的介面（PostgreSQL view）。設計取捨見 docs/design/export.md；規則 docs/domain/rules.md「名單匯出」；DDL 語意 spec 07 §12「V21」「V22」 -->

- 通用規則、錯誤格式與錯誤碼：`journey-engine.md` §1、§5；受眾與版本：`audience.md`；「被封鎖」：`suppression.md` §1；識別碼：`profiles.md` §1.1；欄位：`fields.md`
- 角色（`auth.md` §2）：全部只有 `ADMIN`。查預覽、建立、下載、放到出件區、收回只收 session（紀錄要對得到人，Bearer → `403`）；其他 `GET` 另收管理金鑰
- 除了 CSV 與出件區，任何回應、錯誤、log 都不含名單內容（識別碼、屬性值、客戶 ID）

## §1 名單怎麼算

一次匯出 = 建立後由背景把受眾算一次（那一刻是 `snapshot_at`）、存成名單快照；CSV 與出件區都讀這一份，不會隨受眾變動。

| 步驟 | 規則 |
|---|---|
| 1 成員 | 建立時的受眾最新版本（含它引用的受眾，固定在建立當下的版本），以 `snapshot_at` 為「現在」計算 |
| 2 扣掉被封鎖的 | 跟成員在同一時間點判斷 |
| 3 扣掉沒有識別碼的 | 勾選的識別碼**一種都沒有**的人不放；至少有一種就放，沒有的那格留空，不用別種識別碼代替 |
| 4 其餘放進名單 | 一人一列。狀態未知的人照放，只計數 |

- 同一種識別碼有好幾個時只取一個：最近加入的，同時加入取 `value` 字典序最小的
- 被封鎖又沒有識別碼的人只算在「被封鎖」
- **狀態未知**：在名單裡、但所有 `ACTIVE` 退訂欄位（`suppression.md` §5）都沒有值的人；一個退訂欄位都沒指定時 = 全部。「有值」同該節 `values` = `null` 的比對
- 快照做好**之後**才被封鎖的人（D-112）：每次下載 CSV、每次查出件區都查當下的封鎖名單，封鎖中的人不輸出；解除後恢復輸出。快照內容與 `counts` 不變。已經下載或讀走的收不回

## §2 資料模型

| 型別 | 欄位 | 型別 | 規則 |
|---|---|---|---|
| `ExportCounts` | `members` | int | 受眾人數 = `suppressed` + `no_identifier` + `exported` |
| | `suppressed` `no_identifier` `exported` | int | §1 步驟 2、3、4 |
| | `consent_unknown` | int | `exported` 裡狀態未知的人數 |
| | `identifiers` | `{ "type", "people", "multiple" }[]` | 五種 `IdentifierType` 各一筆、固定順序（`profiles.md` §1）：沒被封鎖的成員裡有這種識別碼的人數、其中有兩個以上的人數；不受勾選影響 |
| `ExportStatus` | — | enum | `PREPARING`（製作中）`READY` `FAILED`（終態）`EXPIRED`（終態；到了 `expires_at` 就是，不等實際刪除） |
| `ExportColumn` | `kind` | enum | `IDENTIFIER`、`ATTRIBUTE` |
| | `key` | string | `IdentifierType`，或屬性鍵 |
| | `header` | string | 欄名（§4），建立時固定；這裡與出件區都是原文，防公式的 `'` 只在 CSV 加 |
| | `field_id` `data_type` `sensitivity` | string \| null | 只有 `ATTRIBUTE` 有值，建立當下的 |
| `Export` | `export_id` | string（ULID） | |
| | `segment_id` `segment_name` `segment_version` | string、string、int | 建立當下的；受眾之後改名、刪除都不變 |
| | `status` | `ExportStatus` | |
| | `failure` | enum \| null | `FAILED` 必有：`QUERY_TIMEOUT`（計算太久）`TOO_MANY_ROWS`（`exported` 超過 1,000,000）`PROCESSING_FAILED`；各在什麼情況見 §3 |
| | `columns` | `ExportColumn[]` | 先識別碼（固定順序）、後屬性（依請求順序） |
| | `counts` | `ExportCounts` \| null | 快照當下；`PREPARING`、`FAILED` 為 `null`，`EXPIRED` 保留 |
| | `created_by` `created_at` | `UserRef`、time | |
| | `snapshot_at` `csv_expires_at` `expires_at` | time \| null | 名單的時間、CSV 可下載到何時、快照保留到何時（§5）；`PREPARING`、`FAILED` 為 `null` |
| | `csv_available` | bool | 現在能不能下載：`READY` 且還沒到 `csv_expires_at` |
| | `readers` | `{ "name", "status", "shared_by", "shared_at" }[]` | 這份名單放給哪些出件區帳號，依 `name`，**同一個 `name` 最多一筆**；`status` 同 `OutboundReader`，另有 `MISSING`：當時放的那個帳號已經不在（刪除、刪掉後同名重建、改名、移出出件區），現在沒有人能憑這一筆讀到名單；`EXPIRED` 為 `[]` |
| | `purged_at` | time \| null | 快照內容實際刪除的時間 |
| `ExportEvent` | `event_id` `at` `actor` | string、time、`UserRef` | |
| | `action` `reader` | enum、string \| null | `DOWNLOADED`（`reader` = `null`）、`SHARED`、`UNSHARED` |
| `OutboundReader` | `name` `status` | string、enum | 資料庫帳號名稱；`ACTIVE`、`REVOKED`（已撤銷，不能登入） |

`Export`（扣掉名單內容）與 `ExportEvent` 就是匯出紀錄：一直保留，沒有修改或刪除的 API。

## §3 端點

| Method | Path | Request | 成功 | 錯誤 |
|---|---|---|---|---|
| POST | `/api/v1/exports/preview` | `segment_id`、`identifiers`（`IdentifierType[]`，0–5 個） | `200` `{ "segment_version", "counts": ExportCounts, "as_of" }`；最新版本，不寫入。`identifiers` 為 `[]` 時 `exported` = 0 | `400`、`404` `AUDIENCE_NOT_FOUND`、`503` `AUDIENCE_QUERY_TIMEOUT`（排隊與計算的上限同 `audience.md` §2） |
| POST | `/api/v1/exports` | `segment_id`、`segment_version`（預覽拿到的；預覽逾時的話見下）、`identifiers`（1–5 個）、`attributes`（`field_id[]`，0–50 個，必填、可為 `[]`） | `201` `Export`（`PREPARING`），背景製作 | 依序檢查：`400` → `404` `AUDIENCE_NOT_FOUND` → `409` `AUDIENCE_CONFLICT`（版本不是最新）→ `409` `EXPORT_IN_PROGRESS`（同一人對同一受眾還有一份在製作） |
| GET | `/api/v1/exports` | 皆選填：`segment_id`、`status`（逗號分隔）、`cursor`、`limit`（1–100，預設 20） | `200` `Page<Export>`，依 `created_at` 新到舊 | `400` |
| GET | `/api/v1/exports/{export_id}` | — | `200` `{ "export": Export, "suppressed_since": int \| null }`：快照裡現在被封鎖的人數；不是 `READY`、或排隊、查詢逾時（各自以 `CDP_AUDIENCE_QUERY_TIMEOUT` 為限）為 `null`，其他欄位照回。現在會輸出的列數 = `exported` − `suppressed_since` | `404` `EXPORT_NOT_FOUND` |
| GET | `/api/v1/exports/{export_id}/events` | `cursor`、`limit`（同上） | `200` `Page<ExportEvent>`，依 `at` 新到舊 | `400`、`404` |
| GET | `/api/v1/exports/{export_id}/csv` | — | `200` CSV（§4） | `404`、`409` `EXPORT_NOT_READY`（`PREPARING`、`FAILED`）／`EXPORT_CSV_EXPIRED`（到了 `csv_expires_at`，含 `EXPIRED`）。`HEAD` 不支援 → `405`，不記下載 |
| GET | `/api/v1/outbound-readers` | — | `200` `{ "items": OutboundReader[] }`，依 `name`；沒有帳號 = `[]` | — |
| PUT | `/api/v1/exports/{export_id}/readers/{name}` | — | `200` `Export`；已經放給這個帳號 → 不變、不另記一筆。同名那筆是 `MISSING` → 換成現在這個帳號（`shared_by`、`shared_at` 更新），記一筆 `SHARED` | 依序檢查：`404` `EXPORT_NOT_FOUND` → `409` `EXPORT_NOT_READY`／`EXPORT_EXPIRED` → `404` `OUTBOUND_READER_NOT_FOUND` → `409` `OUTBOUND_READER_REVOKED`（放過之後才撤銷的也是） |
| DELETE | `/api/v1/exports/{export_id}/readers/{name}` | — | `200` `Export`；移除這個 `name` 的那一筆（`MISSING`、`REVOKED` 也可以），記一筆 `UNSHARED`。`readers` 裡沒有這個 `name`（含 `EXPIRED`）→ 不變、不另記一筆 | `404` `EXPORT_NOT_FOUND` |

- **預覽逾時（`503` `AUDIENCE_QUERY_TIMEOUT`）也可以建立**：`segment_version` 改帶同一頁讀到的受眾 `version`（`GET /audiences/{segment_id}`，跟預覽回的是同一個數字）。人數等做好後看 `counts`；讀到之後有人改過受眾，一樣回 `409` `AUDIENCE_CONFLICT`，重讀受眾再送
- `attributes` 只收 `ACTIVE`、`scope` = `PROFILE` 的欄位；`identifiers`、`attributes` 不可重複。不符 → `400`，`errors[].field` 如 `attributes[2]`
- **高度敏感（`RESTRICTED`）欄位不能匯出**（D-111）→ `400`，`message`「「身分證字號」是高度敏感欄位，不能匯出」。受眾條件用到高度敏感欄位不影響匯出。看的是建立當下的等級，之後才改成高度敏感的，這份名單不變
- 屬性預設不勾、個資欄位的提醒由前端做；API 只看送來的清單
- 製作：前面沒有別份在做時，數秒內開始；最多做 3 次。`FAILED` 不留任何名單內容；要重來就再建一份

| 製作時發生 | 結果 |
|---|---|
| 超過 `CDP_EXPORT_TIMEOUT` | 立刻 `FAILED`／`QUERY_TIMEOUT` |
| 要放進名單的人（`exported`）超過 1,000,000（剛好 1,000,000 可以） | 立刻 `FAILED`／`TOO_MANY_ROWS` |
| 重試也不會好的錯誤：永久性的資料庫錯誤（清單同 `J/audience/DbErrors`）、非資料庫錯誤 | 立刻 `FAILED`／`PROCESSING_FAILED` |
| 暫時性的資料庫錯誤（`DbErrors.isTransient`，逾時除外） | 留在 `PREPARING`，下一輪再做；第 3 次也失敗就當場 `FAILED`／`PROCESSING_FAILED` |
| 做到一半服務停掉 | 算一次；重啟後再做，已經用完 3 次就 `FAILED`／`PROCESSING_FAILED` |

- 製作要幾秒到幾分鐘，這段期間的變動：受眾的條件、引用的受眾、`columns`（含欄名與敏感等級）照**建立當下**；客戶資料、識別碼、封鎖、退訂欄位的指定、條件裡用到的欄位型別照**製作當下**（`snapshot_at`）。欄位型別剛好在這段期間被改，成員就跟當下的 `/exports/preview`、受眾人數同一套算法，不擋改型別（`fields.md` §4 的 `FIELD_IN_USE` 不看匯出）
- `SHARED`、`UNSHARED` 與變更同一交易

## §4 CSV

| 項目 | 規則 |
|---|---|
| 標頭 | `Content-Type: text/csv; charset=utf-8`、`Cache-Control: no-store`、`Content-Disposition: attachment`，檔名 `<受眾名稱>-<snapshot_at 日期，平台時區，YYYYMMDD>.csv`（`filename*` UTF-8；受眾名稱裡的控制字元與 `\ / : * ? " < > \|` 換成 `_`；另給 ASCII 的 `filename="export-<export_id>.csv"`） |
| 編碼與格式 | UTF-8 帶 BOM；逗號分隔、換行 CRLF（RFC 4180）；第一列是欄名，**每一列後面都有 CRLF，包括最後一列**；一個人都沒有時（照樣是 `READY`）只有欄名那一列。有值的格一律用 `"` 包住（空字串是 `""`），內文的 `"` 寫兩次；沒有值的格兩個逗號之間什麼都不寫 |
| 識別碼欄名 | `EMAIL`「Email」、`PHONE`「手機」、`MEMBER_ID`「會員編號」、`LINE_USER_ID`「LINE 使用者 ID」、`DEVICE_ID`「裝置 ID」 |
| 屬性欄名 | 欄位的 `display_name`；跟前面的欄名相同（不分大小寫）時加上代碼：`手機（mobile）` |
| 值 | 原值，不遮罩；識別碼是正規化後的（手機 `+886912345678`）；字串照原文、數字與布林照 JSON 寫法、陣列與物件寫成 JSON；`null` 與沒有這個鍵 = 沒有值 |
| 列的順序 | 依快照的 `row_no`：同一份名單每次下載順序相同，但誰排在前面沒有意義、不保證 |
| 沒有客戶 ID | CSV 與出件區都不輸出平台的客戶 ID |

**防止試算表把內容當公式**（欄名也適用）：先略過開頭的空白與看不見的字元（Unicode 類別 `Cc` `Cf` `Zs` `Zl` `Zp`：含 Tab、全形空白 U+3000、不換行空白 U+00A0、零寬字元），第一個字是 `=` `+` `-` `@` 或全形 `＝` `＋` `－` `＠`，或整格以 Tab、CR、LF 開頭 → 最前面加一個 `'`。整格符合 `^[+-]?[0-9]+(\.[0-9]+)?$` 的（手機、負數）不加。

| 原值 | CSV 裡 | 原值 | CSV 裡 |
|---|---|---|---|
| `=1+1` | `"'=1+1"` | `+886912345678` | `"+886912345678"` |
| `@SUM(A1)` | `"'@SUM(A1)"` | `-5` | `"-5"` |
| ` =1+1`（前有空白） | `"' =1+1"` | `-` | `"'-"` |
| `＝1+1` | `"'＝1+1"` | `王"小"明, A` | `"王""小""明, A"` |
| `+1+cmd\|' /C calc'!A0` | `"'+1+cmd\|' /C calc'!A0"` | `["a","b"]`（陣列） | `"[""a"",""b""]"` |

- 每次下載先寫好一筆 `DOWNLOADED`（誰、何時）才送出第一個位元組；寫不進去就不給檔案。中途失敗也算一次
- 邊讀邊送，不在伺服器存檔。開始下載後才到 `csv_expires_at` 的照樣給完，但最晚到 `expires_at`（至少再 1 天，§5）：到那時還沒下載完就中斷連線。以取下一頁（每 5,000 列）時判斷，已經取出的那一頁會送完；取滿 `exported` 列就結束，不再多查一頁、也不再判斷到期
- 開始送出後出錯：直接中斷連線，瀏覽器顯示下載失敗；不會用一份看起來完整、其實缺列的檔案結束，也不會把錯誤內容接在檔案後面

## §5 保留與刪除（D-104）

| 內容 | 何時不能再讀 | 何時刪除 |
|---|---|---|
| CSV | `csv_expires_at` = `snapshot_at` + `CDP_EXPORT_CSV_RETENTION`（預設 7 天） | 平台不存 CSV 檔，到期後不再產生 |
| 快照（識別碼、屬性值、客戶 ID） | `expires_at` = `snapshot_at` + `CDP_EXPORT_RETENTION`（預設 180 天）；API 與出件區都以時間判斷，不等刪除 | 到期後由背景分批刪除，刪完寫 `purged_at`；失敗就下一輪再試，到期滿 1 天還沒刪完記一筆 `log.error`（只有 `export_id`） |
| `Export`、`ExportEvent` | 一直可查 | 不刪 |

- 期限那一刻就算到期（`now >= csv_expires_at` 不能下載，`now >= expires_at` 是 `EXPIRED`）
- 兩個期限在快照做好時寫進紀錄；之後改設定只影響新的匯出

| 設定 | 沒設或空白 | 可用範圍（不符或不是期間格式 → 後端拒絕啟動，訊息寫出變數名稱） |
|---|---|---|
| `CDP_EXPORT_CSV_RETENTION` | `P7D` | 1 秒～7 天：只能調短（D-104） |
| `CDP_EXPORT_RETENTION` | `P180D` | 最長 180 天：只能調短（D-104）；至少比 `CDP_EXPORT_CSV_RETENTION` 長 1 天 |
| `CDP_EXPORT_TIMEOUT` | `PT5M` | 1 秒～1 小時 |

## §6 出件區（資料庫帳號讀的 view）

- 連線：核心同一個 PostgreSQL 資料庫，schema `outbound`；每個讀取方一個帳號，是群組角色 `cdp_outbound_reader` 的成員，名稱符合 `^[a-z][a-z0-9_]{2,62}$`。一律 `sslmode=verify-full`
- 只看得到管理員在 §3 放給**這個帳號**的名單；以 `session_user` 判斷，`SET ROLE` 改不了
- 到期、收回、撤銷帳號、之後被封鎖（§1），對**之後開始的每一個查詢**生效；到期以查詢開始當下的資料庫時鐘判斷，到期前就開著的交易也一樣讀不到
- 唯一的例外：已經開始的查詢與已開的 cursor（含宣告了還沒取的）會照開始時的資料讀完，等同已讀走；cursor 最長到連線結束（`WITH HOLD` 在交易提交後還能取）。已開的 cursor 只有一種情況會是 0 列：一次都沒取過，到期後資料庫才第一次算它的結果。一般 cursor 是到期後才第一次取；`WITH HOLD` 是到期後才提交（提交時算出整份結果）。撤銷會中斷連線，跟著結束；收回與到期不會中斷連線
- 兩個 view 只接受 `READ COMMITTED` 交易（`READ UNCOMMITTED` 在 PostgreSQL 等同它，也接受），這是 PostgreSQL 的預設。固定快照的層級（`REPEATABLE READ`、`SERIALIZABLE`）看不到交易開始後的收回與封鎖，一律報錯：`SQLSTATE` `0A000`，訊息寫出目前層級、`HINT` 寫改法；有沒有名單都一樣報錯，不會回空的。例外：本來就不可能回列的查詢（例：`LIMIT 0`、`WHERE false`），資料庫不必讀 view，直接回空、不報錯。所以這種查詢不能用來確認層級設對了，要用 `SELECT count(*) FROM outbound.list`
- 讀取工具有交易層級設定的要設成 `READ COMMITTED`；`postgres_fdw` 固定用 `REPEATABLE READ` 以上、改不掉，不能直接接，要用一般連線查詢後再匯入

| view | 欄位 | 說明 |
|---|---|---|
| `outbound.list` | `list_id` text、`name` text、`taken_at` `shared_at` `expires_at` timestamptz、`columns` jsonb | `list_id` = `export_id`，`name` = `segment_name`，`taken_at` = `snapshot_at`；`columns` = `ExportColumn[]`（只有 `kind` `key` `header` `data_type`） |
| `outbound.list_member` | `list_id` text、`row_no` int、`identifiers` jsonb、`attributes` jsonb | 一人一列，只有匯出時勾選的識別碼與屬性。`identifiers` 以 `IdentifierType` 為鍵，`attributes` 以屬性鍵為鍵、保留 JSON 型別；沒有值的鍵不出現。不加 `'`（§4 只管 CSV）。`row_no` 是正整數，在同一份名單內唯一，可用來分批讀（見下「怎麼讀才完整」）；順序沒有意義，可能跳號 |

| 出件區帳號做 | 結果 |
|---|---|
| 讀別的帳號的名單 | 0 列、不報錯，跟讀不存在的名單一樣。例外：查詢計畫（`EXPLAIN`）看得到底表的列數，推得出平台有幾份名單、某個 `list_id` 存不存在；看不到內容 |
| 讀 `public`、`landing` 的任何表與 view | `permission denied`（PostgreSQL 系統目錄裡的資料表名稱與大約列數、帳號名稱看得到，內容看不到） |
| 在 `REPEATABLE READ`、`SERIALIZABLE` 交易裡讀任一 view（含自己改 `default_transaction_isolation`） | 報錯 `0A000`（例外見上） |
| 對兩個 view `INSERT`、`UPDATE`、`DELETE`；建表、建暫存表 | 失敗 |

**怎麼讀才完整**（SQL 見 §7；連線與工具設定見 `tools/outbound/README.md`）

名單到期或被收回之後，查詢不報錯，只回 0 列。所以 0 列不代表讀完，也不代表沒有人。**開始讀之前先查一次 `outbound.list`，記下 `shared_at`**，讀完後照下表判斷；開始前就查不到這份名單，就不用讀。

| 讀法（依建議順序） | 適合 | 怎樣算讀完整 |
|---|---|---|
| 1. 一個查詢讀完整份 | 一般情況都先用這個 | 沒有報錯，而且有讀到列。一列都沒有：比 `shared_at` |
| 2. cursor：同一個交易裡分次 `FETCH` | 名單太大，讀取方的記憶體放不下，或一個查詢會超過帳號的時間限制（見下表「建立」） | 宣告後馬上取第一批，一直取到沒有列；沒有報錯，而且有讀到列。一列都沒有：比 `shared_at` |
| 3. `row_no` 區間：拆成很多個查詢 | 工具不能用 cursor，或不能讓交易一直開著 | 每一段都沒有報錯，而且不管讀到幾列都要比 `shared_at`，結果是「相同」 |

比 `shared_at`：讀完後再查一次 `outbound.list`，跟開始前記下的比。

| 結果 | 意思 | 接著做 |
|---|---|---|
| 相同 | 讀的期間名單一直都在 | 讀到的就是全部；一列都沒有 = 現在沒有可以給的人 |
| 不同 | 讀的期間被收回，又重新放 | 丟掉已讀的，整份重讀 |
| 查不到 | 已到期、被收回，或帳號被撤銷 | 丟掉已讀的，這份名單現在不能讀 |

- 讀法 3 先取 `max(row_no)`，再每次讀一段號碼，直到超過它；中間某一段是 0 列也要繼續。`max(row_no)` 是空值就不用分段讀，直接比 `shared_at`。每一段各自拿掉當下被封鎖的人
- 只數人數時，`count(*)` 得到 0 也算一列都沒有，要比 `shared_at`：名單被收回時它照樣回一列、值是 0
- 報錯或斷線：丟掉已讀的，整份重讀
- 讀法 3 每一段都要重新判斷封鎖，通常比前兩種慢。這個成本每一段都要付，跟一段讀幾列幾乎無關，平台客戶越多越高，所以段不要切小，建議一段 5,000 列以上。不要改用 `ORDER BY row_no LIMIT n` 往後翻：每次都要處理後面所有的列，名單越大越慢。這裡只比較快慢，不保證要花多久

| 帳號動作（代管方維運，D-105；不提供 API 或畫面） | 做法 | 效果 |
|---|---|---|
| 建立 | `tools/outbound/reader-create.sql`，給帳號名稱 | 產生隨機密碼只顯示一次；`LOGIN`、連線上限 5。帳號設定五項：`statement_timeout`、`idle_in_transaction_session_timeout` 各 5 分鐘；`default_transaction_read_only` 為 `on`；`default_transaction_isolation` 為 `read committed`；`enable_nestloop` 為 `off`（只為了大名單讀得快，不影響讀到什麼）。這五項帳號自己都改得掉，權限界線是授權與 view 的條件。一開始讀不到任何名單。名稱已存在（含送件帳號）、或資料庫仍對 `PUBLIC` 開放 `TEMPORARY` → 失敗、什麼都不建 |
| 撤銷 | `tools/outbound/reader-revoke.sql` | 分兩步：先 `NOLOGIN` 並提交，從這一刻起不能再登入、還連著的之後查詢也讀到 0 列；再中斷它的全部連線並確認沒有剩下。第二步失敗 → 明確報錯、結束碼不是 0，第一步照樣有效；可以重跑 |
| 換密碼 | `tools/outbound/reader-rotate.sql` | 舊密碼立即失效；不會重新啟用已撤銷的帳號 |

- 撤銷與換密碼只接受出件區帳號（`cdp_outbound_reader` 的直接成員、不帶 `ADMIN`、不是超級使用者、不是執行者本身），其他一律失敗
- 帳號刪掉後用同一個名稱重建，是另一個帳號：看不到以前放給舊帳號的名單，那一筆在 `readers` 顯示 `MISSING`，管理員要重新放（§3 `PUT`）。帳號改名也一樣

## §7 範例

`POST /api/v1/exports` `{ "segment_id": "01JF0SEGMENT000000000000A1", "segment_version": 3, "identifiers": ["EMAIL", "PHONE"], "attributes": ["01JF0F1E1D0000000000000001"] }` → `201`（`status` = `PREPARING`）；完成後 `GET /api/v1/exports/01JG1EXP0RT000000000000001` → `200`

```json
{ "export": { "export_id": "01JG1EXP0RT000000000000001", "segment_id": "01JF0SEGMENT000000000000A1", "segment_name": "高價值沉睡客戶",
    "segment_version": 3, "status": "READY", "failure": null,
    "columns": [ { "kind": "IDENTIFIER", "key": "EMAIL", "header": "Email", "field_id": null, "data_type": null, "sensitivity": null },
      { "kind": "IDENTIFIER", "key": "PHONE", "header": "手機", "field_id": null, "data_type": null, "sensitivity": null },
      { "kind": "ATTRIBUTE", "key": "member_tier", "header": "會員等級", "field_id": "01JF0F1E1D0000000000000001", "data_type": "ENUM", "sensitivity": "PUBLIC" } ],
    "counts": { "members": 42, "suppressed": 3, "no_identifier": 2, "exported": 37, "consent_unknown": 12,
      "identifiers": [ { "type": "EMAIL", "people": 35, "multiple": 1 }, { "type": "PHONE", "people": 20, "multiple": 0 },
        { "type": "MEMBER_ID", "people": 39, "multiple": 0 }, { "type": "LINE_USER_ID", "people": 0, "multiple": 0 }, { "type": "DEVICE_ID", "people": 0, "multiple": 0 } ] },
    "created_by": { "user_id": "01JD0VSER00000000000000002", "display_name": "營運主管" }, "created_at": "2026-12-28T03:00:00Z",
    "snapshot_at": "2026-12-28T03:00:02Z", "csv_expires_at": "2027-01-04T03:00:02Z", "expires_at": "2027-06-26T03:00:02Z", "csv_available": true,
    "readers": [ { "name": "agency_a", "status": "ACTIVE", "shared_by": { "user_id": "01JD0VSER00000000000000002", "display_name": "營運主管" }, "shared_at": "2026-12-28T03:10:00Z" } ],
    "purged_at": null },
  "suppressed_since": 1 }
```

`GET …/csv`（37 − 1 = 36 列資料，這裡只列其中兩列；順序不保證）

```text
"Email","手機","會員等級"
"amy@example.com","+886912345678","GOLD"
"bob@example.com",,"SILVER"
```

以出件區帳號 `agency_a` 連線：

```sql
-- 有哪些名單；記下要讀的那份的 shared_at
SELECT list_id, name, shared_at, expires_at FROM outbound.list;

-- 讀法 1：一個查詢讀完整份
SELECT identifiers ->> 'EMAIL' AS email, attributes ->> 'member_tier' AS tier
FROM outbound.list_member WHERE list_id = '01JG1EXP0RT000000000000001';

-- 讀法 2：cursor，重複 FETCH 到沒有列
BEGIN;
DECLARE c CURSOR FOR
  SELECT identifiers, attributes FROM outbound.list_member WHERE list_id = '01JG1EXP0RT000000000000001';
FETCH 5000 FROM c;
COMMIT;

-- 讀法 3：row_no 區間
SELECT max(row_no) FROM outbound.list_member WHERE list_id = '01JG1EXP0RT000000000000001';
SELECT identifiers, attributes FROM outbound.list_member
WHERE list_id = '01JG1EXP0RT000000000000001' AND row_no > 0 AND row_no <= 5000;  -- 下一段：> 5000、<= 10000

-- 讀完後再查一次，比 shared_at（哪些情況要比見 §6）
SELECT shared_at FROM outbound.list WHERE list_id = '01JG1EXP0RT000000000000001';

-- 其他資料表讀不到
SELECT 1 FROM public.profile;  -- ERROR: permission denied for table profile
```
