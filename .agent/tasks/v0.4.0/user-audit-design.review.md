APPROVE 95d470d
甲方決策：無

## 上一輪要求（都已修正）

- 反方向追查：`docs/contracts/auth.md` §4.1 最後一條改成三步——①`user_id=S&actor_id=D`、②`user_id=D&actor_id=S`、③兩邊各自沿 `actor` 往上查，並寫明停止條件（`null`、查無、已查過）與判定方式。逐一推演：分身送審、分身核准、兩個都是分身、隔一層帳號、重設他人密碼後冒用，都查得到；`submitted_by`／`decided_by` 為 `null` 的說明與 `journeys.md` §3.3 第 3 列一致
- `docs/design/user-audit.md`：威脅表第 1 列涵蓋三種情形；user-audit-api 的端到端驗收有對應的 ①②③ 三個案例，核准都仍 `200`
- `docs/domain/rules.md`「帳號稽核」#2 同步寫明兩個方向都不擋、都要查，與 D-098 一致
- `docs/design/landing.md` 做法 #11 的殘段已修（manager 已同意），只改格式、沒有改決策內容

## 檢查了什麼

- `gh pr view 333`：head = 95d470d、可合併，CI 的 Changes、Security、Check 皆 SUCCESS；7 個檔案都在負責檔案內，沒有程式碼。`make lint` 沒有重跑，採 qa 證據
- 第 2 輪的差異只有 4 個檔案，都是上一輪要求的內容；API、欄位、資料表沒有變
- 重新對照程式碼：`UserService.create`／`update`（前值可由 `lockById` 在鎖內取得）、`Caller.of`（金鑰為 null）、`JdbcJourneyReviewStore` 的 `LEFT JOIN app_user` 與 `seq` 游標、`SecurityConfig` 的明列方式，都與設計的做法相符
- 不設外鍵的理由屬實：`LastAdminAcceptanceTest` 會 `delete from app_user`
- 派工順序：與進行中的 PR #334（landing-event-import）、#329（backlog-ui-spec）實際改動的檔案不重疊
- 設計 52 行，未超過 60 行上限
- 甲方決策判斷為「無」：D-098 已定「只留紀錄、不擋」；記哪些事件、保留多久由派工單交給設計決定，沒有擴大權限、刪資料或存個資明文，都列在「自行決定」表

## 沒有驗證到的

- V13 的 DDL 沒有在 PostgreSQL 實跑（本單不含程式碼），由 user-audit-api 建檔並驗證

## 問題數量：0
