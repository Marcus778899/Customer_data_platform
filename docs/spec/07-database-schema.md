# 07 — 資料表總覽（實作層）

> **本檔是彙整，不是正本。** 每個欄位的語意正本仍在 `01`~`06`，本檔只做兩件事：
> 1. 把散落各處的表定義收在一頁，讓寫 migration 時不必翻五份規格
> 2. 記錄「契約 → DDL」翻譯過程中做的落地決策（型別對照、主鍵、索引、約束）
>
> 契約語意有疑義時以 `01`~`06` 為準；DDL 形狀有疑義時以本檔為準。

---

## 1. 全表清單

| 表 | 承載的契約 | 語意正本 | Flyway | 狀態 |
|---|---|---|---|---|
| `journey_definition` | 旅程定義 | `03` §1, §2, §3 | V1 | Phase 0 |
| `enrollment_record` | `EnrollmentState` 的實作層 | `02` §9 | V1 | Phase 0 |
| `node_trace` | `EnrollmentTrace` | `02` §8 | V1 | Phase 0 |
| `event` | 事件契約（最小版） | `01` §3 | V1（V2 加 `dispatched_at`；V5 PK 改 `event_id`） | Phase 0 |
| `effect_outbox` | Effect 交易外寄箱 | `04` §5、本檔 §10 | V2 | v0.1.0 |
| `delivery_task` | 發送紀錄完整版（任務級狀態，consumer 冪等依據） | `05` §6、本檔 §10 | V2 | v0.1.0（v0.3.0 起擴充 `05` §6 的完整狀態） |
| `mock_channel_message` | Mock 通道已送出的訊息（驗收計數） | 本檔 §10 | V2 | v0.1.0 |
| `app_user` | 登入使用者與角色 | `docs/contracts/auth.md`、本檔 §12 | V6 | v0.2.0 |
| `profile`、`profile_identifier` | 最小 ProfileStore（`04` §8）與客戶搜尋 | `docs/contracts/profiles.md`、本檔 §12 | V7 | v0.2.0 |
| `journey` | 旅程生命週期與草稿（版本仍在 `journey_definition`） | `docs/contracts/journeys.md`、本檔 §12 | V8 | v0.3.0（D-055） |
| `journey_review` | 旅程送審與審核紀錄（D-056） | `docs/contracts/journeys.md` §3.2、本檔 §12 | V8 | v0.3.0（D-055） |
| `app_user_audit` | 使用者帳號稽核紀錄（D-098） | `docs/contracts/auth.md` §4.1、本檔 §12「V13」 | V13 | v0.4.0 |
| `field_definition`、`event_definition` | 資料字典 | `docs/contracts/fields.md`、本檔 §12「V16」 | V16 | v0.5.0 |
| `audience`、`audience_version` | 受眾與版本 | `docs/contracts/audience.md`、本檔 §12「V17」 | V17 | v0.5.0 |
| `audience_watch`、`audience_watch_member`、`audience_entry_hold` | 「進入受眾就觸發」的進出紀錄 | `docs/contracts/journeys.md` §4.2、本檔 §12「V19」 | V19 | v0.5.0 |
| `suppression`、`suppression_import`、`suppression_rule` | 封鎖名單、上傳批次、退訂欄位 | `docs/contracts/suppression.md`、本檔 §12「V20」 | V20 | v0.5.0 |
| `audience_export`、`audience_export_member`、`audience_export_event` | 匯出紀錄、名單快照、下載與出件區的操作紀錄 | `docs/contracts/export.md`、本檔 §12「V21」 | V21 | v0.5.0 |
| `audience_export_reader`、schema `outbound`（兩個 view） | 出件區：名單放給哪個帳號 | `docs/contracts/export.md` §6、本檔 §12「V22」 | V22 | v0.5.0 |

### ⚠️ 客戶資料不在這張清單裡

上表**沒有 `profile` 表**，這不是遺漏。裁決 3 把 `ProfileStore` / `SegmentEngine` 歸為「資料抽象」——**旅程引擎不擁有客戶資料，只透過介面問**。

| 層面 | 現況 |
|---|---|
| 怎麼**描述**受眾條件 | ✅ `06` 條件樹與資料字典 |
| 引擎怎麼**問** | ✅ `04` §8 的 `ProfileStore` / `SegmentEngine` 介面 |
| 客戶資料怎麼**存**、受眾包怎麼**算**、身分怎麼**解析** | ❌ 未定義，Phase 3 |

（v0.2.0 起有 `profile`、v0.5.0 起有受眾，見 §12；引擎仍只透過介面問。）

因此 `enrollment_record.profile_id` 只是個**外部識別碼**，指向一個本系統裡尚不存在的實體。Phase 0/1 塞任意 ULID 都能跑通整條旅程——這正是抽象有效的證據。

`AudienceSourceNode` 同理：`03` §5 有節點定義、schema 驗得過，但計劃書 Phase 3 才「接上引擎」。現在它畫得出來、推不動。

---

## 2. 共通約定

### 型別對照

契約層的 Java 型別翻成 Postgres 的固定對應，**四張表一致，不逐表重新決定**：

| 契約層 | Postgres | 理由 |
|---|---|---|
| `String`（ULID） | `TEXT` | Postgres 不帶長度的 `VARCHAR` 與 `TEXT` 完全等價；統一用 `TEXT`，避免看起來像有差別 |
| `Instant` | `TIMESTAMPTZ` | README 共通約定：儲存一律 UTC |
| `enum`（`EnrollmentStatus` 等） | `TEXT` | 不用 Postgres `ENUM` 型別——增減值要 `ALTER TYPE`，跨 migration 很痛。約束靠 `CHECK` 或應用層 |
| `Map` / `List` / 巢狀物件 | `JSONB` | 需要索引與運算子支援，不用 `JSON` |
| `int` | `INT` | |
| `long`（`seq`） | `BIGINT` | |

### 不帶 `tenant_id`（D-063）

一套環境一家公司（D-051）：所有表（含 v0.2.0 新表與 DESIGN-04 的整合介面表）都不帶 `tenant_id`；V1～V4 建立的 7 張表由 V5 移除（§12「V5」）。回到多租戶時須以新 migration 加回欄位、回填所有歷史資料、重建含它的 PK 與索引，再上下一小節的 RLS（README「回到多租戶時的做法」）。

### RLS（回到多租戶時的做法，不排期）

> D-051 起單一租戶、D-063 起無 `tenant_id`：本節的前提是上一小節的「加回欄位並回填」已完成。

`02` §9 的 DDL 結尾的 `ALTER TABLE enrollment ENABLE ROW LEVEL SECURITY` 已註解，**回到多租戶前不要下這行**。

開了 RLS 卻沒有對應的 `POLICY` 時，Postgres 的預設行為是**全部拒絕**——所有查詢回空集合，且不報錯。`ENABLE` 與 policy 必須同一個 migration 一起上；D-051 後不排期，回到多租戶時才上。

`journey_engine` role 與 RLS、policy 原排 v0.2.0（`docs/design/INIT-01.md` R2）；D-051 改為單一租戶後不排期。

規則（`README`「RLS 的唯一例外」）：**每張帶 `tenant_id` 的表**都要在建表的同一支 migration 裡 `ENABLE` ＋ `FORCE ROW LEVEL SECURITY` ＋ 兩條 policy：`tenant_isolation`（`USING` 與 `WITH CHECK` 皆為 `tenant_id = current_setting('app.tenant_id', true)`）與 `engine_all`（`TO journey_engine USING (true) WITH CHECK (true)`）；驗收以系統目錄檢查「有 `tenant_id` 欄位卻缺 forced RLS 或缺這兩條 policy 的表」為零。

### 命名

- 表名、欄位名：`snake_case`
- 唯一索引：`uq_<表>_<用途>`
- 一般索引：`ix_<表>_<用途>`

---

## 3. `journey_definition`

正本：`03` §1（版本化）、§2（頂層結構）、§3（settings）

| 欄位 | 型別 | 必填 | 說明 |
|---|---|---|---|
| `journey_id` | TEXT | ✅ | ULID |
| `version` | INT | ✅ | 單調遞增，不重用 |
| `name` | TEXT | ✅ | |
| `description` | TEXT | | |
| `status` | TEXT | ✅ | `DRAFT` / `TESTING` / `PENDING_APPROVAL` / `ACTIVE` / `PAUSED` / `ARCHIVED` / `ABORTED` |
| `settings` | JSONB | ✅ | 含 `priority`(G6)、`reentry`(G3)、`global_exit`、`goal`、`on_pause`、`budget` |
| `entry_node` | TEXT | ✅ | |
| `nodes` | JSONB | ✅ | 整包存。已發布不可改，正規化無收益；且 `journey-definition.schema.json` 已能驗證結構 |
| `created_at` | TIMESTAMPTZ | ✅ | ⚠️ 契約沒列，見 §7 決策 3 |
| `published_at` | TIMESTAMPTZ | | 同上。`DRAFT` 時為 null |

### 主鍵

```
PRIMARY KEY (journey_id, version)
```

**不是 `journey_id` 單欄。** `03` §1 的「已發布版本永不修改，改動產生新版本」，加上 `02` §2 的「`journeyVersion` 建立時綁定、終生不變」，合起來要求同一 `journey_id` 的多個版本**並存**：五萬人卡在 v1 的等待節點時，v1 的定義必須還查得到。

### 索引：不加

一個租戶幾十到幾百條旅程，加上版本累積，全表仍在**萬級**。這個大小 Postgres planner 通常主動忽略索引走 Seq Scan——讀幾百頁比走索引再回表快。加了只是多一份要維護的東西。

Partition 同理，不需要。那是給 `event` 表的（億級、有時間維度可切）。

> **但 PK 不受這個理由影響。** `(journey_id, version)` 不是效能設施，是「v1 與 v2 必須並存且不重複」的正確性約束——表只有 3 列時一樣必要。
>
> 這張表的成長維度是**版本累積**而非旅程數量：舊版永不刪除（Enrollment 綁著它），一條每週改一次的旅程兩年就 100 列。仍是萬級，結論不變。

### 熱路徑解法是快取，不是索引

