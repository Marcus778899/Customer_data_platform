PASS 95d470d

# user-audit-design 第 2 輪驗證（docs 單）

## 指令
- `git -C .worktrees/user-audit-design rev-parse --short HEAD` -> `95d470d`
- `make lint`（在工作目錄）實際輸出：
```
> cdp-web@0.1.0 lint
> eslint . && tsc --noEmit
```
無錯誤、exit 0（sandbox 的 xcrun cache、jansi、.env stat 警告與本單無關）。
- `git diff --stat develop...HEAD`：7 個檔案，全在負責檔案內（user-audit.md、auth.md、domain 3 檔、landing.md、spec/07）；無程式碼。

## 驗收條件逐條
1. 事件、欄位、誰能查、保留、關聯：user-audit.md 做法 #1-#3（四種動作 USER_CREATED／ROLE_CHANGED／STATUS_CHANGED／PASSWORD_RESET、只存 ID 與前後值）、auth.md §4.1 `GET /api/v1/user-audit`（ADMIN）。PASS。
2. 契約足以寫驗收：auth.md 有請求、回應、篩選、400 條件、範例；user-audit.md 派工順序列出 A/user-audit-api/ 的測試項目。PASS。
3. 不擋、不含個資：做法 #3 只存 ID 與列舉值；威脅表明列不改 `ReviewPolicy.checkApprove`；契約 `/users` 不變。PASS。
4. 派工順序與自行決定表：已有；無新增四類待決定。PASS。
5. landing.md 自行決定第一列已修（`LOOP_COUNT` 敘述併入同一格，表格欄數正確）；manager 追加的做法 #11 理由格殘段 `|；` 已改為 `；`，欄數正確。PASS。

## 第 1 輪 review 要求（反方向追查）
- auth.md 136-139 現在三步：1) `?user_id=S&actor_id=D`；2) 本人送審、分身核准 `?user_id=D&actor_id=S`；3) 兩邊各自往上查 `actor` 直到 null／無紀錄／已查過，同一操作者或一方在另一方鏈上 = 有關係。與 `journeys.md` 的 `Review.submitted_by`／`decided_by`（UserRef、null = 管理金鑰）對得上。
- user-audit.md 威脅表第 1 列涵蓋分身當核准者；派工順序 user-audit-api 的端到端含 ①②③ 三個案例（核准仍 200）。PASS。

## 問題數量：0

## 建議（不列 FAIL）
- DDL V13 尚未在 PostgreSQL 實跑，由 user-audit-api 驗證（回報已列 open_questions）。
- 本機後端測試因 sandbox 限制未跑；本單無程式碼變動。
