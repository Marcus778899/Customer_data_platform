PASS 37132e4

本輪（8c6bc24..37132e4）只改 .env.example 的 CDP_LANDING_MAX_ATTEMPTS 註解。

## diff
`git diff 8c6bc24..37132e4 --stat`：`.env.example | 3 ++-`（2 增 1 刪），只有該註解；變數值 5 未動。

## 註解與實作一致
- 新註解：認到客戶後處理失敗才計一次；等客戶不算；這一輪正常跑完仍認不到客戶而繼續等時連續失敗次數歸零。
- JdbcLandingStore.deferEvent：`attempts = attempts + 1, failures = 0`（等客戶歸零）。
- JdbcLandingStore.recordEventFailure：`failures = failures + 1` 並回傳 failures；LandingImporter 以 `attempts >= maxAttempts` 判斷（事件列 attempts 即 failures）放棄。
- LandingImporter：isWaiting -> deferEvent，否則 completeEvent；例外走失敗路徑。
- spec 07 §12 V14 寫入欄：等客戶 `attempts+1、failures=0`；處理失敗 `attempts+1、failures+1` 並與 CDP_LANDING_MAX_ATTEMPTS 比。三者一致。

## CI（PR #346，37132e4，run 50213605592）
- Changes pass 7s
- Check pass 8m32s
- Security pass 50s

本機 Docker 依指示未跑，以 PR CI 為證。

## 問題
無。