事件進來要比對「哪些旅程要觸發」，是**每個事件都做一次**的熱路徑。但已發布的版本不可變，是完美的快取對象——Phase 1 應在記憶體常駐旅程定義，而不是靠索引硬查。

---

## 4. `enrollment_record`

正本：`02` §9（已有完整 DDL，照抄即可）

> 規格 §9 的 DDL 表名寫 `enrollment`，Notion 任務卡寫 `enrollment_record`。**以 `enrollment_record` 為準**（見 §7 決策 1），`02` §9 待回頭修正。

### 欄位分組

| 組 | 欄位 | 出處 |
|---|---|---|
| 識別 | `enrollment_id`(PK)、`journey_id`、`journey_version`、`profile_id` | `02` §2 |
| 狀態 | `status`、`current_node_id` | `02` §3 |
| **喚醒（僅實作層）** | `wake_type`、`next_wake_at`、`wake_event_name`、`wake_event_filter` | `02` §4 |
| G1 | `trigger_snapshot` JSONB NOT NULL | `02` §5 |
| G3 | `dedup_key` TEXT（可 null） | `02` §6 |
| G4 | `delivery_history` JSONB NOT NULL DEFAULT `'[]'` | `02` §7 |
| 變數 | `variables` JSONB NOT NULL DEFAULT `'{}'`，上限 32 KB | `02` §2 |
| 時間 | `enrolled_at`、`updated_at`、`terminated_at`、`termination_reason` | `02` §2 |

### ⚠️ 契約層／實作層邊界

`wake_type` / `next_wake_at` / `wake_event_name` / `wake_event_filter` 這四欄是契約層 `WakeCondition`（sealed interface）**在資料庫的展開形式**。

> 契約層用 `wakeAt`（語意：什麼時候該醒），實作層才有 `next_wake_at`（語意：掃描索引欄位）。**名字不同是刻意的。**
>
> 這四個名字出現在 `EnrollmentState` 或 `JourneyRuntime` 介面上就是違規（裁決 2）。`02` §10 第一條驗收要求以 ArchUnit 驗證。

### 索引與約束

每一個都對應 `04` §7 的一個介面方法。**漏一個，對應的方法就變全表掃描。**

> 與 `journey_definition`（§3 決定不加索引）相反：這張表每個客戶每次進旅程就一列、終態也不刪，會到**百萬列以上**，且 `lockDue` 是每秒都在跑的推進迴圈。「規模小就不用索引」的推論在這裡不成立。

| 索引 | 服務誰 | 為什麼是 partial |
|---|---|---|
| `uq_enrollment_dedup`<br>`(journey_id, profile_id, dedup_key)`<br>`WHERE dedup_key IS NOT NULL` | G3 併發去重 | `COOLDOWN` / `UNLIMITED` 模式的 `dedup_key` 是 null，不該佔唯一性 |
| `ix_enrollment_wake`<br>`(next_wake_at, enrollment_id)`<br>`WHERE status = 'WAITING' AND next_wake_at IS NOT NULL` | `StateStore.lockDue()` | 只有 `WAITING` 需要被掃，其餘是死重量 |
| `ix_enrollment_wake_event`<br>`(profile_id, wake_event_name)`<br>`WHERE status = 'WAITING' AND wake_event_name IS NOT NULL` | `StateStore.findWaitingForEvent()` | **必須含 `profile_id`**，理由見 `04` §7 |
| `ix_enrollment_journey_active`<br>`(journey_id)`<br>`WHERE terminated_at IS NULL` | G10 緊急停止、全域退出的批次操作 | 終態實例不需要被批次操作掃到 |

> `uq_enrollment_dedup` 不只是索引，它是 **G3 併發正確性的唯一來源**。
> `02` §6 寫明「不可用先查再插判斷重複——那有競態，一定會漏」。5 個執行緒同時插入時，靠這個約束讓 4 個失敗，捕捉衝突後回傳既有 Enrollment。

### CHECK 約束：把規格上的上限變成資料庫擋得住的東西

`02` 對兩個 JSONB 欄位訂了明確上限，但**規格寫了不等於擋得住**：

| 欄位 | 規格上限 | 出處 |
|---|---|---|
| `delivery_history` | 最近 **50 筆**，超過丟棄最舊的 | `02` §7 |
| `variables` | **32 KB** | `02` §2 |

兩者都要下 `CHECK`：

```sql
CONSTRAINT ck_enrollment_delivery_history_size
    CHECK (jsonb_array_length(delivery_history) <= 50),
CONSTRAINT ck_enrollment_variables_size
    CHECK (octet_length(variables::text) <= 32768)
```

> **用 `octet_length(...::text)`，不要用 `pg_column_size()`。**
> `pg_column_size()` 回傳的是**壓縮後的實際儲存大小**，而 `02` §5 對同類上限寫的是「64 KB（**序列化後**）」——量的是 JSON 文字長度。
> 重複性高的 JSON 可以壓到十分之一，用 `pg_column_size` 會放行一份 300 KB 的 `variables`，只因為它壓縮後看起來很小。

理由是 README「RLS 的唯一例外」那句：**「讓遺漏成為不可能，而非靠自律」**。

上限若只活在規格裡，第一個忘記截斷的節點就會把它撐破，而且**不會有任何錯誤**——直到某天 `deliveryHistory` 長到讓每次 UPDATE 都重寫一大塊 TOAST，或 `variables` 塞爆訊息渲染。`CHECK` 讓違規在寫入當下就失敗，堆疊追蹤直接指向寫壞的那行程式碼。

> **`CHECK` 只負責攔截，不負責修剪。** 「超過 50 筆丟棄最舊的」仍是應用層的責任——`CHECK` 是應用層漏掉時的安全網，不是替代品。

> `delivery_history` 的完整稽核紀錄在 `delivery_task` 表（§10）。JSONB 這份是**給節點決策用的快取**，50 筆上限正是它能安全內嵌的前提。

---

## 5. `node_trace`

正本：`02` §8（`EnrollmentTrace`）

**append-only，唯一例外是「補完」一次。** 存在的理由是回答「為什麼這個客戶沒收到訊息」。等待節點進入時寫一列（`exited_at`、`out_port` 為 null），喚醒離開時以同一 `seq` 補上 `exited_at`、`out_port`、`decision_reason`、`evaluated`；非喚醒的結束（旅程停止、達成目標、全域退出）補完該列時只補 `exited_at`、`out_port`、`decision_reason`，保留原本的 `evaluated`，不清空。`exited_at` 已有值的列不得再改。

| 欄位                | 型別          | 必填  | 說明                   |
| ----------------- | ----------- | --- | -------------------- |
| `enrollment_id`   | TEXT        | ✅   |                      |
| `seq`             | BIGINT      | ✅   | 遞增序號。見下方             |
| `node_id`         | TEXT        | ✅   |                      |
| `node_type`       | TEXT        | ✅   |                      |
| `entered_at`      | TIMESTAMPTZ | ✅   |                      |
| `exited_at`       | TIMESTAMPTZ |     | 仍在該節點時為 null         |
| `out_port`        | TEXT        |     | 走了哪個出口               |
| `decision_reason` | TEXT        | ✅   | **強制非空**，見下方         |
| `evaluated`       | JSONB       | ✅   | 判斷時實際取到的值            |

### `seq` 不只是序號

它是冪等鍵 `{enrollmentId}:{nodeId}:{visitSeq}:{effectIndex}` 的**第三段**（README 共通約定）。

旅程允許含等待節點的合法迴圈——同一個 `SendMessageNode` 第二圈**必須真的再發一次**。`seq` 就是區隔「第 N 次重訪」的那個維度。少了它，第二圈會被當成重放而去重掉，客戶收不到第二則訊息。

### `decision_reason` 是強制的，不是選配

`02` §8 寫明：`ConditionNode` 判斷「是否 VIP」走了 `no`，就必須記下「會員等級=銀卡，不在 [金卡,白金卡] 中」。

> 沒有這個，客服每次都要找工程師撈日誌。

在 DDL 層下 `NOT NULL` 把它釘死，比寫在文件裡有效。

### 主鍵

| 項目  | 定義                     | 理由                                                  |
| --- | ---------------------- | --------------------------------------------------- |
| PK  | `(enrollment_id, seq)` | 天然唯一，且查詢永遠是「某個 enrollment 的完整軌跡，按序」——PK 的順序剛好就是掃描順序 |

---

## 6. `event`（最小版）

正本：`01` §3（欄位）、§7（去重）

| 欄位            | 型別          | 必填  | 說明                                                             |
| ------------- | ----------- | --- | -------------------------------------------------------------- |
| `event_id`    | TEXT        | ✅   | ULID，**由產生端提供**                                                |
| `source_type` | TEXT        | ✅   | `CUSTOMER_BEHAVIOR` / `EXTERNAL_SYSTEM` / `INTERNAL_OPERATION` |
| `source_id`   | TEXT        | 條件  | 見 `01` §4                                                      |
| `name`        | TEXT        | ✅   | `snake_case`                                                   |
| `occurred_at` | TIMESTAMPTZ | ✅   | **事件實際發生時間**                                                   |
| `received_at` | TIMESTAMPTZ | ✅   | 平台接收時間，由 Ingestion 填                                           |
| `identity`    | JSONB       | ✅   | `profile_id` 與 `identifiers` 至少擇一                              |
| `properties`  | JSONB       |     |                                                                |
| `context`     | JSONB       | 條件  | `INTERNAL_OPERATION` 必填 `actor_id`                             |
| `dispatched_at` | TIMESTAMPTZ |   | 扇出完成時間；null = 待派發（V2，§10）                                      |

### ⚠️ `occurred_at` 與 `received_at` 不可合併

兩者的差就是「遲到多久」。`01` §6 的 24 小時遲到門檻、`02` §4 的「遲到事件照樣喚醒」判定，全靠比對 `occurred_at` 與 `timeoutAt`。

> 補送的「券已核銷」若被門檻擋掉，客戶會收到「你的券快過期了」——**這正是遲到規則本來想避免的那種訊息。**

### 主鍵

```
PRIMARY KEY (event_id)
```

