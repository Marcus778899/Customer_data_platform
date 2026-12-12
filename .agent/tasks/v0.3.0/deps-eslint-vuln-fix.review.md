APPROVE 8d124cc

# Review deps-eslint-vuln-fix（PR #320）

## 檢查範圍
- 變更檔案：`package.json`、`package-lock.json`。兩個都在負責檔案內，`web/package.json` 沒有改。禁區（`web/src`、`web/tests`、`.github`、Makefile、`osv-scanner.toml`、`.gitleaks.toml`、`api/`）都沒有動到，也沒有用忽略規則讓掃描通過。
- `package.json`：只把 `overrides.minimatch` 從 `^11.0.1` 改成 `^11.0.8`，符合「只限 overrides」。保留 overrides 的理由寫在回報 open_questions：eslint／typescript-eslint 要求 minimatch ^10，拿掉後會解析到 10.x，無法確認是否含修正。這個理由可以接受，也符合驗收條件 4 的「不能就寫原因」。
- lock 檔解析版本：`node_modules/minimatch` 11.0.12（≥ 11.0.8），`node_modules/cross-spawn` 7.1.2（≥ 7.1.1）。lock 裡沒有其他巢狀副本。

## lock 重生成的稽核
lock 是整份重生成，我用腳本比對 develop 與 HEAD 的 `packages`：
- 每個條目都來自 `https://registry.npmjs.org/` 而且都有 integrity。只有 `web` workspace 例外，這是正常的。lockfileVersion 維持 3，root 條目沒有變。
- 新增 2 個套件，移除 2 個：
  - 新增 `napi-windows-process-start-time` 0.1.0：vite 的 optionalDependency，只在 win32 安裝，維護者是 Vite core 的 sapphi-red，屬於 dev 相依。
  - 新增 `@rolldown/binding-wasm32-wasi`：rolldown 的 optional 套件。
  - 移除 `esrecurse` 與 `@types/esrecurse`：上游已經不再依賴。
- 有 install script 的套件只有原本就有的 `fsevents`，沒有新增。
- 會進產品的 runtime 相依只有 patch 升版：`d3-*`（@xyflow/system 帶進來）、`csstype`、`@types/react`、`@types/d3-selection`。查了 d3 這批 2026-11 的 patch 版：發佈者是 GitHub Actions，帶 SLSA provenance，維護者仍是 mbostock／recifs，也沒有 install script。沒有看到供應鏈異常。
- 主版號升級只出現在 dev 相依：`entities` 8→9（parse5 要求 ^9.0.0）、`@vitest/istanbul-lib-*` 1→2（@vitest/coverage-v8 要求 ^2.1.1）。兩者都符合上游宣告的範圍。

## 驗證
- qa（PASS 8d124cc）在工作目錄跑了 `npm ci`、`npm ls`、`npm run lint -w web`、`npm test -w web`（1189 個測試全過）。
- 本機沒有 osv-scanner。PR 的 CI Security job 是 pass，符合驗收條件 2 的替代標準。CI 的 Check job 在 review 當下還是 pending，合併時由 `ae pr merge` 的 CI 閘門把關。
- `advanced-states.test.tsx` 的 flake 在 develop 上也重現得到，已有 backlog #283，與本單無關。

## 非阻擋備註
- lock 重生成順帶把 runtime 的 d3 等相依升了 patch 版，超出「只修兩個漏洞」的最小範圍。不過都在 semver 範圍內、測試全過，所以接受。uat 驗畫布（React Flow 的拖拉與縮放）時可以順便留意。

甲方決策：無（相依由團隊安排，見 D-009；不涉及決策分級四類）
