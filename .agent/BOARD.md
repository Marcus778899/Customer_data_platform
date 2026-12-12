# 布告欄

<!-- 只記關鍵事項，上限 80 行；只有 manager 透過 scripts/board.py 修改 -->

> 上一階段：`.agent/tasks/v0.2.0.md`（派工單在 `.agent/tasks/v0.2.0/`）

## 目標與範圍

- 本輪：v0.3.0 旅程生命週期與審核、畫布、分支節點、G1／G3、分支軌跡與節點統計；遮罩內建預設（#184）、uat 產物移出版控（#190）、資安 #152 #153、UX 小問題（#144～#150、#178～#180、#187、#188）；發版前修 dev 相依漏洞 minimatch、cross-spawn（D-095）
- 不做：A/B 成效分析（#157）、其他技術債（#140、#160、#173 等）、收件區（v0.4.0）、名單出口（v0.5.0）
- 驗收條件：
  - 以畫布建出縮減版場景一（D-046）並實際跑通
  - 送審後由另一位管理員核准上線；不可核准自己送的；退回附原因、改草稿可再送審；送審中草稿鎖定
  - v1 有客戶等待中時核准 v2，v1 的客戶照 v1 走完
  - 同一個 cart_id 送 5 次只建 1 筆旅程進度
  - 停止旅程立即生效，未送出的訊息不發出
  - 圖形軌跡正確顯示分支與迴圈，旅程頁看得到各節點人數
  - 新環境不做額外設定時，姓名明文、email 與手機遮罩
  - uat 產生的 log／yml 不再進版控，截圖保留
  - 佔位值或過短的金鑰後端拒絕啟動；未登入者無法以大量登入請求鎖住他人帳號
  - 列入範圍的 UX 小問題全部修好並關閉
  - 相依漏洞掃描（osv-scanner）無已知漏洞，發版 PR 的 Security job 綠燈

## 已定案決策（細節見 docs/decisions.md；要改先問甲方）