`01` §7 的去重鍵就是它（V5 前為 `(tenant_id, event_id)`，D-063）。重複的 `event_id` 撞主鍵 → 丟棄並回 `200`（不是錯誤，是正常重試）。

> 去重視窗規格寫 7 天，但主鍵是永久的。Phase 0 先讓它永久——見下方，這件事與未來的分區直接衝突。

### 🚨 分區鍵與去重鍵的衝突（Phase 3 前置決策）

`event` 表遲早要做時間分區（億級、有天然時間維度）。**但不能直接加**，因為：

> **Postgres 要求分區表的所有 unique constraint 必須包含分區鍵，沒有例外。**

所以 partition by `occurred_at` 會迫使 PK 從 `(event_id)` 變成 `(event_id, occurred_at)`——而那會**靜默打爛去重**：同一個 `event_id` 配不同時間戳變成兩列，`01` §7 的「重複 `event_id` 丟棄並回 200」失效，重送的事件會被當成新事件重複觸發旅程。

**不會有任何錯誤訊息。** 這是最糟的那種失效。

#### Phase 3 的解法方向

`01` §7 本來就說去重視窗是 **7 天**，而目前的 PK 是**永久**去重——本來就過度。正解是：

1. 分區上線時，PK 改為含分區鍵
2. 去重改由應用層或 Redis 承擔，實作規格寫明的 7 天視窗
3. **兩件事必須同一次上線**，不可先加分區再補去重

> 在此之前，`event` 表**不得加分區**。誰要動它，先讀這一節。

### 索引

| 索引 | 欄位 | 服務哪一類查詢 |
| --- | --- | --- |
| `ix_event_name_time` | `(name, occurred_at DESC)` | `WHERE name = ? AND occurred_at > ?`，例如行為條件「最近 30 天有沒有 `order_completed`」 |

#### ⚠️ 這裡**不加** `WHERE`

上表「服務哪一類查詢」欄寫的是**執行時的查詢長什麼樣**，不是要寫進索引定義的條件。兩個 `WHERE` 不是同一件事：

| | 誰寫的 | 何時決定 | 例 |
|---|---|---|---|
| **索引的 `WHERE`**（partial index） | schema | 建表時，**永久固定** | `WHERE status = 'WAITING'` |
| **查詢的 `WHERE`** | 應用程式 | 每次查詢，**每次不同** | `WHERE name = 'order_completed'` |

`name` / `occurred_at` 是查詢條件，由索引的**欄位順序**（前綴匹配）服務，不進索引定義。

把它們寫進 partial index 會有兩個後果：

1. `name = 'order_completed'` 寫死 → 索引只服務這一種事件，`page_viewed` 等全部用不到
2. 時間窗**根本建不起來**——partial index 的述詞必須是 `IMMUTABLE`，而 `now()` 是 `STABLE`，Postgres 會直接拒絕：
   ```
   ERROR:  functions in index predicate must be marked IMMUTABLE
   ```
   這不是語法問題，是本質的：**索引是靜態結構，「最近 30 天」每一秒都在移動。**

> 口訣：**partial index 的 `WHERE` 裡不能出現「現在」。**
>
> 對照 §4 的 `enrollment_record`：那些 `WHERE status = 'WAITING'` 是常數比較（`IMMUTABLE`），且回答的是「哪些列**永遠不值得**進索引」——終態實例再也不會被 `lockDue` 掃到。那是靜態事實，所以成立。

---

## 7. 落地決策紀錄

翻譯過程中規格沒講清楚、由本檔裁決的點。**日後改動前先看一眼當初為什麼這樣定。**

| # | 題目 | 裁決 | 理由 |
|---|---|---|---|
| 1 | 表名 `enrollment` 還是 `enrollment_record` | **`enrollment_record`** | 貼合「實作層 Record」的命名意圖，與契約層 `EnrollmentState` 一眼可辨。`02` §9 的 DDL 待同步修正 |
| 2 | `journey_definition` 主鍵 | **`(journey_id, version)`** | 版本並存是硬需求，見 §3 |
| 3 | `created_at` / `published_at` 契約沒列，要不要加 | **要加** | 「草稿不佔版本、發布時才配版本號」必須答得出「v2 何時發布」。事後補要回填 |
| 4 | Phase 0 要不要開 RLS | **不開** | 有 `ENABLE` 沒 `POLICY` = 全部拒絕且不報錯。D-051 後不排期；D-063 後須先加回 `tenant_id`，再與 policy 一起上 |
| 5 | enum 用 Postgres `ENUM` 還是 `TEXT` | **`TEXT`** | `ALTER TYPE` 跨 migration 很痛，狀態機還會演進 |
| 6 | 要不要加外鍵 | **不加** | `node_trace` 每次節點推進都寫，外鍵檢查在熱路徑上；且 `enrollment_record → journey_definition` 的複合外鍵會擋住旅程封存。完整性靠應用層與單一交易 |
| 7 | `CREATE TABLE IF NOT EXISTS` | **不用** | Flyway 靠 `flyway_schema_history` 保證只跑一次。`IF NOT EXISTS` 會讓「表已存在但結構不同」靜默通過，得到一個與 migration 不符的 schema 卻沒有任何錯誤 |
| 8 | `event` / `node_trace` 要不要現在做時間分區 | **不做** | Phase 0 無真實流量。`event` 另有分區鍵 vs 去重鍵的衝突未解（§6）；`node_trace` 的查詢永遠是「某條 enrollment 的完整軌跡」，依時間分區會讓跨月旅程的軌跡散落多個分區，比不分區更慢——真要分區該用 `enrollment_id` hash |
| 9 | `delivery_history` 要不要改成獨立關聯表 | **不改** | `02` §7 已界定：JSONB 這份是節點決策用的**快取**（上限 50 筆），完整稽核紀錄在獨立的 `delivery_task` 表（§10）。兩者並存不是二選一。改為 join 會讓節點執行時多一次查詢 |
| 10 | 規格上的大小上限要不要進 DDL | **要，下 `CHECK`** | `delivery_history` 50 筆、`variables` 32 KB 若只活在規格裡，撐破時**不會有任何錯誤**。見 §4 |

---

## 8. Flyway 版本台帳

| 版本 | 檔名 | 內容 |
|---|---|---|
| V1 | `V1__core_tables.sql` | 本檔 §3~§6 的四張表（自 `../CDP` 的 V2 原樣搬入） |
| V2 | `V2__engine_pipeline.sql` | §10：`event.dispatched_at`、`ix_enrollment_profile`、`effect_outbox`、`delivery_task`、`mock_channel_message` |
| V3 | `V3__event_dispatch_retry.sql` | §11：`event` 派發重試欄位、`ix_event_dispatch_queue`（取代 `ix_event_undispatched`） |
| V4 | `V4__event_dispatch_outcome_strict.sql` | §11：回填 `dispatch_outcome`，CHECK 改雙向 |
| V5 | `V5__drop_tenant_id.sql` | §12「V5」：7 張表移除 `tenant_id`、重建 `event` PK 與 7 個索引（D-063，REFACTOR-01） |
| V6 | `V6__app_user.sql` | §12：`app_user`（不動既有表） |
| V7 | `V7__profile_store.sql` | §12：`profile`、`profile_identifier`、自既有 Enrollment 與事件回填空白客戶、`enrollment_record` 兩個瀏覽索引 |
| V7_1 | `V7_1__app_user_session_epoch.sql` | §12：`app_user.session_epoch`（D-071；用 7.1 不佔 V8） |
| V7_2 | `V7_2__due_queue_tiebreak_index.sql` | §12「V7_2」：`ix_enrollment_wake`、`ix_effect_outbox_due` 同名重建並補第二排序欄（D-077；不佔 V8） |
| V8 | `V8__journey_lifecycle.sql` | §12：`journey` 與回填、`journey_review`、`journey_definition.layout`、`enrollment_record.trigger_event_id` 與回填（v0.3.0，D-055） |
| V9 | `V9__journey_draft_created_at.sql` | §12「V9」：`journey.draft_created_at`（「這份草稿的審核」的起點，`journeys.md` §3；v0.3.0，journey-draft-review-scope-api） |
| V10 | `V10__delivery_task_cancel_reason.sql` | §12「V10」：`delivery_task.cancel_reason`（取消紀錄的原因；v0.3.0，stop-cancel-record-api） |
| V11 | `V11__journey_soft_delete.sql` | §12「V11」：`journey.deleted_at`、`deleted_by`（刪除未發佈的旅程；v0.3.0，journey-delete-api） |
| V12 | `V12__landing.sql` | §12「V12」：收件區 schema `landing`（`profile_upsert`、`event_import`、三個 view）、群組角色 `cdp_landing_sender` 與欄位級授權、`event.backfill` 與 `dispatch_outcome` 加 `BACKFILL`（v0.4.0，landing-design） |
| V13 | `V13__app_user_audit.sql` | §12「V13」：`app_user_audit`（使用者帳號稽核紀錄，不動既有表；v0.4.0，user-audit-api） |
| V14 | `V14__landing_event_failures.sql` | §12「V14」：`landing.event_import.failures`（連續處理失敗次數，與等客戶分開計；v0.4.0，landing-retry-api） |
| V15 | `V15__landing_limits.sql` | §12「V15」：收件區大小與字元 CHECK、收回 PUBLIC 的 `TEMPORARY`（v0.5.0，landing-hardening-api） |
| V16 | `V16__field_dictionary.sql` | §12「V16」：`event_definition`、`field_definition` 與既有資料登記（v0.5.0，field-registry-api） |
| V17 | `V17__audience.sql` | §12「V17」：`audience`、`audience_version`、`ix_event_profile_name_time`（v0.5.0，audience-core-api） |
| V18 | `V18__journey_audience_versions.sql` | §12「V18」：`journey_definition`、`journey_review` 的 `audience_versions`（v0.5.0，journey-audience-api） |
| V19 | `V19__audience_watch.sql` | §12「V19」：`audience_watch`、`audience_watch_member`、`audience_entry_hold`（v0.5.0，audience-entry-engine） |
| V20 | `V20__suppression.sql` | §12「V20」：`suppression`、`suppression_import`、`suppression_rule`、`journey_review.transactional_nodes`；清掉既有發送節點的 `message_type`（v0.5.0，suppression-core-api） |
| V21 | `V21__audience_export.sql` | §12「V21」：`audience_export`、`audience_export_member`、`audience_export_event`（v0.5.0，export-core-api） |
| V22 | `V22__outbound.sql` | §12「V22」：`audience_export_reader`、群組角色 `cdp_outbound_reader`、schema `outbound` 與兩個 view（v0.5.0，export-outbound-api） |

