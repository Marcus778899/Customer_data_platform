# 派工單 demo-seed-safety

- **類型**：chore
- **負責**：backend
- **目標**：示範資料預設不建立／不重新啟用 ADMIN 帳號，且 seed.py 被 import 時不會執行（#156 資安 v0.2.0 L-3、#311）
- **背景**：設計 landing-design 做法 #11：`seed.py` 加 `if __name__ == "__main__"`；預設不建也不重新啟用 ADMIN 示範帳號，`make demo-seed WITH_ADMIN=1`（傳 `--with-admin`）才建；`verify.py` 同步。`tools/*` 沒有測試套件，驗證以實跑為準；uat 需要管理員時明確加旗標
- **設計依據**：`docs/design/landing.md`（做法 #11、派工順序 demo-seed-safety）；README「快速開始」的 demo-seed 說明
- **相依**：無
- **通道**：full
- **負責檔案**：
  - `tools/demo-seed/`
  - `Makefile`（只限 `demo-seed`、`demo-verify` 兩段）
- **禁區**：`api/`、`web/`；`README.md`（manager 更新）；`.github/`；不可讀 .env
- **驗收測試**：無（tools 無測試套件；以實跑驗證）
- **驗收條件**：
  - [ ] `python -c "import sys; sys.path.insert(0,'tools/demo-seed'); import seed"` 不執行任何 seed 動作（附輸出）
  - [ ] `make demo-seed` 不建立、不重新啟用 ADMIN 示範帳號；`make demo-seed WITH_ADMIN=1` 才建（後端跑不起來時至少附 `--help`／dry-run 與程式碼路徑說明，並寫明要 uat 實跑）
  - [ ] `verify.py` 與新行為一致
  - [ ] 回報列出 README 要改的句子，供 manager 更新
- **驗證指令**：`python -m py_compile tools/demo-seed/*.py`；上列 import 檢查；`make help`
- **回報檔**：`.agent/reports/demo-seed-safety.json`

## 執行資訊（ae task 產生）

- Issue：#328
- 分支：`chore/demo-seed-safety`（從 develop 開出）
- 工作目錄：`.worktrees/demo-seed-safety`；所有修改、指令、commit 都在這裡做，回報檔寫在主目錄 `.agent/reports/`（用 Write 工具，Bash 寫會被 sandbox 擋）
- 環境：用自己的，不共用主目錄的（node_modules 裝了專案自己的程式（可編輯安裝或 workspace），共用會測到別份程式）。要跑指令前，工作目錄裡還沒有 `.venv`、`node_modules` 就先在工作目錄跑 `make setup`（qa 也一樣）；之後改了相依就再跑一次。不要在主目錄裝

## 追加 2026-12-12

### .agent/reports/demo-seed-safety.review.md

REQUEST_CHANGES 2d1b209

## 檢查了什麼

- `gh pr diff 330`（Makefile、tools/demo-seed/seed.py、verify.py），對照派工單 demo-seed-safety、`docs/design/landing.md` 做法 #11 與派工順序、worker 回報、qa 證據
- 範圍：只改 `tools/demo-seed/` 與 Makefile；Makefile 另改了 `help` 的 demo-seed 說明一行（不在「demo-seed、demo-verify 兩段」內，但只是該目標的說明，不要求改回）
- seed.py：`init_env()` 移出模組層、`if __name__ == "__main__"` 防護，import 不讀環境變數、不打 API（符合 #311）；預設 `users` 濾掉 ADMIN，`ensure_user`（含 409 後 PATCH 重新啟用）不會碰 demo-admin；`main_without_admin` 只用 editor session，不建 admin Session（符合 #156 L-3）；`--with-admin` 走原流程。沒有寫死的 secret、port，金鑰不印出
- Makefile：`$(if $(WITH_ADMIN),--with-admin,)` 展開正確（qa `make -n` 已證）；recipe 只用 ASCII
- 安全：沒有新的輸入面；既有 demo-admin 不會被預設模式停用，屬既有資料，uat 注意即可（qa 已列）

## 要改的

1. `tools/demo-seed/verify.py:120-160`（第 3 節，以及第 4、5 節依賴旅程上線的檢查）— 驗收條件「verify.py 與新行為一致」沒達成：預設 `make demo-seed` 刻意不送客戶與事件，但預設 `make demo-verify`（不帶旗標）照跑第 3 節，結果不是固定失敗（「newest batch has a customer with 2 enrollments」FAIL，提示還叫人「run make demo-seed first」），就是庫裡有舊的完整批次時拿舊資料驗過，兩種都誤導。要怎麼改：沒有 `--with-admin` 時跳過需要完整示範的檢查（第 3 節整段、第 4 節 `status=ACTIVE` 過濾若依賴已核准旅程也一併），印一行說明「完整旅程／軌跡檢查需 make demo-seed WITH_ADMIN=1 與 make demo-verify WITH_ADMIN=1」；可以改成檢查預設模式的新行為（例：最新批次的 demo 旅程 `review_status` 為待審、demo-admin 未被重新啟用則略過不驗），讓「預設 seed＋預設 verify」能全過
2. `tools/demo-seed/verify.py:8` — docstring 說 admin key 檢查只在 `--with-admin` 跑，但 `verify.py:117-118` 的 `admin key GET /users` 不受旗標限制（這是對的：管理金鑰不是示範帳號）。要怎麼改：docstring 改成「admin 示範帳號的登入與權限矩陣欄只在 --with-admin 跑」，並寫明第 1 點改完後各模式驗哪些
3. `tools/demo-seed/seed.py:9`（docstring「fixed password for the three demo accounts」）— 預設只有兩個帳號。要怎麼改：改成「the demo accounts (two by default, three with --with-admin)」

## 不列為問題

- 真後端實跑（有無 WITH_ADMIN=1）未做：派工單允許，交 uat 實跑
- worker 回報本機 make check 的 AuthControllerTest error：沒動 api/，以 PR CI 為準

## 追加 2026-12-12

### .agent/reports/drafts/demo-seed-safety-note.md

### manager：CI 抓到受影響的既有驗收測試

PR #330 CI（run 49003109776，Check job 150779657304）失敗：`web/tests/acceptance/integration/journey-builder-integration/demo-seed.test.ts:216`「旅程都走草稿：editor 建草稿與送審、另一位 admin 核准」斷言 `Demo short wait (15s) 應已核准上線`。原因：本單把 `make demo-seed` 預設改為不建 ADMIN、不核准旅程（設計做法 #11），這個既有測試仍照舊行為跑預設模式。設計「受影響的既有驗收測試」漏列這一檔。

- **驗收測試**：`web/tests/acceptance/integration/journey-builder-integration/demo-seed.test.ts`
- qa「A」：依新行為改寫——需要核准上線的情境改用 `--with-admin`（Makefile `WITH_ADMIN=1`）跑 seed；另加一個預設模式的斷言：不建立／不重新啟用 ADMIN、不核准旅程。其餘斷言不變。改完跑 `npm test -w web` 這一檔與 `npm run lint -w web`
- worker：若 seed.py 的參數介面讓測試無法傳 `--with-admin`，回報；否則程式不用改，補交件
