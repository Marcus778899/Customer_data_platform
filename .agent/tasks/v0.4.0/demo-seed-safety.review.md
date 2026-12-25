APPROVE 3813424

## 檢查了什麼（第 3 輪）

- `gh pr diff 330`、`git diff 13aaabe..3813424`（上一輪 APPROVE 之後）：`web/tests/acceptance/integration/journey-builder-integration/demo-seed.test.ts`（qa lock 34ed81d）與 `tools/demo-seed/seed.py` docstring 一行（3813424）；`34ed81d..3813424` 只動 seed.py，測試與 lock 一致
- 對照派工單 demo-seed-safety（含檔尾追加的 manager 說明）、`docs/design/landing.md` 做法 #11、worker 回報、qa 證據（PASS 3813424）
- 實跑（worktree）：`npm test -w web -- demo-seed` → Test Files 1 passed, Tests 9 passed；`gh pr checks 330` → Changes、Check、Security 全 pass

## 改寫的測試對照做法 #11

| 做法 #11 | 測試 | 判定 |
|---|---|---|
| `WITH_ADMIN=1`（傳 `--with-admin`）才建 ADMIN、走完整示範 | 原有 describe 改為 `runSeed(..., ['--with-admin'], ...)`，舊斷言（草稿→editor 送審→另一位 admin 核准、場景一、迴圈、不印金鑰）不變 | 符合；跟 Makefile `$(if $(WITH_ADMIN),--with-admin,)` 一致 |
| 預設不建 ADMIN | 新 describe：`fake.users` 沒有 ADMIN；log 裡沒有 actor 為 `demo-admin@` 或 body 含 `demo-admin` 的請求 | 符合 |
| 預設不重新啟用 ADMIN | 重新啟用路徑（`ensure_user` 409 → PATCH）一定先送含 `demo-admin@example.com` 的 POST，上面的 log 斷言會抓到 | 符合（假後端沒預放既有 demo-admin，但 PATCH 前必經 POST，不影響判定） |
| 預設旅程只送審、不核准 | 每份草稿有 reviewId、送審者 EDITOR、未上線；沒有 `/approve`、沒有管理金鑰 `POST /api/v1/journeys` | 符合 |
| 預設不送客戶與事件（seed docstring 與 `main_without_admin`） | 沒有 `/api/v1/events`、`PUT /api/v1/profiles/` | 符合 |
| seed 預設自行結束 | `stopWhen=() => false`、斷言 `killed=false`、exitCode 0 | 符合 |

- 抽出的 `runSeed` 只是把原本 beforeAll 的流程參數化，輪詢上限、kill 條件與原本相同
- 沒有放寬既有斷言，也沒有 skip／only

## 不列為問題

- seed.py docstring 只改用法字樣，無功能變動
- 真後端實跑（帶與不帶 WITH_ADMIN=1）照派工單交 uat