### 鐵則

**已套用的 migration 永不修改。** 改動 → 新增下一版。

這與 `03` §1 的旅程版本化規則是同一個道理：已經有人依賴的東西不能就地改，只能往後接。現在漏掉的欄位，日後都要靠新 migration 加欄位 + 回填。

---

## 9. 驗收條件

`02` §10 的清單中，V1～V5 能覆蓋的部分：

- [ ] `mvn flyway:migrate` 在乾淨資料庫上從 V1 跑到最新版無錯
- [ ] 同一 `(journey_id, profile_id, dedup_key)` 併發插入 5 次，4 次撞 `uq_enrollment_dedup`（**由 DB 約束保證，不是先查再插**）
- [ ] 同一 `journey_id` 可同時存在 v1 與 v2 兩列
- [ ] `EXPLAIN` 確認 `lockDue` 的查詢走 `ix_enrollment_wake`，不是 Seq Scan
- [ ] 重複 `event_id` 插入撞主鍵
- [ ] `node_trace` 的 `decision_reason` 為 null 時插入失敗
- [ ] `delivery_history` 塞第 51 筆時被 `CHECK` 擋下
- [ ] `variables` 塞超過 32 KB 時被 `CHECK` 擋下

> 建議用 Testcontainers 寫成測試。只看 `mvn flyway:migrate` 跑過證明不了索引有沒有被用到——而索引用不到，正是這張單最容易留下的坑。

---

## 10. v0.1.0 新增（`V2__engine_pipeline.sql`）

DDL 正本為 `api/src/main/resources/db/migration/V2__engine_pipeline.sql`；這裡只記語意。

| 表／欄位 | 語意 | 鍵與索引 |
|---|---|---|
| `event.dispatched_at` | 扇出（比對 EventSource、建立 Enrollment）結束時間；遲到 > 24h、重試用完（§11）也標上但不建立（`01` §6） | V3 起改 `ix_event_dispatch_queue`（§11） |
| `enrollment_record` 查詢索引 | 軌跡頁依客戶列 Enrollment，新到舊 | `ix_enrollment_profile (profile_id, enrolled_at DESC, enrollment_id DESC)` |
| `effect_outbox` | 與狀態同一交易寫入的 Effect；`status` = `PENDING`／`PUBLISHED`／`CANCELLED`；relay 只推 `PENDING` 且 `available_at <= now`（v0.2.0 起 `available_at` 兼作 lease 與 fencing 值，見 §12「relay」）；confirm 才標 `PUBLISHED`；`publish_count` 只在標 `PUBLISHED`（`markPublished`）時遞增，reschedule 不動；發佈失敗（nack／returned／逾時）或未列的 `effect_type` → 留 `PENDING`、`available_at = now + OUTBOX_RELAY_RETRY_DELAY`，不用 MQ 延遲 | PK `idempotency_key`；`ix_effect_outbox_due (available_at, idempotency_key) WHERE status='PENDING'`（V7_2 補第二欄） |
| `delivery_task` | 每個 SendMessage 一列，consumer 冪等依據（已 `SENT` 即丟棄重投）；`status` = `PENDING`／`SENT`／`SKIPPED`／`FAILED`／`CANCELLED`，`SKIPPED` 必帶 `skip_reason`（CHECK）；`visit_seq` = `node_trace.seq` | PK `idempotency_key`；`ix_delivery_task_enrollment (enrollment_id, attempted_at DESC, idempotency_key DESC)` |
| `mock_channel_message` | Mock 通道「已送出」的訊息，與 `delivery_task` 同一交易寫入；驗收「恰好一則」數這張表 | PK `idempotency_key` |

`enrollment_record.delivery_history` 只以單一 `UPDATE` 追加並修剪到 50 筆，不整欄覆寫：consumer 寫送出與略過；v0.5.0 起 `StateStore.save` 遇 `Effect.RecordSkippedMessage` 時也用同一個追加方法（同交易），其他情況不碰這個欄位。

### `effect_outbox.effect_type` 與 `payload`

寫入端：`JdbcStateStore.save`（`effect_type` = 明確對照（`JdbcStateStore.effectType`），未對照的子型別丟例外；`payload` = 以應用程式 `JsonMapper`（`snake_case`）序列化該 record）。改 record 名稱不影響 `effect_type`；改元件名或對照值 = 既有列不相容，須新 migration 回填。

| `effect_type` | 來源 | `payload` 鍵 | routing key → queue | 消費者 |
|---|---|---|---|---|
| `SendMessage` | `Effect.SendMessage`（`04` §5） | `idempotency_key` string（= 列 PK）、`template_id` string、`channel_id` string、`variables` object（v0.1.0 一律 `{}`）、`message_type` string（v0.5.0 起；缺鍵 = `MARKETING`，升級前已入列的照這樣算） | `send-message` → `cdp.effects.send-message`（`RabbitTopology`） | `DeliveryConsumer` → `ChannelEffectExecutor` |

- `Effect.RecordSkippedMessage`（v0.5.0）不進 outbox：`StateStore.save` 直接插入一列 `delivery_task`（`SKIPPED`、`skip_reason`，`attempted_at` = 狀態更新時間，`ON CONFLICT DO NOTHING`）並追加 `delivery_history`
- v0.1.0 只會出現 `SendMessage`；`04` §5 其他 Effect 在用到的那期加一列本表。relay 遇未列的 `effect_type`：不發佈、記錯誤日誌、留 `PENDING` 並延後 `available_at`（同上表），不阻塞同批其他列
- MQ 訊息 body 只有 `idempotency_key`（DESIGN-01 做法 #4）；consumer 以 `OutboxStore.find` 讀回整列。`payload` 缺鍵或型別不符 = 無法解析 → DLQ
- 路由與歸屬資訊從**欄位**讀，不從 `payload` 讀：`delivery_task` 的 `enrollment_id` `journey_id` `journey_version` `node_id` `visit_seq` 取同名欄位；`template_id` `channel_id` 取 `payload`；`channel_type` = `ChannelAdapter.channelType()`（v0.1.0 只有 `MockChannelAdapter` = `MOCK`）、`message_type` = `NULL`（v0.5.0 起取 `payload`，缺鍵 = `MARKETING`；舊列不回填）
- `delivery_history` 追加的 `DeliveryRecord.traceSeq` = `visit_seq`；`attempted_at` 取注入的 `Clock`

---

## 11. 事件派發重試（`V3__event_dispatch_retry.sql`、`V4__event_dispatch_outcome_strict.sql`，D-024）

DDL 正本為 `api/src/main/resources/db/migration/` 的 V3、V4；實作：FIX-03a（PR #32）。

| 欄位／索引 | 語意 |
|---|---|
| `dispatch_attempts` INT NOT NULL DEFAULT 0 | 派發失敗次數（一輪中任一綁定失敗算一次）；`>= 0`（CHECK） |
| `next_dispatch_at` TIMESTAMPTZ | 下次可派發時間；`NULL` = 未失敗過、立即可派發 |
| `last_dispatch_error` TEXT | 最近一次失敗摘要 `<例外類別簡名>: <訊息>`，截斷到 1000 字（CHECK）；不寫事件屬性值、不經 API 輸出 |
| `dispatch_outcome` TEXT | `DISPATCHED`（綁定全部成功或無綁定）／`LATE`（遲到 > 24h）／`EXHAUSTED`（重試用完）；未派發為 `NULL`；`(dispatch_outcome IS NULL) = (dispatched_at IS NULL)`（V4 起雙向 CHECK；V3 只擋單向）；V3、V4 依 `received_at - occurred_at` 回填既有列 |
| `ix_event_dispatch_queue (received_at, event_id) WHERE dispatched_at IS NULL` | 派發佇列；`ORDER BY received_at, event_id` 直接走索引 |

派發規則（`EventDispatcher`；時間一律取注入的 `Clock`）：

1. 取列：`dispatched_at IS NULL AND (next_dispatch_at IS NULL OR next_dispatch_at <= now)`，`ORDER BY received_at, event_id`，`FOR UPDATE SKIP LOCKED`。退避中的事件不進批次，不占批首
2. 綁定全部成功 → `dispatched_at = now`、`DISPATCHED`；遲到 → `LATE`
3. 任一綁定失敗 → `dispatch_attempts + 1`、寫 `last_dispatch_error`；達上限 → `dispatched_at = now`、`EXHAUSTED`、ERROR 日誌；未達 → `next_dispatch_at = now + min(初始退避 × 2^(attempts−1), 退避上限)`
4. 已成功的綁定（NESTED 已提交）保留；重試時靠 `dedup_key = event_id` 不重建，只補失敗的綁定；`EXHAUSTED` 後失敗的綁定不建立 Enrollment
5. 整批交易失敗（DB 不可用）→ 無列更新、不計次
6. 單列無法解析（`lockUndispatched` 回 `parseError`）→ 記失敗一次並直接 `EXHAUSTED`，不重試、不影響同批其他列

設定變數（值在 `.env`）：`ENGINE_DISPATCH_MAX_ATTEMPTS`（上限次數）、`ENGINE_DISPATCH_BACKOFF_INITIAL`、`ENGINE_DISPATCH_BACKOFF_MAX`（ISO Duration）。

過渡：V3 合併到 FIX-03a 合併之間，`markDispatched` 不寫 `dispatch_outcome`（為 `NULL`）；FIX-03a 合併後每次標派發必寫。V4 先以 V3 的規則回填這段期間的列，再把 CHECK 收緊為雙向；之後兩欄須在同一 `UPDATE` 同時設值或同時清空，只改其中一欄的 `UPDATE` 會被擋。

---

## 12. v0.2.0 起新增（V5～V22；設計見 `docs/design/DESIGN-03.md`、`DESIGN-05.md`、`landing.md`、`user-audit.md`、`audience.md`、`suppression.md`、`export.md`）

