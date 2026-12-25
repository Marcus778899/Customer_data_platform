APPROVE 37132e4

# landing-retry-api code review 第 2 輪（PR #346，head 37132e4）

對照：派工單 `.agent/tasks/landing-retry-api.md`（含追加，最後一段為上一輪 review 要求）、spec 07 §12「V14」、`docs/design/landing.md` 做法 #8、`docs/contracts/landing.md` §3；qa 證據 PASS 37132e4；CI run 50213605592（Changes／Check／Security 全 pass）。

## 本輪變更（8c6bc24..37132e4）

| 項目 | 結果 |
|---|---|
| 範圍 | `git diff 8c6bc24..37132e4 --stat` 只有 `.env.example`（2 增 1 刪），只改 `CDP_LANDING_MAX_ATTEMPTS` 上方註解，值 5 未動；沒有其他檔案 |
| 「處理失敗連續幾次後放棄」 | 對：`LandingImporter.recordFailure` 以 `recordEventFailure` 回傳的 `failures`（客戶列為 `attempts`）與 `maxAttempts` 比，達上限 `PROCESSING_FAILED` |
| 「等客戶不算」 | 對：`importEventRow` 中 `isWaiting` → `JdbcLandingStore.deferEvent` 只動 `attempts`、`failures = 0`，不走失敗路徑 |
| 「正常跑完仍認不到客戶而繼續等 → 歸零」 | 對：`deferEvent` 的 `failures = 0`；與 spec 07 §12 V14「寫入」列（等客戶 `attempts + 1`、`failures = 0`）一致。上一輪指出的「認到客戶一次就重新計」已移除 |
| 對客戶列 | 註解前半句同樣適用（客戶列無等待，`attempts` 即失敗次數，spec V14「欄位」列） |

## 整個 PR 快速複查

與上一輪結論相同，無新問題：V14 expand、不回填、down 在檔頭；未授權送件角色、未加進結果 view；`failure()` 拼接的表名／欄名為程式內常數、值綁參數；defer 與列處理同交易，例外時一起回滾；失敗記錄單一 `UPDATE … RETURNING`；改動都在負責檔案與驗收測試目錄（驗收測試的 commit 都是 qa 的 8b1add7、5a9ab21、f126f80），禁區未動；無新設定。

## 非阻擋（給 manager）

- 新註解「認到客戶後處理失敗才計一次」措辭偏窄：實作上 `processor.process` 內任何非預期例外（含認人查詢本身出錯）都計一次，不限認到客戶之後。不影響維運設定 `CDP_LANDING_MAX_ATTEMPTS` 的判斷，不退回；下次碰 `.env.example` 可改成「處理丟出非預期錯誤就計一次」。
- 沿用上一輪建議：`docs/contracts/landing.md` §3 第 52 行「attempts 不拿來判斷放棄」只對事件列成立（客戶列仍以 attempts 判斷），`docs/design/landing.md` 自行決定表「認人成功執行一次即歸零」有歧義，下一張 architect 單一起修。
