# 派工單 user-audit-design

- **類型**：docs
- **負責**：architect
- **甲方決策**：無（D-098 已定案：只留稽核紀錄、不擋）
- **目標**：設計使用者建立與角色變更的稽核紀錄（#269），讓「管理員自建分身繞過不可核准自己送的」事後可追查
- **背景**：資安 v0.3.0 L-1（#269）：ADMIN 可建立另一個帳號送審，再用自己核准。D-098 決定只留稽核（建立者、時間、角色變更前後），不擋核准；landing-design 派工順序列 user-audit-design → user-audit-api。稽核紀錄要能查到「某次核准的送審者是誰建立、誰升權的」
- **設計依據**：`docs/design/landing.md`（派工順序 user-audit-design）；`docs/contracts/auth.md` §4（使用者管理 API）；D-056、D-057、D-060、D-098
- **相依**：無
- **負責檔案**：
  - `docs/design/user-audit.md`（新）
  - `docs/contracts/auth.md`
  - `docs/domain/`
  - `docs/design/landing.md`（只修「自行決定」表第一列格式）
  - `docs/spec/`（若需補 schema 語意）
- **禁區**：程式碼；`.github/`；不可讀 .env
- **驗收測試**：無（設計單）；設計內寫 user-audit-api 的驗收測試目錄與「受影響的既有驗收測試」
- **驗收條件**：
  - [ ] 寫明記哪些事件（建立使用者、角色變更、停用／啟用、重設密碼？）、欄位、誰能查、保留多久、如何查到核准與送審者的關聯
  - [ ] 契約足以讓 qa 寫 user-audit-api 的驗收測試
  - [ ] 不阻擋任何既有操作（D-098）；稽核紀錄不含密碼與個資明文
  - [ ] 派工順序與「自行決定」表；新的「待決定」只列真正屬於四類的
  - [ ] 順手修 `docs/design/landing.md` 「自行決定」表第一列格式殘缺（landing-design qa 指出）
- **驗證指令**：`make lint`
- **回報檔**：`.agent/reports/user-audit-design.json`

## 執行資訊（ae task 產生）

- Issue：#331
- 分支：`docs/user-audit-design`（從 develop 開出）
- 工作目錄：`.worktrees/user-audit-design`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝

## 追加 2026-12-17

### .agent/reports/user-audit-design.review.md

REQUEST_CHANGES a56fa78
甲方決策：無

## 要修改（1 項）

- `docs/contracts/auth.md`:136 — 追查步驟只查「送審者被誰操作過」（`?user_id=<送審者>&actor_id=<核准者>`），漏了反方向：管理員用**本人帳號送審**，再用自己建立（或升權、重設密碼）的**另一個 ADMIN 分身核准**。這時紀錄是 `user` = 核准者、`actor` = 送審者，照現在的步驟查是空的，會誤判成沒問題。「再查一層 `actor`」也查不到，因為它是從送審者往上查。`docs/design/user-audit.md`:21「以核准者與送審者的 ID 可直接查出」因此不成立，而這正是 #269 要能追查的繞過
  - 怎麼改（API、資料表都不用動，現有篩選就夠）：
    1. `auth.md` §4.1 最後一條改成兩個方向都查：`?user_id=<送審者>&actor_id=<核准者>` 與 `?user_id=<核准者>&actor_id=<送審者>`，任一有結果 = 兩個帳號有操作關係；兩個帳號各自的 `actor` 也要往上查，才看得到「兩個都是同一人建的分身」
    2. `docs/design/user-audit.md` 威脅表第 1 列同步寫到「分身當核准者」；派工順序 user-audit-api 的端到端驗收加一個案例：管理員建 ADMIN 分身 → 本人送審 → 分身核准仍 `200` → 依步驟查得到

## 檢查了什麼（其餘符合）

- `gh pr view 333`：head = a56fa78，CI 的 Changes、Security、Check 皆 SUCCESS；7 個檔案都在負責檔案內。沒有重跑 `make lint`，採 qa 證據
- D-098：只留紀錄、不擋，`ReviewPolicy.checkApprove` 與 `/users` 的請求、回應、錯誤碼都不變；與 D-056、D-057、D-060 一致
- 對照程式碼可行：`UserService.create`／`update`、`AppUserStore`、`Caller.of`（金鑰為 null）、`JdbcJourneyReviewStore.list` 的 `(時間, seq)` 游標、`PageCursor`、`Page`、`UserRef` 都存在且用法相符；前值取自 `lockById` 鎖內；`ArchitectureTest` 沒有規則禁止 `user` 依賴 `journey`／`query`
- 同一次 `PATCH` 的寫入順序（ROLE、STATUS、PASSWORD）與回應順序（相反）一致；契約範例與欄位表一致
- 權限：`/user-audit` 明列 `admin`，角色矩陣已加列；表內只有 ID 與列舉值，沒有密碼、email、姓名
- migration：V13 未被占用，只加表、有 down；不設外鍵的理由屬實（`LastAdminAcceptanceTest` 會 `delete from app_user`）；Schema 驗收測試用固定的升級目標，不受新表影響
- 派工順序：與 landing-event-import、backlog-ui-fix 的負責檔案不重疊；`auth-password-limit-api` 同樣改 `UserService`，但已合併
- `docs/design/landing.md`「自行決定」第一列已修好
- 甲方決策判斷為「無」：派工單把「重設密碼？」與保留多久交給設計決定；多記停用／啟用與重設密碼沒有擴大功能或權限；一直保留不涉及刪資料，也不含個資明文。都已列入「自行決定」表

## 不擋（下次順手）

- `docs/design/landing.md`:17 做法 #11 的理由格有同樣的殘段 `|；照資安 L-3 修法…`，派工單這次只准修「自行決定」第一列；manager 若同意，可在這輪一起修

### .agent/reports/drafts/user-audit-design-note.md

### manager：範圍補充

- 同意這一輪一起修 `docs/design/landing.md` 第 17 行「做法」#11 理由格的殘段（只修格式，不改決策內容）