DDL 正本為各支 migration；這裡只記語意。全部時間取注入的 `Clock`；例外是 V22 的 view，外部帳號直接查，只能用資料庫時間，一律寫成 `(select clock_timestamp())`：`now()` 是交易開始的時間，`statement_timestamp()` 是用戶端那則訊息送達的時間（一次送多句、`DO` 區塊裡會是舊的），都會讓到期後才開始的查詢讀得到；**括號裡的 `select` 不可省**，省了可能每列重看一次時鐘，查到一半到期就默默只回一部分。

| 表 | 欄位（型別依 §2） | 鍵、索引、約束 |
|---|---|---|
| `app_user` | `user_id`、`email`（存小寫）、`display_name`、`password_hash`（BCrypt）、`role`（`VIEWER`／`EDITOR`／`ADMIN`）、`status`（`ACTIVE`／`DISABLED`）、`created_at`、`updated_at`、`session_epoch`（INT，預設 0；管理員重設密碼 +1，session 比對，D-071，V7_1） | PK `user_id`；`uq_app_user_email (email)`（回到多租戶時另加成員表，D-051） |
| `profile` | `profile_id`、`attributes` JSONB（預設 `{}`）、`created_at`、`updated_at` | PK `profile_id`；`ck_profile_attributes_size`：`octet_length(attributes::text) <= 32768` |
| `profile_identifier` | `id_type`、`id_value`（已正規化，`profiles.md` §1.1）、`profile_id`、`created_at` | PK `(id_type, id_value)`（一個識別碼只屬於一位客戶）；`ix_profile_identifier_profile (profile_id)`；`ck_profile_identifier_type`（五種 `IdentifierType`）；`ck_profile_identifier_norm`：`EMAIL` = `lower(btrim(id_value))` 且含 `@`、`PHONE` 符合 `^\+[1-9][0-9]{6,14}$`、其他 = `btrim(id_value)` 且 1–200 字 |
| `journey` | `journey_id`、`status`（`DRAFT`／`ACTIVE`／`ABORTED`）、`latest_version`（INT，可 null）、`draft` JSONB（可 null）、`draft_layout` JSONB、`draft_revision` INT、`draft_updated_by`、`draft_updated_at`、`draft_created_at`（可 null，V9，見下「V9」）、`deleted_at`、`deleted_by`（可 null，V11，見下「V11」）、`created_at`、`updated_at`、`stopped_at`、`stop_reason`、`stopped_by` | PK `journey_id`；`ix_journey_list (updated_at DESC, journey_id DESC)`；V8 以 `journey_definition` 每個 `journey_id` 回填（`ACTIVE`、`latest_version` = max） |
| `journey_review` | `review_id`、`journey_id`、`action`（`PUBLISH`；停止不審核，依 D-060）、`status`（`PENDING`／`APPROVED`／`REJECTED`／`WITHDRAWN`）、`revision` INT（可 null，管理金鑰建立的紀錄，D-061）、`base_version` INT（可 null）、`note`、`submitted_by`（可 null）、`submitted_at`、`decided_by`（可 null）、`decided_at`、`reason`、`version` INT（可 null） | PK `review_id`；`uq_journey_review_pending (journey_id) WHERE status = 'PENDING'`；`ix_journey_review_journey (journey_id, submitted_at DESC, review_id DESC)`；`ck_journey_review_reject_reason`：`status <> 'REJECTED' OR reason IS NOT NULL`；只 `INSERT` 與 `PENDING` → 終態的條件式 `UPDATE`，不刪除；V8 回填不建紀錄 |
| `journey_definition.layout` | JSONB，可 null | 版本不可變，`layout` 隨版本一起寫入 |
| `enrollment_record.trigger_event_id` | TEXT，可 null | `uq_enrollment_trigger (journey_id, trigger_event_id) WHERE trigger_event_id IS NOT NULL`；V8 以 `trigger_snapshot->>'event_id'` 回填（`02` §6「落地」） |
| `enrollment_record` 瀏覽索引（V7） | — | `ix_enrollment_recent (enrolled_at DESC, enrollment_id DESC)`（`/enrollments` 省略 `q`）；`ix_enrollment_journey_recent (journey_id, enrolled_at DESC, enrollment_id DESC)`（帶 `journey_id`；節點統計 `journeys.md` §5 也用它） |

### V5：移除 `tenant_id`（D-063，REFACTOR-01）

一支 migration、一個交易（Flyway 預設）。先明確 `DROP INDEX`／`DROP CONSTRAINT`，再 `DROP COLUMN`，再以**原名**重建（不靠 PostgreSQL 刪欄時連帶刪索引，讓 migration 自己說明做了什麼）：

| 表 | 重建 |
|---|---|
| `event` | `event_pkey` → `PRIMARY KEY (event_id)`；`ix_event_name_time (name, occurred_at DESC)` |
| `enrollment_record` | `uq_enrollment_dedup (journey_id, profile_id, dedup_key) WHERE dedup_key IS NOT NULL`；`ix_enrollment_wake_event (profile_id, wake_event_name) WHERE status = 'WAITING' AND wake_event_name IS NOT NULL`；`ix_enrollment_journey_active (journey_id) WHERE terminated_at IS NULL`；`ix_enrollment_profile (profile_id, enrolled_at DESC, enrollment_id DESC)` |
| `effect_outbox` | `ix_effect_outbox_enrollment (enrollment_id)` |
| `delivery_task` | `ix_delivery_task_enrollment (enrollment_id, attempted_at DESC, idempotency_key DESC)` |
| `journey_definition`、`node_trace`、`mock_channel_message` | 只刪欄（PK 不含 `tenant_id`） |

- 既有資料不搬動、不回填；`partial index` 的 `WHERE` 與 V1、V2 相同
- `event_id` 在既有資料中若重複（同一環境曾換過 `CDP_TENANT_ID` 才會發生），`ADD PRIMARY KEY` 失敗、整支回滾；不手改資料庫，回報後另開單處理
- 驗收（QA-09）：系統目錄中 `public` schema 無 `tenant_id` 欄位；`event` PK 只有 `event_id`；上表 7 個索引的 `pg_indexes.indexdef` 與上表一致；在 V4 灌資料後升到 V5，列數不變、`uq_enrollment_dedup` 與 PK 照常擋重複

### ProfileStore 的寫入規則下放資料庫（D-052）

- 不變條件（識別碼唯一、正規化格式、屬性大小）以上表的 PK 與 CHECK 表達，不只寫在 Java；之後任何寫入來源（API、事件攝取、DESIGN-04 的整合入口）都受同一組約束
- 引擎與 API 讀客戶資料一律即時查表、不快取；其他來源寫入後，下一次查詢或推進即可見
- 整合入口（收件區）的資料表與 DB 帳號權限見下「V12」（同樣不帶 `tenant_id`，§2）

### V7_2：到期佇列索引補第二排序欄（D-077）

一支 migration、一個交易：`DROP INDEX` 後以**原名**重建，不並存兩份。查詢文字不變（`ORDER BY next_wake_at, enrollment_id`、`ORDER BY available_at, idempotency_key`），兩個排序欄都在索引內，大量同時到期時 `LIMIT` 讀到 limit 列就停，不再排序（原本單欄索引在並列時為 O(N²)）。

| 索引 | 重建為 |
|---|---|
| `ix_enrollment_wake` | `(next_wake_at, enrollment_id) WHERE status = 'WAITING' AND next_wake_at IS NOT NULL` |
| `ix_effect_outbox_due` | `(available_at, idempotency_key) WHERE status = 'PENDING'` |

- down：同名重建回單欄 `(next_wake_at)`、`(available_at)`，條件不變（寫在 migration 檔頭）
- 不用 `CREATE INDEX CONCURRENTLY`：Flyway 在應用程式啟動、迴圈與 API 開始前執行，這兩類列少；`CONCURRENTLY` 不能在交易內、失敗會留 INVALID 索引。收件區（v0.4.0）之後的大表索引變更改用 `CONCURRENTLY`

### V9：草稿建立時間（`journeys.md` §3「這份草稿的審核」）

| 項目 | 規則 |
|---|---|
| 欄位 | `journey.draft_created_at` TIMESTAMPTZ，可 null；expand，只加欄不回填、不加索引（依 `journey_id` 單列讀） |
| 寫入 | 建立草稿時設為現在（`POST /journeys/drafts`、`PUT` 在 `draft` 為 null 時以最新版本為底建立）；之後存草稿不變；`DELETE` 草稿、核准清除草稿時與 `draft` 一起設 null；§3.1 同步不動它 |
| 讀取 | 「這份草稿的審核」= 該旅程 `journey_review` 中 `submitted_at >= draft_created_at` 且 `submitted_by IS NOT NULL` 的列；`draft_created_at` 為 null 而 `draft` 不為 null（V9 前建立的草稿）時只略過時間過濾，金鑰紀錄（`submitted_by` 為 null）照樣不算 |
| down | `ALTER TABLE journey DROP COLUMN draft_created_at;`（寫在 migration 檔頭；舊版程式不讀此欄，可並存） |

### V10：取消紀錄的原因（`journey-engine.md` §4.1 `Delivery.cancel_reason`；設計 `docs/design/stop-cancel.md`）

| 項目 | 規則 |
|---|---|
| 欄位 | `delivery_task.cancel_reason` TEXT，可 null；expand，只加欄不回填、不加索引 |
| 約束 | `ck_delivery_task_cancel_reason`：`cancel_reason IS NULL OR (status = 'CANCELLED' AND cancel_reason IN ('JOURNEY_STOPPED', 'ENROLLMENT_ENDED'))` |
| 寫入 | 取消 outbox 時同一敘述插入（下「relay」取消列）：`attempted_at` = `created_at` = `updated_at` = 取消時間，`skip_reason`／`delivery_id` 為 null，`message_type` 原為 null、v0.5.0 起取 `payload`（缺鍵 = `MARKETING`），`ON CONFLICT (idempotency_key) DO NOTHING`；consumer 因 KillSwitch 擋下時寫 `JOURNEY_STOPPED`；V10 前已取消、沒有 `delivery_task` 的列由 consumer 補寫 `CANCELLED`、原因 null |
| down | `ALTER TABLE delivery_task DROP CONSTRAINT ck_delivery_task_cancel_reason; ALTER TABLE delivery_task DROP COLUMN cancel_reason;`（寫在 migration 檔頭；舊版程式不讀此欄，可並存） |