| 日期 | 編號 | 版本 | 決策 |
|---|---|---|---|
| 2026-10-17 | D-001 | v0.1.0 | 依甲方骨幹計劃書發想，團隊需審視其架構誤解 |
| 2026-10-17 | D-002 | v0.1.0 | 後端 Java Spring Boot、前端 React |
| 2026-10-17 | D-003 | v0.1.0 | 語言框架版本與版號由團隊決定 |
| 2026-10-17 | D-004 | v0.1.0 | 本輪範圍為 v0.1.0 |
| 2026-10-17 | D-005 | v0.1.0 | v0.1.0 含唯讀 Enrollment 軌跡查詢頁 |
| 2026-10-17 | D-006 | v0.1.0 | 背景任務佇列採 RabbitMQ（經 outbox、長等待不用 MQ） |
| 2026-10-17 | D-007 | v0.1.0 | Java 17，2027-06 前升級到 25 |
| 2026-10-17 | D-008 | v0.1.0 | spec 進 docs/spec/，LICENSE 保留所有權利 |
| 2026-10-17 | D-009 | v0.1.0 | 相依套件由團隊安排 |
| 2026-10-17 | D-010 | v0.1.0 | LICENSE 沿用 ../CDP/LICENSE，著作權人 Marcus Lin |
| 2026-10-17 | D-011 | v0.1.0 | Windows 開啟開發人員模式以建 symlink |
| 2026-10-17 | D-012 | v0.1.0 | .claude/agent-memory/ 加進 .gitignore |
| 2026-10-17 | D-013 | v0.1.0 | v0.1.0 API 與軌跡頁要認證（方式由 architect 提） |
| 2026-10-17 | D-014 | v0.1.0 | 軌跡頁個資要遮罩 |
| 2026-10-17 | D-015 | v0.1.0 | 查詢：客戶 ID／Enrollment ID＋狀態篩選 |
| 2026-10-17 | D-016 | v0.1.0 | 時間用瀏覽器本地時區，可看 UTC |
| 2026-10-17 | D-017 | v0.1.0 | 中性藍灰配色、中性書面語 |
| 2026-10-17 | D-018 | v0.1.0 | 旅程編輯畫布提前到 v0.2.0 |
| 2026-10-17 | D-019 | v0.1.0 | 事件攝取 API 用單一 Bearer 金鑰 |
| 2026-10-17 | D-020 | v0.1.0 | 客服帳號用 .env 一組共用帳密 |
| 2026-10-17 | D-021 | v0.1.0 | 遮罩採白名單 |
| 2026-10-17 | D-022 | v0.1.0 | 實作一次一到兩張，先 BE-01＋FE-01 |
| 2026-10-18 | D-023 | v0.1.0 | v0.1.0 不限請求大小，列為以後優化 |
| 2026-10-18 | D-024 | v0.1.0 | 事件派發重試 N 次後放棄並記錄 |
| 2026-10-18 | D-025 | v0.1.0 | FIX-02～04 都在 v0.1.0 做 |
| 2026-10-18 | D-026 | v0.1.0 | 多旅程部分失敗：成功的保留 |
| 2026-10-18 | D-027 | v0.1.0 | 重試設定採團隊建議值 |
| 2026-10-18 | D-028 | v0.1.0 | F-2、F-3 納入 v0.1.0；F-8 維持一筆列表 |
| 2026-10-18 | D-031 | v0.1.0 | v0.1.0 加 make demo-seed 示範資料（D-029、D-030 見 decisions.md） |
| 2026-10-18 | D-029 | v0.1.0 | make 只支援 Git Bash／Linux |
| 2026-10-18 | D-030 | v0.1.0 | 軌跡頁維持精確查詢，導覽列與瀏覽清單 v0.2.0 |
| 2026-10-18 | D-032 | v0.1.0 | v0.1.0 照現狀發版，UX 回饋進 v0.2.0 |
| 2026-10-18 | D-033 | v0.2.0 | v0.2.0 納入外框分頁、圖形軌跡、客戶搜尋、租戶登入 |
| 2026-10-18 | D-034 | v0.2.0 | 受眾分頁 v0.2.0 先佔位，v0.4.0 實作 |
| 2026-10-18 | D-035 | v0.2.0 | 發版後 board.py 快照到 tasks/job_history 再移除 done |
| 2026-10-18 | D-036 | v0.2.0 | 外部 review 修正（relay、執行緒、小交易）併入 v0.2.0（#72） |
| 2026-10-18 | D-037 | v0.2.0 | 不引入 CDC，維持輪詢 |
| 2026-10-18 | D-038 | v0.2.0 | v0.2.0 不設流量目標，先壓測 |
| 2026-10-19 | D-039 | v0.2.0 | 版本封存進 git，不再 ignore |
| 2026-10-19 | D-040 | v0.2.0 | 已發版派工單歸檔到 tasks/<版本>/，含版本代稱快照 |
| 2026-10-19 | D-051 | v0.2.0 | 代管、每家客戶一套單一租戶環境，主打資料整合 |
| 2026-10-19 | D-052 | v0.2.0 | 資料來源串接延後；整合以 PostgreSQL 解耦（含 ETL） |
| 2026-10-19 | D-053 | v0.2.0 | 委外客戶先當資料中樞，名單推給第三方平台發送 |
| 2026-10-19 | D-045 | v0.2.0 | 登入限速併入第一版 |
| 2026-10-19 | D-046 | v0.2.0 | 第二版驗收用縮減版場景一 |
| 2026-10-19 | D-047 | v0.2.0 | relay 新調校設定採團隊建議值 |
| 2026-10-19 | D-048 | v0.2.0 | 客戶搜尋完全比對，單筆直進客戶頁 |
| 2026-10-19 | D-049 | v0.2.0 | 產品暫名「客戶旅程平台」，導覽：旅程、客戶、受眾 |
| 2026-10-19 | D-050 | v0.2.0 | 旅程列表不顯示人數；迴圈不限圈數、畫布提醒 |
| 2026-10-19 | D-054 | v0.2.0 | 布告欄取消行數上限，決策依版本區分 |
| 2026-10-19 | D-055 | v0.2.0 | v0.2.0 拆版：畫布、分支、旅程審核移到 v0.3.0 |
| 2026-10-19 | D-056 | v0.2.0 | 檢視者／編輯者／管理員；旅程發佈須管理員審核（v0.3.0） |
| 2026-10-19 | D-057 | v0.2.0 | 首位管理員由團隊建立，之後走 API，第一版無使用者管理畫面 |
| 2026-10-19 | D-058 | v0.2.0 | 資料整合採收件區（landing），外部不直接寫核心表 |
| 2026-10-19 | D-059 | v0.2.0 | 收件區 v0.4.0、名單出口 v0.5.0、LINE 推送 v0.6.0 |
| 2026-10-19 | D-060 | v0.2.0 | 旅程審核：不可核准自己送的；每次發佈都審，停止不審留紀錄 |
| 2026-10-19 | D-061 | v0.2.0 | 管理金鑰建立旅程預設免審（留紀錄），各環境可用 .env 關閉 |
| 2026-10-19 | D-062 | v0.2.0 | v0.2.0 加唯讀旅程頁（標頭、版本切換、節點圖），併進 FE-03＋QA-05a |
| 2026-10-19 | D-063 | v0.2.0 | v0.2.0 從 schema 移除 tenant_id，廢除 CDP_TENANT_ID |
| 2026-10-19 | D-064 | v0.2.0 | CDP_TENANT_ID 暫留 .env，REFACTOR-01 合併後再刪 |
| 2026-10-19 | D-065 | v0.2.0 | 保留範本更新，補回編碼修正與決策版本欄 |
| 2026-10-21 | D-066 | v0.2.0 | 合併後本機清理可續做（chore merge-cleanup-resume），舊 worktree 資料夾一起清 |
| 2026-10-21 | D-067 | v0.2.0 | 流程檔案只由甲方經範本更新修改，作廢 merge-cleanup-resume |
| 2026-10-21 | D-068 | v0.2.0 | 前端第二批等範本修正（續做清理）後再開 |
| 2026-10-22 | D-069 | v0.2.0 | 前端瀏覽器實測移到階段收尾的 uat，qa 以自動測試為準 |
| 2026-10-23 | D-070 | v0.2.0 | React Flow 署名連結保留，不訂閱 |
| 2026-10-23 | D-071 | v0.2.0 | 管理員重設密碼強制登出該使用者所有 session，併進下一張後端單 |
| 2026-10-24 | D-072 | v0.2.0 | profile-store-api 作廢，用正確驗收範圍重開 |
| 2026-10-30 | D-073 | v0.2.0 | profile-search-api 先 sync 再追加 review 結果 |
| 2026-10-30 | D-074 | v0.2.0 | 依賴漏洞破例開單升版（deps-security-upgrade） |
| 2026-10-30 | D-075 | v0.2.0 | develop 只改文件的 push 跳過測試，資安掃描照跑 |
| 2026-10-30 | D-076 | v0.2.0 | lock 後程式不用改：backend 補空 commit 交件 |
| 2026-10-31 | D-077 | v0.2.0 | v0.2.0 修正大量同時到期的推進效能 |
| 2026-10-31 | D-078 | v0.2.0 | 派發與送達吞吐調校不納入 v0.2.0（backlog） |
| 2026-11-01 | D-079 | v0.2.0 | 畫面上 Enrollment 稱「旅程進度」 |
| 2026-11-01 | D-080 | v0.2.0 | 主要畫面不顯示 ID，收進「進階資訊」 |
| 2026-11-01 | D-081 | v0.2.0 | 軌跡頁完整白話改版（方案 A），v0.2.0 完成 |
| 2026-11-01 | D-082 | v0.2.0 | 客戶姓名（name）不遮罩，.env 的 CDP_TRACE_PLAIN_KEYS 加 name |
| 2026-11-07 | D-083 | v0.3.0 | 遮罩內建姓名明文，.env 選填可取代（- 全遮） |
| 2026-11-07 | D-084 | v0.3.0 | 登入限速改 email＋來源 IP，加 IP 總量與全域併發上限 |
| 2026-11-07 | D-085 | v0.3.0 | 場景一保留金額 > 500 篩選，v0.3.0 支援 event_filter |
| 2026-11-08 | D-086 | v0.3.0 | ux-fix-customer-list 作廢，#144 等五項重開 full 單 ux-fix-customer-pages |
| 2026-11-12 | D-087 | v0.3.0 | 「等事件」節點也能設事件篩選（擴及 WaitForEventNode） |
| 2026-11-17 | D-088 | v0.3.0 | ux-polish-web 派工單誤判行由甲方手動刪除，續做 |
| 2026-11-17 | D-089 | v0.3.0 | picomatch 漏洞先忽略單條（附到期日）；發版前須升修正版並移除忽略，否則延後發版 |
| 2026-11-18 | D-090 | v0.3.0 | 核可 stop-cancel-design：取消訊息留 CANCELLED 紀錄＋取消原因（V10），不回填 |
| 2026-11-18 | D-091 | v0.3.0 | CDP_TRUSTED_PROXIES 改必填（直連填 -）、IPv6 以 /64 計數，v0.3.0 修（修改 D-084） |
| 2026-11-18 | D-092 | v0.3.0 | picomatch 不卡 v0.3.0 發版，忽略延到 2027-03-18，#240 追蹤（修改 D-089） |
| 2026-11-18 | D-093 | v0.3.0 | picomatch advisory 已撤回：刪忽略條目、#240 結案（D-089／D-092 結案） |
| 2026-12-12 | D-094 | v0.3.0 | develop push 不跑 CI，由 PR 與發版 PR 把關（修改 D-075） |
| 2026-12-12 | D-095 | v0.3.0 | 發版前修 dev 相依漏洞 minimatch、cross-spawn，重下 v0.3.0 範圍 |

