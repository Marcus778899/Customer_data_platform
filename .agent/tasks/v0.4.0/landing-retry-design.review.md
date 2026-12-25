APPROVE 944b2cf
甲方決策：無

# landing-retry-design review（PR #339）

判定「無」的理由：只改內部重試計數與文件向量，沒有增減功能、外部依賴或權限，不刪資料（V14 只加欄），沒有改到 D-編號的內容；移動合併的兩列（設定、自行決定）內容都保留。

## 檢查了什麼

- 範圍：5 個檔案都在負責檔案內；PR head 與工作目錄同為 944b2cf；CI 的 Changes、Security、Check 為 SUCCESS
- 問題有解決：對照 `LandingImporter.recordFailure`、`JdbcLandingStore.deferEvent`／`failure`，改用 `failures` 判斷後，等待次數不再影響 `PROCESSING_FAILED`；`LandingImporter` 的判斷確實不用改（只看回傳值）
- 不會無限重試：等待會把 `failures` 歸零，但等滿 `PROFILE_WAIT` 後 `LandingEventImporter.process` 不再回傳等待，只剩終態或連續失敗到上限；契約 §4 #6「等滿時仍在重試就先重試完」與程式一致
- 既有列：`DEFAULT 0` 不回填，升級前的 `PENDING` 有完整次數，等待期限仍依 `submitted_at`
- 權限：V12 是欄位級 `INSERT`、view 明列欄位，新欄位送件方寫不到也看不到；有 down，可和舊版並存
- `event_id` 向量：依契約 §4 文字以 Python 獨立重算，6 組全部相符，也與 `EventIdVectorAcceptanceTest` 相同
- 受影響的測試：`JdbcLandingStoreIntegrationTest.eventRows_nonBackfillFirst_deferAndComplete` 的描述屬實（現在斷言 2）；`A/landing-*` 沒有事件列 `attempts` 的斷言
- 派工：V14 等 V13（user-audit-api，PR #337）合併後才開，順序正確；與 landing-e2e 的負責檔案不重疊；驗收目錄由該節標題的 `A/<task_id>/` 涵蓋
- 沒有跑：V14 DDL 尚未在 PostgreSQL 執行，由 landing-retry-api 驗證

## 建議（minor，不擋合併）

1. `docs/contracts/landing.md:52` — 「`attempts`…不拿來判斷放棄」只對事件列成立；客戶列仍以 `attempts` 判斷（spec 07 §12「V14」、做法 #8）。下次改契約時限定為「事件列」。
2. `docs/design/landing.md:43` — 驗收重點與造錯方式對不上：`event` 的 INSERT trigger 要認到客戶後才會觸發，所以「遇暫時錯誤 → 仍 `PENDING`、之後客戶到 → `APPLIED`」無法照字面順序用它做。landing-retry-api 開單時請寫明：
   - 主案例：等待超過上限次數 → 客戶到 → 寫入 `event` 失敗一次 → 仍 `PENDING` → 重試 `APPLIED`
   - 「失敗後又等一次 → 重新計」：放在 `JdbcLandingStoreIntegrationTest`，或在測試中暫時移除客戶的識別碼
3. `docs/design/landing.md`「待甲方決定」— 待決定 1、2 已由 D-096、D-097 定案，仍寫成待決定（本單之前就有）。下張 architect 單順手改成引用編號。