### V11：刪除未發佈的旅程（`journeys.md` §3.6；設計 `docs/design/journey-delete.md`）

| 項目 | 規則 |
|---|---|
| 欄位 | `journey.deleted_at` TIMESTAMPTZ、`journey.deleted_by` TEXT（`app_user.user_id`），皆可 null；expand，只加欄不回填、不加索引 |
| 約束 | `ck_journey_deleted`：`(deleted_at IS NULL AND deleted_by IS NULL) OR (deleted_at IS NOT NULL AND deleted_by IS NOT NULL AND status = 'DRAFT')`（只有未發佈的旅程能標記刪除） |
| 寫入 | 刪除時（呼叫端已 `FOR UPDATE`）：`UPDATE journey SET deleted_at = :now, deleted_by = :user, updated_at = :now WHERE journey_id = :id AND status = 'DRAFT' AND deleted_at IS NULL`；草稿欄位、`journey_review` 不動 |
| 讀取 | `journey` 的每個讀取都加 `deleted_at IS NULL`（`find`、`lock`、列表與明細查詢）；`journey_review` 不必加：讀審核前都先查 `journey` |
| down | `ALTER TABLE journey DROP CONSTRAINT ck_journey_deleted; ALTER TABLE journey DROP COLUMN deleted_by; ALTER TABLE journey DROP COLUMN deleted_at;`（寫在 migration 檔頭；舊版程式不讀此欄，可並存；退版後已刪除的旅程會重新出現，資料不失） |

### V12：收件區（`docs/contracts/landing.md`；設計 `docs/design/landing.md`）

欄位與 view 定義以契約 §1、§2 為準，這裡只記 DB 層的約束與讀寫方式。

| 項目 | 規則 |
|---|---|
| schema 與角色 | `landing`（`REVOKE ALL … FROM PUBLIC`）；群組角色 `cdp_landing_sender`（`NOLOGIN`，不存在才建，需 `CREATEROLE`）；送件帳號是它的成員（`tools/landing/`） |
| `landing.profile_upsert`、`landing.event_import` | 控制欄位 `seq`（`GENERATED ALWAYS AS IDENTITY`，PK）、`source_id`（`DEFAULT session_user`）、`submitted_at`（`DEFAULT now()`）；狀態欄位 `status`（預設 `PENDING`）、`reason`、`errors`、`profile_id`、（事件）`event_id`、`attempts`、`next_attempt_at`（等待或重試的下次時間，null = 立即）、`processed_at` |
| CHECK | `batch_id` 1–200 字；`status` 列舉；`(status = 'PENDING') = (processed_at IS NULL)`；`status`↔`reason` 對應同契約 §3（`APPLIED` 需 `profile_id`，事件另需 `event_id`；`DUPLICATE` 需 `event_id`）；`attempts >= 0`。其餘內容規則在吸收時檢查（壞列 `REJECTED`，不讓整個 `COPY` 失敗） |
| 索引 | 佇列 `ix_profile_upsert_pending (seq)`、`ix_event_import_pending (backfill, seq)`（皆 `WHERE status = 'PENDING'`）；送件方查詢 `ix_*_source_batch (source_id, batch_id, seq)`；清理 `ix_*_processed (processed_at) WHERE status <> 'PENDING'` |
| view | `landing.profile_upsert_result`、`landing.event_import_result`、`landing.batch_summary`：`security_barrier`、擁有者權限讀底表、`WHERE source_id = session_user`；不用 RLS（RLS 會讓 `COPY FROM` 不能用） |
| 授權 | 送件角色：底表欄位級 `INSERT`（契約 §1 的欄位）、三個 view 的 `SELECT`；其他一律沒有 |
| 取件 | 每列一個交易：`WHERE status = 'PENDING' AND (next_attempt_at IS NULL OR next_attempt_at <= :now) ORDER BY seq`（事件 `ORDER BY backfill, seq`）`LIMIT 1 FOR UPDATE SKIP LOCKED`；核心寫入與狀態回寫同一交易 |
| 清理 | 每輪取件後刪除過期終態列，單次 `LIMIT`（設計「自行決定」），依契約 §6 |
| `event.backfill` | BOOLEAN NOT NULL DEFAULT false；`ck_event_dispatch_outcome` 加 `BACKFILL`；`ck_event_backfill_outcome`：`backfill = (dispatch_outcome IS NOT DISTINCT FROM 'BACKFILL')`。回填事件落地時同一敘述寫 `dispatched_at = received_at`、`dispatch_outcome = 'BACKFILL'`，`EventDispatcher` 不會取到 |
| down | 寫在 migration 檔頭（會刪掉收件區所有列；`BACKFILL` 改記 `LATE`） |

### V13：使用者帳號稽核紀錄（`docs/contracts/auth.md` §4.1；設計 `docs/design/user-audit.md`）

| 項目 | 規則 |
|---|---|
| `app_user_audit` 欄位 | `audit_id` TEXT（ULID）、`seq` BIGINT `GENERATED ALWAYS AS IDENTITY`（同 `at` 時的排序）、`at` TIMESTAMPTZ、`action` TEXT、`user_id` TEXT、`actor_id` TEXT（可 null = 管理金鑰）、`old_value` TEXT（可 null）、`new_value` TEXT（可 null）；其餘 NOT NULL |
| 鍵與索引 | PK `audit_id`；`ix_app_user_audit_recent (at DESC, seq DESC)`；`ix_app_user_audit_user (user_id, at DESC, seq DESC)`。`actor_id` 單獨篩選量少，不另建索引 |
| 外鍵 | 不設（同 `journey_review` 的操作者）；`user_id`／`actor_id` 以 `LEFT JOIN app_user` 帶出名稱，查無時以 ID 代替 |
| CHECK | `ck_app_user_audit_action`：四種 `action`（契約 §4.1）；`ck_app_user_audit_values`：依 `action` 檢查前後值——`USER_CREATED` 前值 null、後值為角色；`ROLE_CHANGED`／`STATUS_CHANGED` 前後值皆為角色／狀態列舉且不同；`PASSWORD_RESET` 皆 null。比較可能得 NULL 的分支包 `coalesce(…, false)`（NULL 會讓 CHECK 放行） |
| 寫入 | 只 `INSERT`，與 `app_user` 的寫入同一交易；一次 `PATCH` 依 `ROLE_CHANGED`、`STATUS_CHANGED`、`PASSWORD_RESET` 的順序寫入；不更新、不刪除、不清理 |
| 讀取 | `ORDER BY at DESC, seq DESC` 鍵集分頁 |
| 相容與 down | expand，只加表、不回填；舊版程式可並存（但不會寫紀錄）。`DROP TABLE app_user_audit;`（寫在 migration 檔頭；會失去全部稽核紀錄，執行前先匯出） |

### V14：事件列的連續處理失敗次數（`docs/contracts/landing.md` §3；設計 `docs/design/landing.md` 做法 #8）

| 項目 | 規則 |
|---|---|
| 欄位 | `landing.event_import.failures` INT NOT NULL DEFAULT 0；`ck_event_import_failures`：`failures >= 0`。只加在事件列：客戶列沒有等待，`attempts` 就是失敗次數 |
| 寫入 | 等客戶：`attempts + 1`、`failures = 0`；處理失敗：`attempts + 1`、`failures + 1` 並回傳 `failures`，與 `CDP_LANDING_MAX_ATTEMPTS` 比；進入終態不改這兩欄 |
| 既有列 | 不回填、不改 `attempts`：升級時還在 `PENDING` 的列 `failures` = 0，從完整的重試次數起算；等待期限仍依 `submitted_at`，不重新計時 |
| 權限與 view | 不授權給送件角色（欄位級 `INSERT` 不含新欄位）；不加進結果 view |
| 相容與 down | expand，舊版程式不讀此欄、可並存（並存期間舊版仍以 `attempts` 判斷）。`ALTER TABLE landing.event_import DROP CONSTRAINT ck_event_import_failures; ALTER TABLE landing.event_import DROP COLUMN failures;`（寫在 migration 檔頭；只失去失敗次數） |

### V15：收件區大小與字元限制（#362、#364、#365；`docs/contracts/landing.md` §1、§5）

| 項目 | 規則 |
|---|---|
| CHECK | 上限依契約 §1，以 `octet_length(<欄位>::text)` 計；`batch_id !~ '[[:cntrl:]]'`；兩張表都加 |
| 既有列（先處理再加約束，否則之後更新狀態會被 CHECK 擋） | 超過上限的 `PENDING` 列 → `REJECTED`、`VALIDATION_FAILED`、`errors` 指出欄位、`processed_at = now()`；所有超過上限的列把超大的 JSONB 欄清成空值（`identifiers` = `[]`，其他 `NULL`）、過長文字截斷；`batch_id` 的控制字元換成 `?` |
| 權限 | `REVOKE TEMPORARY ON DATABASE <目前資料庫> FROM PUBLIC`（擁有者不受影響） |
| down | 刪除新 CHECK；`GRANT TEMPORARY … TO PUBLIC`（清掉的超大內容不還原） |

### V16：資料字典（`docs/contracts/fields.md`；設計 `docs/design/audience.md`）

| 項目 | 規則 |
|---|---|
| `event_definition` | `event_name` PK、`display_name`、`description`、`status`、`needs_review` BOOLEAN、`first_seen_at`、`last_seen_at`、`updated_by`、`created_at`、`updated_at` |
| `field_definition` | `field_id` PK、`scope`、`event_name`（`PROFILE` 為空字串，讓唯一鍵生效）、`key`、`display_name`、`data_type`、`sensitivity`、`allowed_values` JSONB（預設 `[]`）、其餘同上；`uq_field_definition_key (scope, event_name, key)` |
| 約束 | 列舉 CHECK；`(scope = 'PROFILE') = (event_name = '')`；`status <> 'ACTIVE' OR display_name IS NOT NULL`；`(data_type = 'ENUM') = (jsonb_array_length(allowed_values) > 0)`；顯示名稱唯一：`ACTIVE` 的 partial unique index（欄位 `(scope, event_name, btrim(display_name))`、事件 `(btrim(display_name))`） |
| 回填 | 依契約 §5：掃 `journey_definition` 全部版本與未刪除旅程的 `draft`（事件名稱、`event_filter`、`condition`、`global_exit`），再掃 `profile.attributes`、`event.properties` 的鍵；型別推測同契約 §2。只插入兩張新表，不改旅程與客戶資料 |
| 相容與 down | expand；`DROP TABLE field_definition, event_definition;`（失去管理員的設定） |