## 任務狀態

| 任務 | 負責 | 狀態 | 嘗試 | 驗收證據 |
|---|---|---|---|---|
| journey-builder-design | architect | done | 0 | PR #194 |
| journey-builder-ui | designer | done | 1 | PR #193 |
| journey-lifecycle-api | backend | done | 0 | 作廢，範圍由 journey-lifecycle-service PR #208 交付 |
| ux-fix-customer-list | frontend | done | 1 | 作廢（D-086），由 ux-fix-customer-pages PR #206 取代 |
| journey-lifecycle-service | backend | done | 1 | PR #208 |
| journey-node-stats-api | backend | done | 0 | PR #201 |
| ux-fix-login-trace | frontend | done | 0 | PR #203 |
| ux-fix-customer-pages | frontend | done | 0 | PR #206 |
| coverage-gate-setup | architect | done | 0 | PR #213 |
| journey-contract-fix | architect | done | 0 | PR #214 |
| security-hardening-api | backend | done | 1 | PR #219 |
| journey-canvas-ui | frontend | done | 1 | PR #216 |
| event-filter-ui | designer | done | 0 | PR #217 |
| web-test-flake-fix | frontend | done | 0 | PR #220 |
| journey-review-ui | frontend | done | 0 | PR #225 |
| journey-branch-engine | backend | done | 0 | PR #234 |
| masking-default-api | backend | done | 1 | PR #224 |
| event-filter-canvas-ui | frontend | done | 0 | PR #229 |
| journey-draft-review-scope-api | backend | done | 0 | PR #231 |
| trace-branch-ui | frontend | done | 0 | PR #232 |
| ux-polish-web | frontend | done | 0 | PR #237 |
| enrollment-reentry-engine | backend | done | 1 | PR #236 |
| deps-picomatch-fix | architect | done | 0 | 作廢（D-093 advisory 撤回），忽略條目由 PR #279 移除 |
| osv-ignore-picomatch | architect | done | 0 | PR #242 |
| journey-builder-integration | frontend | done | 0 | PR #244 |
| canvas-layout-fix | frontend | done | 0 | PR #248 |
| canvas-fit-fix | frontend | done | 0 | PR #255 |
| trace-cancelled-fix | frontend | done | 0 | PR #257 |
| stop-cancel-design | architect | done | 0 | PR #254 |
| stop-cancel-record-api | backend | done | 0 | PR #260 |
| advanced-states-flake-fix | frontend | done | 0 | PR #261 |
| canvas-zoom-filter-ui | designer | done | 0 | PR #265 |
| canvas-zoom-filter-fix | frontend | done | 0 | PR #267 |
| login-proxy-design | architect | done | 0 | PR #275 |
| osv-ignore-extend | architect | done | 0 | PR #274 |
| canvas-interaction-ui | designer | done | 1 | PR #282 |
| osv-ignore-remove | architect | done | 0 | PR #279 |
| journey-delete-design | architect | done | 0 | PR #284 |
| login-proxy-api | backend | done | 0 | PR #285 |
| node-card-unify | frontend | done | 1 | PR #289 |
| journey-delete-api | backend | done | 0 | PR #288 |
| canvas-connect-drag | frontend | done | 1 | PR #291 |
| condition-compare-ux | frontend | done | 2 | PR #293 |
| journey-header-save-delete | frontend | done | 0 | PR #295 |
| canvas-ui-ratify | designer | done | 0 | PR #304 |
| login-proxy-doc-align | architect | done | 0 | PR #305 |
| canvas-uat-fix | frontend | done | 0 | PR #302 |
| canvas-add-reveal-fix | frontend | done | 0 | PR #308 |
| deps-eslint-vuln-fix | frontend | done | 0 | PR #320 |

