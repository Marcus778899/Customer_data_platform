PASS 944b2cf

# landing-retry-design 驗證（docs 單）

## 指令
- `make lint`（工作目錄）：輸出 `eslint . && tsc --noEmit` 無錯誤，exit=0（sandbox 有 xcrun cache、.env stat 的 Operation not permitted 警告，與本單無關，不影響結果）。
- diff 範圍 `develop...HEAD`：只有 docs/contracts/landing.md、docs/design/landing.md、docs/domain/README.md、docs/domain/rules.md、docs/spec/07-database-schema.md，都在負責檔案內，無程式碼。

## 驗收條件
1. 等待與處理錯誤分開計數：PASS。
   - 設計做法 #8：V14 加 `failures`；`deferEvent` 為 attempts+1、failures=0；`recordEventFailure` 為 attempts+1、failures+1 並回傳 failures。
   - 契約 §3 `PROCESSING_FAILED`：連續失敗達 MAX_ATTEMPTS（含第一次），「等客戶不算失敗，等多久都不減少可重試次數」。
   - spec 07 §12「V14」寫明既有 `PENDING` 列：不回填、failures=0、完整重試次數，等待期限仍依 submitted_at。
   - rules.md 收件區 #10 與 domain/README 索引已同步。
2. 契約 §4 `event_id` 向量：PASS。表有 6 組，含區分大小寫（`ord-1001`）、不 trim（前置空白）、UTF-8（`訂單-001`）、最短（`x`）、長度上限（`a`×200）。我用 `python3 -I` 依契約文字（SHA-256 前 16 位元組、大端、Crockford Base32 26 字）獨立重算，6 組全部一致：473ETG24R77FPK9RRYNWSV353N、1CRBMTQ0ZR8EK81DF4J76Z5Y78、4QJT18QYMC4HHDJ2S74D3V4JTW、4YJF90AZ50PY9TSYGM6QBVTH9Q、1P2QM7KMQRP8FBY2W3CEEWDA0V、3MHZFB109HTKSJ0T25F2D6XHA5。
3. 派工順序與自行決定表：PASS。新增 landing-retry-api 列，有 task_id、負責檔案、驗收重點、相依（待 landing-event-import 與 user-audit-api V13 合併後才開，避免 Flyway 順序問題）。「自行決定」表已更新：建議值列改為連續失敗，並新增等待與失敗計數列。

## 交叉核對（對現有程式與測試）
- 「受影響的既有驗收測試」所稱 `JdbcLandingStoreIntegrationTest.eventRows_nonBackfillFirst_deferAndComplete` 在 develop 第 116 行確實斷言 `recordEventFailure(...)` 為 2，defer 後 attempts 為 1，新語意下會變 1。描述屬實。
- `LandingImporter` 第 195、204 行 log 用 `attempts=`，與設計「log 的 `attempts=` 改 `failures=`」相符。
- V14 沒有衝突：develop 無 V14，V13 由 user-audit-api 使用。

## 建議（不列 FAIL）
- V14 DDL 尚未在 PostgreSQL 實跑，已在回報 open_questions 說明，由 landing-retry-api 建檔驗證。