### V17：受眾（`docs/contracts/audience.md`）

| 項目 | 規則 |
|---|---|
| `audience` | `segment_id` PK、`name`、`description`、`latest_version` INT、`created_by`、`created_at`、`updated_by`、`updated_at`、`deleted_at`、`deleted_by`（軟刪除，讀取一律加 `deleted_at IS NULL`；管理金鑰刪除時 `deleted_by` 為 null）；`uq_audience_name (btrim(name)) WHERE deleted_at IS NULL`；`ix_audience_list (updated_at DESC, segment_id DESC)` |
| `audience_version` | PK `(segment_id, version)`、`definition` JSONB、`depends_on_segments` TEXT[]、`depends_on_fields` TEXT[]（`field_id`）、`created_by`、`created_at`；只 `INSERT`，不改不刪 |
| `ix_event_profile_name_time` | `event ((identity ->> 'profile_id'), name, occurred_at DESC)`：每位客戶的行為條件與單人判斷。不用 `CONCURRENTLY`（V7_2 註記的例外）：`event` 只有核心寫入，migration 在核心啟動、開始寫入前執行；送件方只寫 `landing`，不受影響 |
| 相容與 down | expand；`DROP INDEX ix_event_profile_name_time; DROP TABLE audience_version, audience;` |

### V18：旅程固定的受眾版本（`docs/contracts/journeys.md` §4.2）

`journey_definition.audience_versions`、`journey_review.audience_versions`：JSONB NOT NULL 預設 `{}`，內容 `{ "<segment_id>": <version> }`，含間接引用。送審時寫入審核列，核准時原樣複製到新版本。既有列為 `{}`。down：刪兩欄（用到受眾的旅程會失去固定版本，退版前須先停止這些旅程）。

### V19：進入受眾就觸發（`docs/contracts/journeys.md` §4.2）

| 項目 | 規則 |
|---|---|
| `audience_watch` | PK `(journey_id, node_id)`；`journey_version`、`segment_id`、`audience_versions` JSONB、`debounce_seconds` BIGINT、`active` BOOLEAN、`next_scan_at`、`scan_failures` INT、`last_scan_error`；`ix_audience_watch_due (next_scan_at) WHERE active` |
| `audience_watch_member` | PK `(journey_id, node_id, profile_id)`；`is_member` BOOLEAN、`suppress_until`（抖動抑制到期時間）、`entry_no` INT、`pending_at`（待建立旅程進度，null = 無）、`held` BOOLEAN 預設 false（在等待名單；與 `pending_at` 不同時成立）、`attempts` INT、`next_attempt_at`；`ix_audience_watch_member_pending (pending_at) WHERE pending_at IS NOT NULL` |
| `audience_entry_hold`（D-108） | `hold_id` PK、`journey_id`、`node_id`、`node_name`、`segment_id`、`segment_version`、`status`、`threshold`、`waiting_count`、`held_at`、`updated_at`、`resolved_by`、`resolved_at`、`note`；partial unique `(journey_id, node_id) WHERE status = 'OPEN'`；`ix_audience_entry_hold_list (held_at DESC, hold_id DESC)`；結束後的列保留、不改 |
| 重算（每個 watch 一個交易，`FOR UPDATE SKIP LOCKED`） | 一次算出目前成員後與表比對：離開 → `is_member = false`；進入 → `is_member = true`，`suppress_until` 為 null 或 ≤ now 時另設 `pending_at = now`、`suppress_until = now + debounce`、`entry_no + 1`。這批人數大於門檻、或已有 `OPEN` 暫停 → 改設 `held = true`（不設 `pending_at`、`suppress_until`、不加 `entry_no`；`pending_at` 還有值的人不設 `held`，那次已經觸發），建立或更新暫停；離開者同時清 `held` |
| 放行、略過（一個交易，先鎖 watch 列再鎖暫停列，與重算、停止、核准同順序） | 放行：`held` 的人改成上列的進入（`pending_at` 等）；略過：`held = false`、`suppress_until = now + debounce`。停止、重新起算、移除節點：清 `held`，`OPEN` 轉 `CANCELLED`（寫 `resolved_at`、`note`，`resolved_by` 為 null；內容見 journeys.md §4.3） |
| 建立（每人一個交易） | 取 `pending_at` 到期列 → 以 `audience_watch` 當下的 `journey_version`（最新版本）`JourneyRuntime.start` → 清 `pending_at`；`active = false` 或旅程已停止 → 只清 `pending_at`、不建立；`event_id` 由 `(journey_id, node_id, profile_id, entry_no)` 的 SHA-256 前 16 位元組編成 ULID（同 `landing.md` §4 的編碼），靠 `uq_enrollment_trigger` 防重複 |
| 基準（新入口，或受眾、固定版本有變而重新起算） | 核准交易內先把該入口既有的列設 `is_member = false`、`held = false`、`suppress_until` null，再 `INSERT … SELECT` 目前成員：`is_member = true`、`suppress_until = now + debounce`。`pending_at`、`entry_no` 都不動：已觸發或已放行、還沒建立的人（不論在不在新受眾內）由「建立」照常處理；`attempts`、`next_attempt_at` 歸零，發佈後立刻重試 |
| 清理 | 旅程停止或節點移除 → `active = false`、清 `held` 與 `pending_at`。`active = false` 的成員列由迴圈分批刪除：`entry_no = 0` 的直接刪；`entry_no > 0` 的留到旅程停止（`ABORTED`）才刪，因為同 `id` 的入口可能在下一版加回來，`entry_no` 從頭算會推得舊的 `event_id`、撞 `uq_enrollment_trigger` 而不觸發。`audience_watch` 列不刪 |
| 相容與 down | expand；`DROP TABLE audience_entry_hold, audience_watch_member, audience_watch;`（舊版程式不會觸發受眾入口） |

### V20：封鎖名單與訊息類型（`docs/contracts/suppression.md`、`journeys.md` §4.4；設計 `docs/design/suppression.md`）

| 項目 | 規則 |
|---|---|
| `suppression` | PK `suppression_id`；`target_type`（`PROFILE` 或五種 `IdentifierType`）、`target_value`（客戶 ID，或已正規化的識別碼）、`source`、`import_id`、`rule_id`、`note`、`created_by`、`created_at`、`lifted_by`、`lifted_at`、`lift_reason`；加入後只會更新 `lifted_*`，不刪列。CHECK：`IMPORT` 是識別碼且有 `import_id`；`FIELD` 是 `PROFILE` 且有 `rule_id`；`MANUAL` 是 `PROFILE`、兩者皆 null；`lifted_at` 與 `lift_reason` 同時有或同時無；識別碼的正規化檢查同 `ck_profile_identifier_norm` |
| `suppression` 索引 | `ix_suppression_active (target_type, target_value) WHERE lifted_at IS NULL`；`ix_suppression_list (created_at DESC, suppression_id DESC)`；unique `(target_value) WHERE source = 'MANUAL' AND lifted_at IS NULL`、`(rule_id, target_value) WHERE source = 'FIELD' AND lifted_at IS NULL`、`(import_id, target_value) WHERE source = 'IMPORT'` |
| 被封鎖的客戶 | 不存旗標，一律查：`target_type = 'PROFILE'` 的 `target_value`，聯集 `suppression` 以 `(target_type, target_value)` 接 `profile_identifier (id_type, id_value)` 的 `profile_id`（都只看 `lifted_at IS NULL`）。先記住、後認到的人因此自動算在內 |
| `suppression_import` | PK `import_id`；`id_type`、`file_name`、`note`、`total`、`added`、`duplicated`、`invalid`、`created_by`、`created_at`；不可變 |
| `suppression_rule` | PK `rule_id`；`field_id`、`field_key`、`match_values` JSONB（null = 有值就算）、`status`（`ACTIVE`／`REMOVED`）、`created_by`、`created_at`、`removed_by`、`removed_at`；unique `(field_id) WHERE status = 'ACTIVE'`；同一欄位重新指定是新的一列，舊規則留下的封鎖不動（`suppression.md` §5「重新指定」） |
| 並行（退訂欄位） | `ProfileWriter.upsert` 開頭取交易級 advisory lock 的共享鎖，再讀 `ACTIVE` 規則。指定規則的交易依序：(1) `FieldStore.lockById` 鎖 `field_definition` 那一列；(2) 檢查欄位的 `status`、`scope`、`data_type`、`match_values` 與有沒有 `ACTIVE` 規則；(3) 取同一把 advisory lock 的獨占鎖；(4) 數 `ACTIVE` 規則的上限、寫規則、補入既有客戶。兩把鎖都留到提交，順序不可對調。改欄位（`FieldService.patchField`）一開始就鎖同一列，所以跟改型別、停用會排隊；少了 (1)，兩邊會同時通過，advisory lock 擋不住。比對式只有一段 SQL，寫入、預覽、補入共用 |
| `journey_review.transactional_nodes` | JSONB NOT NULL 預設 `[]`；送審時寫入，之後不改 |
| 既有發送節點 | `journey_definition.nodes`、`journey.draft` 裡 `SendMessageNode.config` 若有 `message_type` 鍵（以前沒有意義、也沒檢查）就移除，只更新有這個鍵的列：上線前的旅程一律當行銷（D-103） |
| 相容與 down | expand，舊版程式不讀新表與新欄；`DROP TABLE suppression, suppression_import, suppression_rule; ALTER TABLE journey_review DROP COLUMN transactional_nodes;`。退版後封鎖不再生效、名單消失，退版前要先停止含行銷訊息的旅程並匯出這三張表 |

