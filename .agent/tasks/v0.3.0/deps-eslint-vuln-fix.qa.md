PASS 8d124cc

# QA deps-eslint-vuln-fix（PR #320）

## 驗收條件
1. 版本：在工作目錄執行 `npm ci`（found 0 vulnerabilities）。`npm ls minimatch cross-spawn` 的輸出：
   - eslint@10.17.0 -> cross-spawn@7.1.2（>= 7.1.1）
   - minimatch@11.0.12（>= 11.0.8），config-array 與 typescript-estree 都是 deduped
2. osv-scanner：本機沒有（`osv-scanner not found`）。`gh pr checks 320` 的 Security job 為 pass（53s）、Changes 為 pass。Check job 在驗證當下還是 pending。
3. `npm run lint -w web`：eslint 與 tsc 都沒有輸出錯誤。`npm test -w web`：Test Files 107 passed，Tests 1189 passed。
4. 回報有說明版本與 overrides：
   - `git diff` 只動 `package.json` 的 overrides（minimatch `^11.0.1` 改成 `^11.0.8`）和 `package-lock.json`。
   - `web/src`、`web/tests`、`.github`、`osv-scanner.toml` 都沒有改動，符合禁區。
   - overrides 保留的原因：eslint 與 typescript-eslint 需要 minimatch ^10，拿掉可能解析回舊版。這個說法可接受。

## 偶發失敗的判斷
`tests/acceptance/trace-plain-rewrite/advanced-states.test.tsx`「深層連結 401 → 登入 → 回原軌跡頁」的結果：
- 工作目錄單檔重跑 3 次，1 次通過，2 次失敗。
- develop 主目錄單檔重跑 3 次，2 次通過，1 次失敗。
- develop 上也會失敗，這張單沒有動 `web/src` 或 `web/tests`，所以與本單無關。backlog #283 的標題就是這個測試，狀態 OPEN。
- 完整的 `npm test -w web` 這次全過（1189）。

結論：不列為 FAIL。

## 建議
- 這個 flake 在本機單檔跑時失敗率偏高（約 1/3 到 2/3），建議 #283 提高優先級。
- `package-lock.json` 是整份重生成，差異很大（約 1000 行），能升的相依都升到了最新。合併時留意。
