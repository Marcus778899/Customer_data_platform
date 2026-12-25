TEST_WRONG 87952ef

驗收測試 lock 檢查：跟 lock（commit 9390bc7）時一樣，沒被改過

觸發：worker disputes（第 1 次仲裁），不是 qa FAIL。

## 依據

| 來源 | 條文 |
|---|---|
| `docs/contracts/journey-engine.md` §3 第 90 行 | `profile_name`：客戶目前的 `attributes.name`，明文字串才帶；「`EnrollmentDetail` 同樣帶此欄」 |
| `docs/contracts/journey-engine.md` §3 第 91 行 | 客戶標示退回順序：姓名 → `profile_identifier` → 「未具名客戶」，由前端依 `docs/ui/` 處理 |
| `docs/ui/journey-builder.md` UX 對照 #180／#187 | 全站同一規則：姓名 → 第一個識別碼 →「未具名客戶」 |
| D-082、D-083 | 姓名不遮罩、明文顯示 |

## 逐條判定

1. `web/tests/acceptance/journey-customer-ui/trace-graph.test.tsx::圖形軌跡：進行中 > 標頭：「旅程名」旅程的進度＋狀態徽章、摘要卡（role=status）；版本與 ID 不在主要區、在進階資訊` — 契約 journey-engine.md §3 第 90、91 行 — **測試錯**。
   - 這個測試用的 fixture `enrollmentDetail()`（`web/tests/acceptance/journey-customer-ui/fixtures.tsx` 第 127 行，展開 `enrollmentSummary()` 第 116 行）帶 `profile_name: '陳雅婷'`。依契約與全站規則，有明文姓名就要顯示姓名，所以麵包屑應該顯示「陳雅婷」，不是 `/profiles/{id}` 的識別碼 `a***@example.com`。
   - 成因：這個斷言是 `6f5ed6b`（trace-customer-name）寫的，那時 fixture 還沒有 `profile_name`。之後 `6a4f2ba`（ux-polish-web）在 fixture 補上 `profile_name`／`profile_identifier`，但沒有同步改這個斷言，它就跟契約不一致了。
   - 要怎麼改（只改這兩行，其餘斷言不動）：
     - 第 57 行註解改成：`// 客戶標示（journey-engine §3、#180）：detail 有 profile_name 就顯示姓名`
     - 第 60 行 `expect(crumb.textContent).toContain('a***@example.com')` 改成 `expect(crumb.textContent).toContain('陳雅婷')`
   - 範圍：這個檔案不在本單「驗收測試」（`web/tests/acceptance/trace-customer-name-fix/`）裡，請 manager 照 `ae pr ruling` 的提示先把 `web/tests/acceptance/journey-customer-ui/trace-graph.test.tsx` 加進範圍，再交給 qa 改寫並重新 lock。fixture 不用改。

2. `web/tests/acceptance/trace-customer-name-fix/name.test.tsx`（本單驗收，全部案例） — 契約 journey-engine.md §3 第 90、91 行 — **符合契約，不用改**。順序是：detail 的 `profile_name` → 客戶資料的明文 `attributes.name` → `profile_identifier` → 「未具名客戶」；遮罩的姓名不顯示。這跟契約、`docs/ui/` 的全站規則一致。

## qa 項目

這次仲裁不是 qa FAIL 觸發的，所以沒有要判成立或不成立的 qa 項目。

## 契約問題

無。契約寫明了 `EnrollmentDetail` 帶 `profile_name` 和退回順序。本單測試的一個案例是「detail 沒帶姓名，但 `/profiles` 有明文姓名，顯示 Alice」，這是前端多用一個來源的補強，沒有違反「姓名 → 識別碼」的順序。