### V21：名單匯出（`docs/contracts/export.md` §1～§5；設計 `docs/design/export.md`）

| 項目 | 規則 |
|---|---|
| `audience_export`（紀錄，不刪列、不含名單內容） | PK `export_id`；`segment_id`、`segment_version`、`segment_name`、`audience_versions` JSONB（含間接引用的固定版本，同 V18）、`columns` JSONB（`ExportColumn[]`）、`status`（`PREPARING`／`READY`／`FAILED`；`EXPIRED` 不存，由 `READY` 且 `expires_at <= now` 推得）、`failure`、`attempts` INT 預設 0、`members`／`suppressed`／`no_identifier`／`exported`／`consent_unknown` INT、`identifier_counts` JSONB、`created_by` NOT NULL、`created_at`、`snapshot_at`、`csv_expires_at`、`expires_at`、`purged_at` |
| `audience_export` CHECK | `READY` 時計數與 `snapshot_at`、兩個期限必有，其他狀態必無；`members = suppressed + no_identifier + exported`；`(status = 'FAILED') = (failure IS NOT NULL)`；`snapshot_at < csv_expires_at < expires_at`（至少差 1 天由啟動檢查保證，契約 §5）；`purged_at` 只有 `READY` 可有。可能得 NULL 的比較包 `coalesce(…, false)` |
| `audience_export` 索引 | `(created_at DESC, export_id DESC)`；`(segment_id, created_at DESC, export_id DESC)`；unique `(segment_id, created_by) WHERE status = 'PREPARING'`（契約 `EXPORT_IN_PROGRESS`）；`(expires_at) WHERE status = 'READY' AND purged_at IS NULL`（清理） |
| `audience_export_member`（快照，到期刪） | PK `(export_id, row_no)`；`profile_id`、`identifiers` JSONB（鍵 = `IdentifierType`）、`attributes` JSONB（鍵 = 屬性鍵；值為 `null` 或沒有的鍵不存）；`export_id` 外鍵。`profile_id` 只供核心判斷「之後被封鎖」，不對外輸出 |
| `audience_export_event`（只 `INSERT`） | PK `event_id`；`seq` identity、`export_id` 外鍵、`at`、`actor_id` NOT NULL、`action`（`DOWNLOADED`／`SHARED`／`UNSHARED`）、`reader`（只有後兩種有值）；`(export_id, at DESC, seq DESC)` |
| 製作 | 先查出 `PREPARING` 的候選，再逐一以外層交易取 `pg_try_advisory_xact_lock(hashtextextended('cdp.export:' \|\| export_id, 0))`（不可放進掃表的 `WHERE`，會多鎖），持有到做完；外層交易設 `SET LOCAL idle_in_transaction_session_timeout = 0` 與 `SET LOCAL transaction_timeout = 0`（後者 PostgreSQL 17 起有）：它會閒置到製作完，資料庫有全域值時會被切斷。拿不到 = 別的執行個體正在做，跳過、不加次數；建立後很久（比 `CDP_EXPORT_TIMEOUT` 長，值由實作定）還拿不到就記 `log.warn`（只有 `export_id`）。拿到後，下面各步各用自己的新交易：(1) `FOR UPDATE SKIP LOCKED` 重讀該列，不是 `PREPARING` 就跳過；`attempts` 已達 3（沒有人在做卻已用完 = 上次做到一半服務停掉）→ `FAILED`／`PROCESSING_FAILED`；否則 `attempts + 1`。(2) `FOR UPDATE SKIP LOCKED` 取得該列、`SET LOCAL statement_timeout`，用一句 SQL：成員（`memberSql`，`pins` = `audience_versions`）→ `NOT EXISTS` 封鎖（`SuppressionSql.suppressedProfileIds()`）→ `DISTINCT ON (profile_id, id_type) … ORDER BY created_at DESC, id_value` 挑識別碼 → 寫快照 → 回傳計數；同交易轉 `READY`。(3) (2) 出錯時整個交易回滾，另開交易依契約 §3「製作時發生」表處理：逾時（SQLSTATE `57014`，先於 `DbErrors` 判斷）、`exported` 超過 1,000,000、永久性或非資料庫錯誤立刻 `FAILED`；暫時性錯誤留 `PREPARING` 下一輪再做，`attempts` 已是 3 就 `FAILED`。改成 `FAILED` 一律加條件 `status = 'PREPARING'`：外層交易收尾失敗時，不會把已經 `READY` 的改掉。(4) (2) 提交為 `READY` 之後，另開交易 `ANALYZE audience_export_member`（`statement_timeout` 固定 10 秒）：出件區的 view 對名單每個人查封鎖名單，統計過時會選兩邊逐一比對的做法，而只增加一小部分列時自動更新不會啟動。逾時或失敗只記 `log.warn`（`export_id`、`DbErrors.describe`），名單仍是 `READY`、不重試，讀取可能變慢，直到自動更新或下一份名單做好 |
| 清理 | 每輪取到期（`expires_at <= now`）的快照，`audience_export_member` 每個交易最多刪 5,000 列（`SKIP LOCKED`，多實例可並行）。寫 `purged_at` 的條件是這份匯出 `NOT EXISTS` 任何 `audience_export_member` 列，不可用「這次刪到 0 列」判斷：剩下的可能只是被別的執行個體鎖住，對方回滾後就沒有人會再刪 |
| 相容與 down | expand，只加表；`DROP TABLE audience_export_event, audience_export_member, audience_export;`（失去全部匯出紀錄，執行前先備份 `audience_export`、`audience_export_event`；先退 V22） |

### V22：出件區（`docs/contracts/export.md` §6；設計 `docs/design/export.md`）

| 項目 | 規則 |
|---|---|
| `audience_export_reader` | PK `(export_id, reader)`；`reader`（帳號名稱）、`reader_oid` OID（放的當下那個帳號；同名重建後重新放就更新這一列）、`shared_by`、`shared_at`；收回時刪列；快照清完時，跟寫 `purged_at` 同一個條件、同一個交易刪列（歷程在 `audience_export_event`） |
| 角色與 schema | 群組角色 `cdp_outbound_reader`（`NOLOGIN`，不存在才建，需 `CREATEROLE`）；schema `outbound`：`REVOKE ALL … FROM PUBLIC`、`GRANT USAGE` 給群組；只授權兩個 view 的 `SELECT` 與下面函式的 `EXECUTE`，底表不授權 |
| 函式 `outbound.require_read_committed()` | 回 `true` 或 `RAISE EXCEPTION`（`0A000`，契約 §6）；看 `current_setting('transaction_isolation')`，只放行 `read committed`、`read uncommitted`，其他一律報錯。`STABLE`、`SECURITY INVOKER`、`SET search_path = pg_catalog, pg_temp`；`REVOKE ALL … FROM PUBLIC`、`GRANT EXECUTE` 給群組（view 裡的函式以查詢者的權限執行，不授權就讀不了） |
| view | `outbound.list`、`outbound.list_member`：`security_barrier`、擁有者權限讀底表。`WHERE` 都直接呼叫 `outbound.require_read_committed()`，條件都是 `status = 'READY' AND expires_at > (select clock_timestamp())`，且 `reader` = `session_user`、`reader_oid` = `session_user` 的 OID（查 `pg_catalog.pg_roles`，加 `rolcanlogin`：已撤銷但還連著的讀到 0 列）兩者都要相符；`list_member` 用 `JOIN` 接 `audience_export` 與 `audience_export_reader`（放進 `EXISTS` 子查詢時分批讀慢兩三倍），另加 `NOT EXISTS` 封鎖（內容同 `SuppressionSql.suppressedProfileIds()`；view 裡是第二份，改「被封鎖」的定義時兩邊一起改，驗收要有同一組資料兩邊結果相同的測試）。view 內的表一律寫 schema 名 |
| 讀取帳號清單 | 群組的直接成員、不帶 `ADMIN`、不是超級使用者（同 `tools/landing/sender-revoke.sql` 的判斷：PostgreSQL 16 起建立群組的帳號會自動帶 `ADMIN` 加入，不可算進來）；`rolcanlogin` = false 為 `REVOKED`。`audience_export_reader` 的列在這份清單裡找不到名稱與 OID 都相符的 → `MISSING` |
| 相容與 down | expand。先撤銷並 `DROP` 每個讀取帳號，再 `DROP SCHEMA outbound CASCADE; DROP TABLE audience_export_reader; DROP ROLE cdp_outbound_reader;`。檔頭註解寫明：漏刪讀取帳號不會報錯，但會留下還能登入的帳號（讀不到名單） |

### relay（`effect_outbox`，不需 migration）

| 步驟 | SQL 語意 |
|---|---|
| 搶列（短交易） | `PENDING` 且 `available_at <= now`，`ORDER BY available_at, idempotency_key`，`LIMIT n FOR UPDATE SKIP LOCKED`，同一敘述把 `available_at` 設為 `lease_until = now + OUTBOX_RELAY_LEASE` 並回傳列；提交後不持鎖 |
| 發送（交易外） | 整批 publish、一起等 confirm（上限 `OUTBOX_RELAY_CONFIRM_TIMEOUT`） |
| 回寫（條件式） | 成功：`status='PUBLISHED'`、`published_at`、`publish_count+1`，**`WHERE status='PENDING' AND available_at = lease_until`**；失敗：同條件下 `available_at = now + OUTBOX_RELAY_RETRY_DELAY`。影響 0 列 = lease 已過期被別人重搶或已被取消，丟棄這次結果 |
| 取消 | 中途結束（goal／global_exit，`02` §3）、旅程停止：`PENDING` → `CANCELLED`（不論是否被搶走），同一敘述為每列 `SendMessage` 寫 `delivery_task`（`CANCELLED`＋`cancel_reason`，見「V10」）；之後的回寫因 `status` 條件失效；已在 MQ 的訊息由 consumer 讀到既有 `delivery_task` 非 `PENDING` 即 ack |

- `OUTBOX_RELAY_LEASE` 必須大於 `OUTBOX_RELAY_CONFIRM_TIMEOUT`（啟動時驗證，不符即拒絕啟動）；lease 過期重發的重複由 consumer 冪等吸收（`delivery_task`）