## 卡住／待甲方決定

- CI 後續優化（forkCount 1／2／3 比較、ci-speedup.md 補實測值）甲方同意暫緩；v0.2.0 批 5：relay-perf-test、demo-seed-integration
- 甲方新需求：非工程人員的成效分析與 A/B 測試，已開 issue #157，待甲方有空時討論範圍與版本
- event_filter 畫布 UI：designer event-filter-ui（#215）補規格，實作排進後續前端單
- 注意：多個 agent 同時跑 Docker 驗收會讓 Testcontainers 連線逾時（contract-fix qa 誤判 FAIL）；之後同時跑 Docker 的單不超過 2 張，或以 PR CI 為準
- 待辦（designer 追認，併入下一張 designer 單）：事件篩選欄位下拉用原生 select（規格寫 role=listbox）、未填完不即時標紅；uat 要目視：等事件節點卡「條件」不截、375 畫布不切節點卡、1440 × 不掉行
- 注意：前端 qa「A」交件前要跑 npm run lint -w web（eslint＋tsc），連兩張單（event-filter-canvas-ui、trace-branch-ui）因測試檔 lint／型別錯誤多走一次仲裁
- 定案（architect，不需 D-編號）：integration 的 demo-seed 改走草稿→editor 送審→admin 核准，不放寬 §3.1；注意 session cookie 帶 Secure，Python 要手動帶 Cookie 與 XSRF-TOKEN
- uat 注意：make demo-seed 尚未對真後端實跑，uat 要實跑；場景一篩選用 properties.amount，seed 示範事件帶 cart_total（目前不影響）
- uat F-12：本機從 loopback 連線時 X-Forwarded-For 被採信、可繞過登入限速；符合 auth.md §3（未設 CDP_TRUSTED_PROXIES = 私有網段＋loopback 皆信任），但部署在私有網段時可被偽造。發版前資安審查要判定預設值是否要收緊
- uat 第三輪（canvas-layout-fix 合併後）：目視 F-3／F-16 畫布縮放與小地圖、等事件節點卡條件不截斷；逐項核對 UX #144 #145 #147 #180 #187 #188；停止時已排入 outbox 的訊息
- 注意：CI 的 osv-scanner 偶發 Maven 中央庫 429（非漏洞），重跑 failed job 即可；若頻繁再開單加快取
- 注意：manager 執行 ae task／ae pr 不要加關閉 sandbox 參數（單獨一行即自動在 sandbox 外），否則每次都跳權限確認給甲方
- 甲方驗收回饋記在 #276（畫布拖拉／拉線互動待 designer 評估、旅程頁節點字裁切、條件面板比較欄窄與怎麼測）；甲方回饋完再分級排單
- 注意（journey-delete-design）：journey 改軟刪除（deleted_at），之後任何讀 journey 表的新查詢都要加 deleted_at IS NULL
- 2026-11-22 已關 v0.3.0 修好的 issue：#144～#150、#152、#153、#178～#180、#184、#187、#188、#240（uat 重測若重現再重開）
- 注意：規格改到連線接點或卡片尺寸時，開單要一起列出驗收測試裡檢查接點位置的 helper（例 node-card-unify/helpers.tsx anchorMismatches），否則 worker 撞舊斷言要多走仲裁；前端 worker 交件前跑完整 npm test -w web（含 tests/unit）
- 下一張 designer 單順手清：tokens.css 的 --node-width／--node-height 已無程式使用（node-card-unify review）
- 後續單備註（canvas-connect-drag review）：condition-compare-ux 不動 NodePanel「下一步」的 data-port／focusPort；journey-header-save-delete 保留 useDraftEditor.edit 的 keepLayout、「還有 N 個出口沒接」搬到新標頭、Delete／Esc 全域處理要排除 alertdialog；下一張 designer 單追認：選填出口有圓點但不算未接、往左回頭線改自繪圓角折線、清 tokens.css 的 --node-width／--node-height；backlog：整張卡可拖（要改測試 setup）
- 注意：前端 qa「A」的樣式測試要驗斷點下的顯示／隱藏，不只寬度；worker 改了 CSS 要重新截圖
- journey-header-save-delete 開單時寫進背景：alertdialog 排除目前只加在 Esc 處理，Delete 鍵也要補（canvas-connect-drag qa 第 3 輪）
- 下一張 designer 單追認（canvas-connect-drag review 2）：1024 節點庫圖示軌留名稱（圖示在上名稱在下），uat 目視「A/B 分流」等名稱是否超寬
- 下一張 designer 單追認（condition-compare-ux）：條件節點只有 behavior／segment 葉節點時顯示停用的「欄位」下拉＋移除鈕（原本整頁崩潰），文案與外觀待確認
- 注意：前端測試閘門用 npm test -w web（讀 web/vite.config.ts 的 testTimeout 20000），不要用根目錄 npx vitest run（預設 5000ms 會整批逾時誤判）
- 下一張 designer 單追認（condition-compare-ux 第 2 輪）：試算的「這個條件沒有客戶能符合（條件互相矛盾）」「每位客戶都會符合」與 NOT 子條件數不對的說明文字
- 注意：搜尋式／推算式邏輯（例：試算範例客戶）的單元測試要涵蓋每個判斷區間（常數之間、邊界、多值避開、組合），不只 review 舉的例子；qa 驗證時也要自己補幾個區間案例
- 工具誤判（2026-11-22）：ae pr open journey-header-save-delete 擋「驗收測試跟鎖定時（commit 01ae4b4）不一樣」，但 git diff 01ae4b4..HEAD 在 web/tests/acceptance/ 無變動；只有 manager 追加段「受影響的既有驗收測試」裡點名由 worker 改的單元測試（web/tests/unit/canvas/review-fixes.test.tsx、web/tests/unit/review/model.test.ts）有改。疑似該段標題下的路徑都被算進 lock。處理：派 qa 確認後重新 lock；之後追加時單元測試不要寫在「驗收測試」標題段
- 下一張 designer 單追認（journey-header-save-delete）：「這個旅程已被刪除」提示條、刪除失敗在原對話框內顯示錯誤、requestFailed 提示條（驗證沒有完成／載入最新草稿失敗）、儲存中離開對話框；backlog #296 瀏覽器上一頁不攔
- 注意：Windows 本機 core.autocrlf=true，沒有 eol 屬性的檔在 worktree 是 CRLF；測試用 regex 切檔案內容時要容許 \r?\n（CI 是 Linux LF，不會抓到）
- 注意：多個 agent 共用 Playwright 瀏覽器會互相干擾（designer 導頁觸發 uat 頁的 beforeunload）；同時派 uat／designer／frontend 實測時錯開，或請它們用各自的 headless 瀏覽器
- canvas-ui-ratify 完成（496d525，8 項追認）：本機 make check 卡 CRLF，canvas-uat-fix 合併後 sync、重跑驗證再 ae pr open → qa → 視覺評審 → architect review。要改的 2 項（1024 圖示軌 72px、儲存中離開對話框，含 #297）已併入 canvas-uat-fix 第 2 輪
- v0.3.0 收尾：canvas-add-reveal-fix（F-54、F-59）worker 實作中、canvas-ui-ratify（PR #304）第 2 輪視覺評審中，兩者 17:10 用量重置後 SendMessage 接續；修完 uat 小範圍重測 F-54／F-59＋未測（不可核准自己送的：uat-admin2 登入失敗待查、儲存中離開、各頁版面腳本）；之後 security 確認 PR #302 起的程式變動、甲方驗收；backlog #296 #301 #303 #307
- 2026-11-22 canvas-ui-ratify 已合併（PR #304）；canvas-add-reveal-fix PR #308 qa 驗證中。下一張 designer 單或 backlog：768 試算卡欄位窄（「客／戶」斷行）、第 7 區對話框標題孤字（text-wrap: balance 只加在第 8 區）、§6 措辭可合併。uat 目視：375 軌跡頁無水平捲動、1440／1280 面板開著連續新增節點露出且出口點點得到
- 2026-11-22 uat 第十輪：F-54、F-59 PASS（F-44 結案），blocker 0、major 0；minor F-60 #309、F-61 #310，seed.py 缺 __main__ #311 進 backlog。uat 第十一輪補測（不可核准自己送的畫面、各頁版面）與 security 發版前審查並行中
- 2026-11-22 uat 第十一輪：驗收條件 2 畫面 PASS，blocker 0、major 0，minor F-62～F-66 進 backlog（#312～#316）；security v0.3.0 PASS（審 6176d44）；README 已更新。等甲方驗收（docs/uat/v0.3.0.md 各輪甲方驗收清單＋ae release designs 的 canvas-ui-ratify 自行決定表），甲方寫「甲方驗收：PASS」後 ae release open v0.3.0
- 2026-12-08 甲方驗收進行中：uat 重整 docs/uat/v0.3.0.md 的 11 輪甲方驗收清單為最上方單一合併版；甲方已勾第一、三輪部分項目（未提交，須保留）；甲方回饋統一收齊後再分級排修正
- 2026-12-12 甲方驗收完成：docs/uat/v0.3.0.md 合併版 26 項全勾、甲方驗收：PASS；ae release open v0.3.0
- 2026-12-12 ae release open v0.3.0 被擋：資安審查（6176d44）後有範本升級與 CI 變更，已派 security 重審到最新 develop；同時進行 v0.4.0 第一輪需求盤問（收件區，DESIGN-04）
- 工具誤判（2026-12-12 security 重審）：guard_bash.py 把 security 用 Bash 讀 agent-engineering 原始碼判成執行流程指令而擋下；guard_paths.py 擋 security 寫 scratchpad 暫存檔。已改用 Read 完成，請流程維護者檢查
- 2026-12-12 ae release open v0.3.0 失敗：gh 目前登入帳號 marcuslin-starco 不是 repo（Marcus778899）協作者，待甲方切換 gh 帳號後重下；uat 標題已修、資安重審 PASS（a881f31），L-3 開 #317
- 2026-12-12 發版 PR #318 待 CI；dev 相依漏洞（minimatch、cross-spawn）會讓 Security 紅，修正單 deps-eslint-vuln-fix 開單被擋（範圍無甲方確認紀錄），待甲方決定 D-095

## 注意事項（踩過的坑）

- （無）
