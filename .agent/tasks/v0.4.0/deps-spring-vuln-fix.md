# 派工單 deps-spring-vuln-fix

- **類型**：chore
- **負責**：backend
- **目標**：把 osv-scanner 抓到的 3 個後端相依漏洞升到修正版，讓發版 PR #366 的 Security job 轉綠
- **背景**：PR #366 的 CI（run 51766294123，Security job 160032926687）報 `api/pom.xml`：
  tomcat-embed-core 11.0.27→≥11.0.29（GHSA-hjgg-fgrg-v37h，critical）、spring-boot-security 4.1.2→≥4.1.3（GHSA-qrf8-rpgm-gx6r，critical，結尾斜線路徑正規化可能繞過授權）、spring-security-web 7.1.2→≥7.1.3（GHSA-jvvm-h938-83p5，medium，ELRequestMatcher）。
  三者都由 Spring Boot parent（現為 4.1.2）管理；前例見 `.agent/tasks/v0.2.0/deps-security-upgrade.md`。
- **設計依據**：`docs/design/INIT-01.md`（技術棧）；D-009（相依由團隊安排）
- **相依**：無
- **負責檔案**：
  - `api/pom.xml`（只限版本：優先升 Spring Boot parent 的 patch 版；沒涵蓋修正版的才用 properties 覆寫個別版本）
- **禁區**：`api/src/`（升版若需要改程式或測試，先回報，不自行改）；`osv-scanner.toml`、`.gitleaks.toml`、`.github/`、Makefile 不改（不可用忽略規則讓掃描通過）；`web/`、`package.json`；不可讀 `.env`
- **驗收測試**：無（chore；既有測試全部要過）
- **驗收條件**：
  - [ ] 上列 3 個套件的解析版本都 ≥ 修正版（附 `dependency:tree` 相關行或等效證據）
  - [ ] PR 的 CI Security job 綠燈，osv-scanner 0 個漏洞
  - [ ] 後端全部測試（含驗收）通過，附輸出摘要；本機跑不起來時附錯誤原文，以 PR CI 的 Check job 為準
  - [ ] 回報寫明：本專案有沒有用到漏洞涉及的功能（RewriteValve、Spring Boot request matcher、ELRequestMatcher，附搜尋指令與輸出），以及升版 release notes 中與本專案相關的破壞性變更（沒有就寫沒有）
- **驗證指令**：`docker compose --env-file .env -f .worktrees/deps-spring-vuln-fix/compose.yaml run --rm test`
- **回報檔**：`.agent/reports/deps-spring-vuln-fix.json`

## 執行資訊（ae task 產生）

- Issue：#367
- 分支：`chore/deps-spring-vuln-fix`（從 develop 開出）
- 工作目錄：`.worktrees/deps-spring-vuln-fix`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（這張單會改相依（api/pom.xml））。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝
