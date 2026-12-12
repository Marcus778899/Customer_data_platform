# 派工單 deps-eslint-vuln-fix

- **類型**：chore
- **負責**：frontend
- **目標**：把 osv-scanner 抓到的前端 dev 相依漏洞（minimatch、cross-spawn）升到修正版，讓 CI 的 Security job（含發版 PR #318）轉綠
- **背景**：每日 Dependency audit 從 2026-12-08 起失敗（run 48824868132，`gh run view 48824868132 --log-failed`），`package-lock.json` 有 6 個 eslint 帶進來的 dev 相依漏洞、不進產品：
  - minimatch 11.0.3 → ≥ 11.0.8（3 個 GHSA，最高 8.7）；由根目錄 `package.json` 的 `overrides`（`^11.0.1`，#137）強制，eslint 本身要 ^10.2.x
  - cross-spawn 7.0.6 → ≥ 7.1.1（3 個 GHSA，最高 9.2）；eslint 直接依賴
  - 外部造成所有 PR 一起變紅（發版 PR #318 被擋），這張單優先合併；相依由團隊安排（D-009），不需甲方決策
- **設計依據**：`docs/design/INIT-01.md`（技術棧、npm workspaces）；D-009
- **相依**：無
- **通道**：full
- **負責檔案**：
  - `package.json`（只限 `overrides` 與 devDependencies 版本）
  - `package-lock.json`
  - `web/package.json`（只限 devDependencies 版本，例：升 eslint 讓它帶進修正版）
- **禁區**：`web/src/`、`web/tests/`（升版若需要改程式或測試先回報）；`.github/`、Makefile、`osv-scanner.toml`、`.gitleaks.toml` 一律不改（不可用忽略規則讓掃描通過）；`api/`；不可讀 .env
- **驗收測試**：無（chore；既有測試全部要過）
- **驗收條件**：
  - [ ] `npm ls minimatch cross-spawn` 的解析版本都 ≥ 修正版（附輸出）
  - [ ] 本機 osv-scanner 掃 `package-lock.json` 無已知漏洞；無法本機掃則以 PR 的 CI Security job 綠燈為準
  - [ ] `npm run lint -w web` 與 `npm test -w web` 全過（附輸出摘要）
  - [ ] 回報列出改了哪些版本；overrides 若能拿掉（#137）就拿掉並說明，不能就寫原因
- **驗證指令**：`npm ci`；`npm ls minimatch cross-spawn`；`npm run lint -w web`；`npm test -w web`
- **環境**：用自己的（改相依檔，`node_modules` 裝在自己的工作目錄）
- **回報檔**：`.agent/reports/deps-eslint-vuln-fix.json`

## 執行資訊（ae task 產生）

- Issue：#319
- 分支：`chore/deps-eslint-vuln-fix`（從 develop 開出）
- 工作目錄：`.worktrees/deps-eslint-vuln-fix`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（這張單會改相依（package.json、package-lock.json、web/package.json））。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝
