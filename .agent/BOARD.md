# 布告欄

<!-- 只記關鍵事項，上限 80 行；只有 manager 透過 scripts/board.py 修改 -->

> 上一階段：`.agent/tasks/v0.4.0.md`（派工單在 `.agent/tasks/v0.4.0/`）

## 目標與範圍

- 本輪：v0.5.0 受眾分群＋名單出口：受眾（屬性／行為／引用受眾三種條件、排除、人數預估、樣本、白話說明）；欄位管理（管理員啟用欄位與事件），旅程與受眾的欄位、事件名稱一律下拉；受眾接旅程（事件＋受眾、旅程中途判斷、進入受眾就觸發）；封鎖名單（標記、上傳、解除、自動排除）與發送節點行銷／交易通知類型；名單匯出（CSV、唯讀出件區）；受眾用假客戶資料；資安 #362 #363 #364 #365；畫面 #351 #354 #355 #356 #361；審核頁按鈕對齊與說明孤字；審核頁寫得出連線與旅程設定的變更 #502
- 不做：範本庫、整包推入旅程、LINE 推送（v0.6.0）、給消費者的退訂頁、分管道封鎖、成效分析與 A/B 測試（#157）、其他 backlog
- 驗收條件：
  - 不寫程式就能圈出「近一年消費滿 5 萬、超過 90 天沒買、排除某受眾」的人，看得到人數、樣本和白話說明
  - 新欄位經管理員啟用後出現在受眾和旅程的下拉選單，全程不用手打代碼
  - 事件觸發可以限定受眾；發佈後新進入受眾的人自動進旅程，發佈時已在受眾內的人不進，送審前顯示人數
  - 被封鎖的人收不到行銷訊息、不出現在匯出名單，但收得到交易通知
  - 只有管理員能匯出，每次都有紀錄；CSV 7 天、名單快照 180 天後自動刪除
  - 出件區帳號只讀得到指定的名單
  - 列入範圍的舊問題全部修好並關閉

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
| 2026-12-12 | D-096 | v0.4.0 | 收件區保留：成功 7 天、失敗 30 天後刪 |
| 2026-12-12 | D-097 | v0.4.0 | 送件帳號由代管方用 tools/landing 腳本建立、撤銷、換密碼 |
| 2026-12-12 | D-098 | v0.4.0 | #269 管理員分身：只留稽核紀錄、不擋 |
| 2026-12-25 | D-099 | v0.5.0 | 受眾分群、接旅程、名單出口同在 v0.5.0 不拆版；範本庫延後 |
| 2026-12-25 | D-100 | v0.5.0 | 受眾接旅程：事件＋受眾、進入受眾就觸發；發佈時已在受眾內的不進；整包推入延後 |
| 2026-12-25 | D-101 | v0.5.0 | 欄位與事件由管理員啟用；受眾與旅程一律下拉選，拿掉手動輸入代碼 |
| 2026-12-25 | D-102 | v0.5.0 | 封鎖名單由平台管理：全管道行銷、編輯者可加、僅管理員可解除並填原因；未知者照送 |
| 2026-12-25 | D-103 | v0.5.0 | 封鎖後不發行銷、交易通知照發；發送節點標類型，預設行銷 |
| 2026-12-25 | D-104 | v0.5.0 | 僅管理員可匯出、逐次勾欄位、全程留紀錄；CSV 7 天、快照 180 天後刪 |
| 2026-12-25 | D-105 | v0.5.0 | 出件區帳號由維運腳本建立撤銷，只讀得到指定名單 |
| 2026-12-25 | D-106 | v0.5.0 | 一般／內部／個資欄位編輯者以上可當受眾條件，高度敏感僅管理員 |
| 2026-12-25 | D-107 | v0.5.0 | 受眾樣本：一般／內部顯示原值，個資遮罩，高度敏感不列 |
| 2026-12-25 | D-108 | v0.5.0 | 進入受眾單次新進超過 1,000 人（可調）先暫停，管理員放行或略過 |
| 2026-12-28 | D-109 | v0.5.0 | 封錯一整批人時管理員可一次解除那一批：必填原因、逐筆留紀錄，另有別筆封鎖的人仍封鎖 |
| 2026-12-28 | D-110 | v0.5.0 | 管理員解除後，來源重送同一個退訂值不再封鎖；要先變成沒退訂、再變回退訂才會 |
| 2026-12-28 | D-111 | v0.5.0 | 標成高度敏感的欄位不能匯出，要給得先由管理員調低敏感等級 |
| 2026-12-28 | D-112 | v0.5.0 | 名單做好之後才退訂的人，之後下載或出件區來讀時不給；同一份名單前後人數可能不同 |
| 2026-12-28 | D-113 | v0.5.0 | 名單匯出設計 qa 3 次未過仍繼續：只改 cursor 例外的說法，核可過的規則不變 |

## 任務狀態

| 任務 | 負責 | 狀態 | 嘗試 | 驗收證據 |
|---|---|---|---|---|
| audience-design | architect | done | 2 | PR #372 |
| audience-ui | designer | done | 2 | PR #371 |
| landing-hardening-api | backend | done | 0 | PR #377 |
| trace-stop-close-api | backend | done | 0 | PR #376 |
| ui-polish-fix | frontend | done | 0 | PR #378 |
| field-registry-api | backend | done | 0 | PR #387 |
| landing-sender-guard-fix | backend | done | 1 | PR #383 |
| audience-demo-data | backend | done | 0 | PR #385 |
| field-registry-ui | frontend | done | 1 | PR #386 |
| audience-surge-ui | designer | done | 1 | PR #394 |
| audience-core-api | backend | done | 2 | PR #396 |
| audience-builder-ui | frontend | done | 2 | PR #397 |
| audience-contract-clarify | architect | done | 0 | PR #395 |
| landing-row-error-flaky-fix | backend | done | 0 | PR #401 |
| suppression-export-design | architect | blocked | 0 | 已作廢（甲方 2026-12-28 決定拆成兩張重開） |
| journey-audience-api | backend | done | 1 | PR #405 |
| canvas-dictionary-ui | frontend | done | 2 | PR #406 |
| audience-entry-engine | backend | done | 0 | PR #412 |
| canvas-card-ui | frontend | done | 2 | PR #413 |
| entry-baseline-design | architect | done | 0 | PR #416 |
| canvas-audience-ui | frontend | done | 1 | PR #432 |
| advance-retry-fix | backend | done | 0 | PR #420 |
| suppression-design | architect | done | 1 | PR #419 |
| field-type-lock-api | backend | done | 1 | PR #422 |
| landing-upgrade-guide | backend | done | 0 | PR #425 |
| suppression-ui | designer | done | 1 | PR #427 |
| suppression-contract-clarify | architect | done | 0 | PR #429（甲方在 GitHub 直接合併） |
| suppression-core-api | backend | done | 0 | PR #431 |
| suppression-send-api | backend | done | 0 | PR #438 |
| export-design | architect | done | 0 | PR #437 |
| entry-hold-ui | frontend | done | 1 | PR #444 |
| export-core-api | backend | done | 0 | PR #449 |
| export-ui | designer | done | 2 | PR #447 |
| suppression-list-ui | frontend | done | 2 | PR #451 |
| export-outbound-api | backend | done | 0 | PR #453 |
| canvas-message-type-ui | frontend | done | 1 | PR #459 |
| audience-integration | frontend | done | 1 | PR #458 |
| contract-tidy | architect | done | 1 | PR #461 |
| export-stats-fix | backend | done | 0 | PR #463 |
| export-records-ui | frontend | done | 2 | PR #469 |
| outbound-reader-fix | backend | done | 0 | PR #468 |
| suppression-integration | frontend | done | 0 | PR #467 |
| export-integration-api | backend | done | 0 | PR #473 |
| export-create-ui | frontend | done | 1 | PR #476 |
| export-integration-ui | frontend | done | 0 | PR #481 |
| ui-ratify | designer | done | 2 | PR #482 |
| submit-check-contract | architect | done | 1 | PR #484 |
| audience-perf-release | backend | done | 1 | PR #542 |
| submit-check-api | backend | done | 1 | PR #488 |
| member-check-jit-fix | backend | done | 1 | PR #492 |
| ratify-journey-ui | frontend | done | 0 | PR #503 |
| ratify-forms-ui | frontend | done | 0 | PR #500 |
| ratify-trace-ui | frontend | done | 0 | PR #498 |
| uat-fix-ui | designer | done | 2 | PR #505 |
| uat-fix-journey-ui | frontend | done | 1 | PR #514 |
| uat-fix-forms-ui | frontend | done | 0 | PR #515 |
| review-diff-ui | designer | done | 1 | PR #513 |
| deps-minimatch-vuln-fix | frontend | done | 0 | PR #518 |
| uat-fix-export-expiry-ui | frontend | done | 0 | PR #522 |
| review-diff-web | frontend | done | 1 | PR #526 |
| uat-fix-followups | frontend | done | 0 | PR #525 |
| uat-fix-round2-ui | frontend | done | 2 | PR #530 |
| restricted-field-guard-fix | backend | done | 0 | PR #538 |
| mobile-menu-fix | frontend | done | 0 | PR #539 |
| deps-minimatch-advisory-fix | frontend | done | 0 | PR #544 |
| audience-count-timeout-contract | architect | done | 0 | PR #546 |
| landing-retry-flaky-fix | backend | done | 0 | PR #548 |
| audience-count-timeout-fix | backend | done | 0 | PR #552 |
| deps-minimatch-tokenizer-fix | frontend | done | 0 | PR #555 |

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
- 2026-12-13 landing-design 交件（PR #322，需甲方核可）：待甲方決定 D-096 保留期、D-097 送件帳號、D-098 #269；researcher 查需調查 2、3（dbt 欄位級 INSERT、代管 PG 權限）；#270 已確認修好，請甲方手動關
- 2026-12-13 landing-design 已核可合併（PR #322）。第一批：landing-profile-import、auth-password-limit-api（qa A 寫測試中）、backlog-ui-spec（designer）。待開：demo-seed-safety、user-audit-design（D-098 B）、landing-event-import、landing-e2e（先實測 dbt 欄位級 INSERT）、backlog-ui-fix；landing.md 自行決定表第一列格式殘缺，下次 architect 單順手修；#270 待甲方手動關
- 工具誤判（2026-12-13）：guard_bash.py 擋 docker compose --env-file .env -f .worktrees/<id>/compose.yaml run --rm test，訊息「compose 的 test 服務 碰得到 docker socket（等於能控制整台電腦，唯讀也一樣）」。CLAUDE.md 規定這是後端全部測試指令，Testcontainers 本來就需要 socket；qa、worker、manager 都跑不了，後端 Docker 驗收暫以 PR CI 為準。另 sandbox 內 mvnw 因 jansi Operation not permitted 無法編譯
- 工具摩擦（2026-12-13）：D-076「lock 後程式不用改補空 commit」但 worker 的 ae wt commit 建不了空 commit，landing-profile-import 改一行註解交件。偶發測試：EnrollmentEndedAcceptanceTest.naturalCompletion_doesNotWriteCancelledRecord 在 PR #330（只改 tools）CI 失敗，重跑
- 2026-12-13 landing-profile-import（PR #327）、demo-seed-safety（PR #330）已合併；README 示範資料已更新。待甲方補 .env 7 個 CDP_LANDING_* 並在 sandbox 外跑 ae check-env，之後開 user-audit-design（草稿在 .agent/reports/drafts/）、landing-event-import；backlog-ui-spec 第 2 輪視覺評審中
- 2026-12-14 backlog-ui-spec（PR #329）qa、視覺評審 PASS，程式判定改到引用 D-050 的段落要甲方核可（實際只擴充軌跡圖節點狀態，迴圈不限圈數不變），等甲方核可；.env 待甲方補 CDP_LANDING_* 並在 sandbox 外跑 ae check-env
- 2026-12-17 甲方已確認 .env 齊全；user-audit-design 已派 architect、landing-event-import 已開單（#332）並派 qa A 寫驗收測試；backlog-ui-spec（PR #329）仍等甲方核可，核可後 ae pr approve → merge → 開 backlog-ui-fix；landing-e2e 等 landing-event-import 合併且 dbt 欄位級 INSERT 實測
- 工具摩擦（2026-12-17）：ae docs commit 在 sandbox 內執行（不在 sandbox.excludedCommands），origin 用 SSH 別名 github-personal，git fetch 被擋（github-personal:22 not in allowed_domains），allowed_domains 也不接受沒有點的主機名；暫由甲方在自己的終端機跑 ae docs commit，請流程維護者處理。user-audit-api 草稿在 .agent/reports/drafts/，提交後即可開單
- 待開單 landing-retry-api（backend，等 landing-event-import 與 user-audit-api 都合併；V14）：驗收重點照 .agent/reports/landing-retry-design.review.md 建議 2——主案例為等待超過上限次數 → 客戶到 → 寫 event 失敗一次 → 仍 PENDING → 重試 APPLIED；「失敗後又等一次重新計」放 JdbcLandingStoreIntegrationTest 或暫時移除客戶識別碼。下張 architect 單順手修：contracts/landing.md §3「attempts 不拿來判斷放棄」限定事件列；design/landing.md 待決定 1、2 改引用 D-096、D-097
- 2026-12-17 CI 共同阻塞：advanced-states.test.tsx「深層連結 401 → 登入 → 回原軌跡頁」在 #334、#337 都失敗（後端 PR，後端測試全過）；修正單草稿 login-return-flaky-fix，優先合併，其他單照做到 merge 前再各自 sync
- 2026-12-18 login-return-flaky-fix 已合併（PR #345），CI 共同阻塞解除；review 建議開 #347（backlog）。landing-e2e（PR #344）測試全過，覆蓋率檢查擋 examples/ 的 Airflow 範例，另開 coverage-exempt-examples（architect）處理，合併後 #344 sync 再 merge
- 工具誤判（2026-12-18）：guard_bash.py 擋 architect 執行 ae ci coverage-gate --self-test（coverage-exempt-examples 派工單的驗證指令），連用 Bash grep lib/agent_engineering/*.py 也擋；以 PR CI 的 Coverage 步驟代替。下張 architect 設計單順手在 docs/design/INIT-01.md「覆蓋率」補 examples/*
- 2026-12-18 v0.4.0 實作全部合併：landing-e2e（PR #344）、landing-retry-api（PR #346）、coverage-exempt-examples（PR #349）、login-return-flaky-fix（PR #345）；backlog #347 #350。階段收尾：uat 進行中（docs/uat/v0.4.0.md），範圍內 backlog #155 #156 #263 #264 #269 #270 #311 #312 待 uat 確認後關閉；之後 security、README、甲方驗收
- 2026-12-18 uat v0.4.0 第一輪（docs/uat/v0.4.0.md）：驗收條件 6 條 PASS；blocker 0、major 1（F-4 停止旅程後軌跡頁多一筆綠色已完成 → trace-stopped-wait-fix，frontend）、minor F-1 #351、F-3 併入 #350。backlog 已驗：#155 #156 #311 #312 #270；部分驗：#263（條件用語、欄位下拉、旅程頁圖右側未測）#264（自然停止路徑見 F-4）#269（逐角色 403 未測）。F-4 修好後 uat 第二輪補測未測項，再關 issue
- 2026-12-18 uat v0.4.0 第二輪：F-4 重測 PASS；累計 blocker 0、major 2（F-6 旅程進度頁客戶名「未具名客戶」→ trace-customer-name-fix；F-9 等事件節點卡等待上限被截斷 → canvas-wait-summary-fix）、minor 6（F-1 #351、F-3 併 #350、F-5 F-7 F-8 F-10 開 backlog）。範圍內 backlog 8 項 uat 判可結案；Airflow 實跑未測（無環境）。待 2 張 major 修完 uat 小範圍重測，再 security
- 下一張 designer 單追認（canvas-wait-summary-fix）：無篩選等事件節點卡摘要改為「最多 N，事件 xxx」／「不設時限，事件 xxx」（等待上限排在事件名前，原為「事件 x，最多 1 天」），.n-sum 加 title 顯示全文
- 下張 architect／designer 單評估（trace-customer-name-fix review）：旅程進度頁快照姓名優先於目前姓名，客戶改名後進度頁顯示舊名、列表頁顯示新名，是否要改
- 2026-12-18 uat 第三輪：F-6（PR #360）、F-9（PR #359）PASS；累計 blocker 0、major 0、minor 7（#350 #351 #354 #355 #356 #361）；未測 Airflow 實跑、試算說明文字。security v0.4.0 發版前審查進行中
- 2026-12-18 security v0.4.0 PASS（審 develop 86f1c99；critical 0、high 0，M-1 #362、L-1～L-3 #363～#365 進 backlog）；README 已更新 v0.4.0。等甲方驗收：docs/uat/v0.4.0.md「甲方驗收清單（第一至三輪合併）」10 項＋ae release designs（landing-retry-design、user-audit-design 自行決定表），甲方寫「甲方驗收：PASS」後 ae release open v0.4.0
- 2026-12-25 甲方驗收 v0.4.0 PASS（10 項全勾）；ae release open v0.4.0 進行中。甲方確認受眾分群在 v0.5.0 做（D-059；上表 D-034 寫的 v0.4.0 已過時，ae board 不能改既有列）。發版後盤問 v0.5.0：受眾分群＋名單出口；第一批列入「受眾用假客戶資料」單（甲方提議）；甲方發現一些排版問題，待甲方列出後開 backlog 併入 v0.5.0
- 2026-12-25 發版 PR #366 的 Security 紅：Spring Boot 4.1.2、Tomcat 11.0.27、Spring Security 7.1.2 新漏洞（2 critical、1 medium，皆有修正版）→ deps-spring-vuln-fix（#367，backend）。合併後要派 security 重審（程式變了），再等 PR #366 CI 綠 → ae release finish v0.4.0。每日排程 Dependency audit 至少從 12-22 起就紅，之後發版前先看它
- 2026-12-25 deps-spring-vuln-fix 已合併（PR #368，Spring Boot 4.1.4）；security 重審中 → ae docs commit（sandbox 連不到 origin，由甲方在終端機跑）→ PR #366 CI 綠 → ae release finish v0.4.0。開 v0.5.0 第一張單前先跑 ae check-env setup（會重裝 node_modules，先確認甲方沒開著 make web-dev）。下張 architect 單順手：INIT-01／DESIGN-01 的 Spring Boot 版本過時
- v0.5.0 後續單：audience-surge-ui（designer，D-108 放行／略過畫面，等兩張設計單合併）；suppression-export-design／-ui（D-102～D-105，audience-core-api 合併後）；條件句、人數、樣本三個元件補進 MASTER.md。後端單在 sandbox 跑 make check 要用 JAVA_TOOL_OPTIONS 指定 tmpdir 與 mockito agent（寫法見 .agent/reports/audience-ui.qa.md）
- v0.5.0 排程（docs/design/audience.md 派工表）：前端 5 張都改 app.css 必須依序 ui-polish-fix → field-registry-ui → audience-builder-ui → canvas-dictionary-ui → canvas-audience-ui（後者偏大，開單時考慮拆出 D-108 畫面）；後端第 2 批起依序；前後端可平行
- 工具誤判（2026-12-25）：ae pr ruling audience-design 印「仲裁提到的測試 web/tests/acceptance、WA/canvas-fit-fix/editor-fit.test.tsx、WA/canvas-zoom-filter-fix/css-rules.test.ts 不在這張單的『驗收測試』範圍：先 ae task amend 寫一行…」；這張是 docs 設計單，仲裁只是在說之後的實作單會受影響，不該加進範圍。未加，直接照仲裁追加
- 下張 architect 單順手：docs/design/audience.md 受影響測試表補 journey-review-ui/queue-history.test.tsx（ui-polish-fix）。下張 designer 單：rv-review-states 舊文字更新、註明 fx-review 標頭以下不變、追認審核頁非管理員提示「你可以查看送審內容；若是你送的，可在旅程頁撤回送審。」
- v0.5.0 uat 目視（ui-polish-fix）：點出口標籤是否誤觸接點、最右欄節點標籤是否被畫布邊緣切掉、小地圖拖曳與滾輪縮放
- v0.5.0 部署注意（發版前告訴甲方）：V15 升級時 Flyway 帳號必須是核心資料庫擁有者或超級使用者，否則升級中止、核心起不來；升級期間收件區兩張表會鎖住、送件等待；送件帳號連其他資料庫要在 pg_hba.conf 限定並中斷既有連線（tools/landing/README.md）
- uat 確認後關 issue：#362～#365（PR #377）、#354（PR #376）、#351 #356 #361（PR #378）
- uat 實跑（audience-demo-data）：make demo-customers 跑兩次（客戶 300、事件 1101 筆不重複、landing 全部 APPLIED、demo_seed_etl 為 NOLOGIN、沒有新增旅程進度）、make demo-seed WITH_ADMIN=1（事件欄位出現 amount）；剛好 90 天的客戶 23 小時後會過期，核對人數前先重跑；欄位要先由管理員啟用
- 開 audience-core-api／audience-entry-engine 時寫進背景（field-registry-api 回報）：cdp.audience.* 設定的空字串要當預設值，@Scheduled(fixedDelayString) 直接讀會失敗，比照 FieldObserver 用 SchedulingConfigurer；接點 FieldStore.audienceNamesUsingField／audienceNamesUsingEvent 目前回空清單，由 audience-core-api 補；V16 回填與 /values 對大資料量的耗時併入 audience-perf-test
- v0.5.0 部署注意（發版前告訴甲方，接在 V15 那條後）：V16 會展開全部客戶屬性與事件來回填，跑完前新版核心不會啟動，耗時未量（併入 audience-perf-test）；甲方把 .env 的 CDP_SCHEDULER_POOL_SIZE 從 5 改成 7
- 注意（2026-12-26）：同時跑 3 個以上會執行 make check 的 agent 會讓本機負載過高、前端測試整批逾時（landing-sender-guard-fix qa 回報環境問題 1 次）。沒改前端的單，qa 的前端結果以 PR CI 為準，本機不跑；同時跑完整 make check 的 agent 最多 2 個
- v0.5.0 部署注意（接在 V15 那條後）：Flyway 帳號不是資料庫擁有者時，換成另一個非超級使用者的擁有者跑 V15 仍會失敗（會回滾、不傷資料）；可行做法是帳號不變、先由擁有者執行 REVOKE TEMPORARY ON DATABASE … FROM PUBLIC 再重啟，或改用超級使用者。收件區維運文件的補充 issue 要在發版前做完（landing-sender-guard-fix review，fast 單）
- 前端重新拆單（audience-contract-clarify）：canvas-dictionary-ui（併入欄位管理 404、400 文案）→ canvas-card-ui（等 audience-surge-ui 合併）→ canvas-audience-ui → entry-hold-ui，負責檔案見 docs/design/audience.md 派工表。sandbox 跑 make check 的 mockito agent 要指定 mockito-core-5.23.0.jar（.m2 另有 5.3.1）
- audience-contract-clarify qa 建議：開 entry-hold-ui 時負責檔案加 JourneyEditorPage.tsx（或由 canvas-audience-ui 先把旅程 ID 傳進送審對話框）；下次 designer 單把 audience-surge.md 的跟進單名改成派工表的（canvas-card-ui、canvas-dictionary-ui），「已處理」取消說明改成契約的三句；spec/06 第 90 行「巢狀無深度限制」下次 architect 單改掉
- v0.5.0 部署注意（發版前告訴甲方）：V17 會在既有 event 表建索引，在核心啟動、開始寫入前執行，事件多時升級時間拉長；耗時併入 audience-perf-test 量測
- 下一張 designer 單追認 audience-builder-ui：沒填完按儲存擋下並跳到第一張、沒改內容仍可儲存、各預設值、規格沒寫的文案；清單在 .agent/reports/audience-builder-ui.json 的 open_questions
- 開 entry-hold-ui 時：按「恢復入口」若又有人在等，後端回 409，畫面換成放行對話框並重打人數（規格有寫、沒另畫）
- audience-perf-test 要量：受眾人數與樣本查詢、V17 建索引、V16 在 10 萬客戶與 100 萬事件下的耗時、/values 查客戶屬性、/event-definitions 的 recent_count
- 開 audience-perf-test 時：另量受眾 500 個時列表、單筆、試算與存檔的耗時（每次都載入全部受眾；audience-core-api review 建議 8）；要在電腦不休眠、沒有其他 agent 跑測試時做
- 2026-12-26 suppression-export-design（#399）停住：architect 寫設計本文時，一則回應被安全分類器中止並要求不要重新產生，看不到是哪一部分；設計與契約都還沒寫。未重試、未換方式。worktree 有兩處未提交的小修（spec 06 第 90 行、audience.md 受影響測試表）。待甲方決定：重派同一張、拆成封鎖名單與匯出兩張、或先擱置
- 注意：驗收測試不要在背景排程執行中對 @MockitoSpyBean 打樁（排程會在 context 啟動時立刻跑一次、把未完成的樁吃掉，CI 偶發 UnfinishedStubbing）；改用啟動時就包好的代理（寫法見 RowErrorIsolationAcceptanceTest）。同樣寫法還有 EventDispatchRetryAcceptanceTest，目前風險低，再出現才改
- 開 canvas-dictionary-ui、canvas-audience-ui 時：負責檔案加 web/src/audience/（派工表漏列）；重用條件元件要先做的事見 .agent/reports/audience-builder-ui.review.md「接點」。audience-builder-ui uat 目視：用鍵盤改日期的年份、點掉清單最後一個值後的焦點。下張 designer 單：生日類條件（每年這天）的樣本寫法（現在寫成一萬多天前）
- 工具誤判（2026-12-26）：ae task new canvas-dictionary-ui 擋「還留著模板佔位字「條件一」」，實際內文是「試算與條件一致」；佔位字比對沒看前後文。改寫措辭後開單成功，請流程維護者檢查
- 下一張 designer 單追認 canvas-dictionary-ui 的文案（清單在 .agent/reports/canvas-dictionary-ui.json 的 open_questions）；uat 目視：1024 寬度畫布版面、清單載入失敗、一個都沒啟用兩個狀態
- 下一張 designer 單評估（canvas-dictionary-ui 仲裁）：畫布條件填了格式錯的值（例 1,000）後切走再回來，值與比較方式都清空，要不要加提示
- 下一張 designer 單追認（canvas-dictionary-ui 仲裁）：事件下拉停用時沒說明原因，文案待定
- 開 canvas-audience-ui 時：接點與建議見 .agent/reports/canvas-dictionary-ui.review.md
- 開 canvas-audience-ui 時：審核頁顯示受眾固定的版本號（journey-audience-api review 建議 8）；開 audience-perf-test 時加量單人判斷耗時（建議 10）
- 下一張 designer 單（文案，canvas-dictionary-ui 複審建議 1、3、4）：換進入事件清掉其他節點條件時的提示、新事件沒有這個屬性的說明、試算沒填完的提示
- 下一張 designer 單補規格（canvas-card-ui qa）：5 組以上 A/B 卡片有人數列或狀態列時的高度；手動拖過的版面卡片長高時是否推開鄰居
- 下一張 designer 單追認 canvas-card-ui（.agent/reports/canvas-card-ui.json 的 open_questions）：有人數列時高卡片高度、手動版面不推開鄰居、唯讀圖連線外伸、人數數字大時被截斷
- v0.5.0 發版前必做：advance-retry-fix（backend，等 entry-baseline-design 合併）＝#408＋.agent/reports/audience-entry-engine.review.md 建議 1、2、3；#408 做法見 .agent/reports/journey-audience-api.review.md；排在 audience-integration 之前，entry-hold-ui 也要等它（旅程列表的 has_entry_hold）
- 開 audience-perf-test 時加量 audience-entry-engine review 建議 5；發版前 security 確認重算失敗的 log 會不會帶出條件的值（建議 6）
- 2026-12-27 v0.5.0 進度：進入受眾就觸發後端（PR #412，V19）已合併。進行中：canvas-card-ui（PR #413 驗證中）、entry-baseline-design（architect，小型 docs 單）。suppression-export-design（#399）停住待甲方決定。接著：advance-retry-fix；canvas-audience-ui → entry-hold-ui；audience-integration；audience-perf-test；#390 fast（發版前做完）；uat 要接真後端實跑欄位管理並目視全站下拉箭頭；#355 uat 確認後關閉
- 2026-12-27 entry-baseline-design 開單被擋：負責檔案（契約、spec、設計）被停住的 suppression-export-design（#399）占住；草稿在 .agent/reports/drafts/entry-baseline-design.md。等甲方決定 #399（A 拆兩張、B 原樣重派、C 擱置）後才能開，advance-retry-fix 與 entry-hold-ui 跟著等
- 2026-12-28 甲方決定 #399 走 A：suppression-export-design 已作廢，改開兩張設計單，等 entry-baseline-design 合併後依序開（都改 docs/contracts、docs/spec，不能同時）：先封鎖名單＋發送節點訊息類型（D-102、D-103），再名單匯出＋出件區（D-104、D-105）；內容從 .agent/tasks/suppression-export-design.md 拆。再被安全分類器中止就停下來回報甲方，不重試。canvas-audience-ui 與 entry-baseline-design 平行開工
- 2026-12-28 entry-baseline-design（PR #416）結果：後端修正拆成兩張可平行的單 advance-retry-fix、field-type-lock-api（欄位型別鎖），都排在 audience-integration 之前，內容見 docs/design/audience.md 派工表；field-type-lock-api 的驗收測試範圍要加 api/src/test/java/com/cdp/acceptance/journey-audience-api/PinnedVersionAcceptanceTest.java。entry-hold-ui 契約合併後可對 mock 開工，不必等 advance-retry-fix，仍要等 canvas-audience-ui。開 audience-perf-test 時加量：大量進度同時到期又都逾時的延後時間
- entry-baseline-design qa 建議：開 field-type-lock-api 時背景寫明間接引用或多個固定受眾時 detail 要寫哪一個受眾、並留意 DictionarySetup.enableField 可能拿到 409（建議 3、5）；下一張 designer 單評估暫停延續時「不會進入」人數多算的文案、FIELD_IN_USE 較長 detail 的版面（建議 2、4）；見 .agent/reports/entry-baseline-design.qa.md
- entry-baseline-design review：開 field-type-lock-api 時背景寫明 detail 寫條件裡直接用到該欄位的固定受眾與版本（同旅程多個依名稱取第一個）、查旅程加 deleted_at IS NULL；發版前 security 確認 EventReactor、EventDispatcher 的資料庫錯誤 log 與事件失敗紀錄會不會帶出條件的值（建議 6）；見 .agent/reports/entry-baseline-design.review.md
- 注意：ae task amend 的「驗收測試」「負責檔案」欄位後面接的說明行也會被當成同一欄位，行內反引號文字全被當路徑（canvas-audience-ui、D-088 各撞一次）；追加時路徑欄位放最後，說明寫在前面且不用反引號
- 開 audience-perf-test 時加量：單一旅程進度很多時，管理員改欄位型別的耗時（field-type-lock-api 回報）
- #408 先不關（advance-retry-fix review 建議 1，讀碼推得）：同一個慢受眾有 N 人同時到期時，其他進度約晚 N × 10～20 秒（100 人約 17～33 分鐘、1,000 人約 3～6 小時）；開 audience-perf-test 時量這項與 LOCK_DUE_EXCLUDING_SQL 在 1,000／10,000 筆的耗時，發版前依結果決定要不要再改，再關 #408。開 suppression-send-api 時寫明：查封鎖名單用 savepoint 包住（同 AudienceMembership.isPinnedMember），暫時性錯誤往外丟
- 開名單匯出設計單時順手改 docs/design/audience.md：第 6、53 行的 suppression-export-design 與「V20 起」已過時；advance-retry-fix 那列改成永久性 SQLSTATE 類別才轉 FAILED、其他一律重試（清單見 DbErrors），並補「寫入失敗一律退避重試、不放棄」。開 suppression-core-api 時寫明帶的那筆已解除時先回 SUPPRESSION_LIFTED；開 suppression-ui 時寫明按人解除不會剩別筆，畫面要補 SUPPRESSION_CHANGED 重讀再確認
- 開 suppression-core-api 時寫進背景與驗收（field-type-lock-api review「接點」）：指定退訂欄位的交易先用 FieldStore.lockById 鎖欄位列再檢查、寫規則，鎖留到提交；退訂規則的檢查放在 FieldService.requireTypeChangeable 第一行，有就只回退訂那一句；驗收加上指定退訂欄位與改型別同時發生不會兩邊都通過。開 audience-perf-test 時量舊版本進度查詢，慢再加 terminated_at is null（建議 1）
- 部署 v0.5.0 時：V15 升級帳號與超大列的處理以 tools/landing/README.md「升級（V15）前確認」為準（PR #425，#390 可關閉）；Flyway 帳號不是資料庫擁有者時，先由擁有者收回 PUBLIC 的 TEMPORARY 再重啟，不要改用超級使用者
- suppression-ui 回報：下一張 designer 單把新元件補進 MASTER.md。開 suppression-list-ui 時寫明：導覽多「封鎖名單」、shell.test.tsx 導覽斷言要同步改；invalid_rows.row 是 values 的位置，要換算成檔案列號。開 canvas-message-type-ui 時寫明：現有面板把沒接「被略過時」寫成旅程結束，跟 journeys.md §4.4 矛盾要改；送審對話框打開時先存檔、再 validate 取 transactional_nodes，讀不到不擋送審。注意：agent 的截圖不可存在主目錄（會擋其他單合併），派有瀏覽器的 agent 時寫明
- 下張 architect 單順手：docs/domain/rules.md「封鎖名單」補 D-109 整批解除、D-110 解除後重送；契約範例的客戶 ID 換成合法 ULID（suppression-contract-clarify qa 建議 1、4）
- 開 suppression-list-ui 時帶上視覺評審剩的 3 點（.agent/reports/suppression-ui.visual.md 第 2 輪）：375 退訂句斷詞、641～1100 上傳結果區太寬、解除失敗的兩格要顯示原因欄。工具摩擦（2026-12-28）：PR 在 GitHub 上直接合併後，ae pr merge 報「commit 不一致」、不會補記已合併，只能用 ae task close 結案，issue 留言會寫成「完成，不合併」（#429 實際已合併），請流程維護者檢查
- 開 suppression-list-ui、canvas-message-type-ui 時：背景、負責檔案、驗收測試照 .agent/tasks/suppression-ui.md 檔尾追加的「開單時要帶的接點」（architect 審查第 1 輪；suppression-ui.review.md 之後會被下一輪覆寫）；suppression-list-ui 的驗收測試要含 web/tests/acceptance/shell/ 與 web/tests/acceptance/field-registry-ui/。視覺評審剩的 3 點改由 suppression-ui 這輪處理，前端單不用帶
- 開 suppression-list-ui 時帶上視覺評審第 3 輪的 3 點：整批解除說明拆成兩點（不再自動封鎖／重新指定時符合的人會全部再封鎖）；641～1100 上傳頁「格式不對」卡片左右內距對齊結果卡；三格 409 的「請看過再決定。」不斷行。另要查同一欄位是否又被重新指定，換用對應說明
- v0.5.0 部署注意（V20）：升級會掃 journey_definition 與 journey 全表清掉 message_type 鍵。開 audience-perf-test 時加量：10 萬客戶下指定退訂欄位的耗時（期間 PUT /profiles 與收件區寫入會等，超過 CDP_AUDIENCE_QUERY_TIMEOUT 回 503）、封鎖名單清單與兩個總數。下張 architect 單評估：上傳的 email 正規化後超過 320 字元當格式不對，要不要寫進 suppression.md §4
- 開 suppression-list-ui 時：三種重讀結果、超過 100 筆、整批解除用哪一句，做法照 .agent/reports/suppression-ui.review.md（第 2 次審查，APPROVE 56fc73b）「前端單採用的做法」；下一張 designer 單追認：退訂欄位那一批的說明拆成兩點、「這次沒有解除」的開頭
- 開 suppression-send-api 與名單匯出設計單時：接點照 .agent/tasks/suppression-core-api.md 檔尾追加（architect 審查）。重點：suppression-send-api 必須跟 V20 同一版發佈，已跑過 V20 的開發環境上線前先查一次草稿有沒有 message_type 鍵；匯出設計要定清楚快照建好後才被封鎖的人看不看得到（會改變 D-102、D-104 的意思就問甲方）。audience-perf-test 加量：封鎖名單兩個總數、已解除清單、matched=false 篩選、指定退訂欄位時客戶寫入等多久
- 下一張 designer 單定文案（canvas-audience-ui qa 建議 1～4，見 .agent/tasks/canvas-audience-ui.md 檔尾追加）：切成受眾入口後，引用事件屬性的條件列誤寫「請管理員啟用欄位」；進度步驟「他在「X」裡，走「否」」讀起來像因果；審核頁「誰會進入」漏列事件入口（多入口、API 建立時）；核准對話框讀草稿失敗時人數區沒有說明。追認試算的「另有 N 項條件還沒填完，沒有算進去。」
- 開 entry-hold-ui、canvas-message-type-ui 時：接點照 .agent/tasks/canvas-audience-ui.md 檔尾追加的 architect 審查。entry-hold-ui 的負責檔案要加 web/src/pages/JourneyEditorPage.tsx，並補核准對話框讀草稿失敗的狀態（不再等 designer 定文案）；canvas-message-type-ui 要用到 useDraftEditor.ts，transactional_nodes 型別由 suppression-list-ui 設成選填
- 下一張 designer 單（canvas-audience-ui 審查）：間接引用的受眾換版在審核頁差異怎麼寫；審核頁受眾明細載入中與查詢失敗都寫「指定的受眾」；追認「誰會進入」事件入口的句子。受眾入口下事件屬性條件的文案定案後，後端 JourneyDependencyCheck 的訊息要一起改
- v0.5.0 部署注意：升級時要先停掉舊版程式再起新版，不可新舊同時執行（舊版不查封鎖，會把行銷訊息送給被封鎖的人）；V20 與 suppression-send-api 必須同一版發佈。suppression-integration、suppression-list-ui、canvas-message-type-ui、audience-perf-test 開單時，接點照 .agent/reports/suppression-send-api.review.md；下張 architect 單在 journeys.md §4.4 補「事件派發的重試有上限（D-024）」
- 下一張 designer 單（canvas-audience-ui 第 3 輪 qa）：審核頁字典載入失敗時事件顯示代碼、沒有提示與重試，字典還沒回來時代碼會先閃一下；跟「指定的受眾」載入中與失敗一起定
- uat 目視（canvas-audience-ui）：審核頁同時有事件與受眾兩個入口時的「誰會進入」（要用 API 建立多入口旅程）；試算的「另有 N 項條件還沒填完，沒有算進去。」
- v0.5.0 甲方驗收時要說明（名單匯出）：出件區讀取方不能用 postgres_fdw 直接接，DuckDB 等有隔離層級設定的工具要設成 READ COMMITTED；到期、收回當下已在跑的查詢與已開的 cursor 會讀完（撤銷帳號會直接中斷）；欄位在名單做好後才改成高度敏感，已做好的名單不變；資料庫備份不受 7／180 天控制。開 export-core-api、export-ui 時，接點照 .agent/tasks/export-design.md 檔尾兩次審查的「開單接點」
- 下一張 designer 單追認 entry-hold-ui（.agent/reports/entry-hold-ui.json 的 open_questions）：規格沒寫的文案、surge.css 之外多加的四條樣式、「請求代碼」與「請求編號」兩種寫法要統一。uat 目視：送審與核准對話框的取消人數（worker 沒在瀏覽器看過）、開頁後才開始的暫停在停止對話框不會出現
- 下一張 designer 單（entry-hold-ui qa）：逾時後重讀仍在等待時的說法，評估改成「還沒看到放行結果」；設計稿「再放行一次」那格補上說明欄
- 開 export-outbound-api 時：接點照 .agent/tasks/export-design.md 檔尾與 .agent/reports/export-design.review.md（第 4 次審查）；撤銷腳本需要核心帳號先被授權 pg_signal_backend（超級使用者執行一次，寫進 README 與腳本檔頭），撤銷驗收分有、沒有這個權限兩次跑；不可讓腳本把讀取帳號授權給自己。v0.5.0 部署注意：核心資料庫帳號不是超級使用者時，要先授權 pg_signal_backend，否則撤銷出件區帳號中斷不了連線。下張 architect 單順手：export.md §6 補「WITH HOLD 在提交前到期也是 0 列」、rules.md 第 7 條、DESIGN-04 第 109 行過時處
- 開 suppression-list-ui、canvas-message-type-ui、export-list-ui 時：接點照 .agent/reports/entry-hold-ui.review.md（architect APPROVE d91935c）。建議 1、2、6（403 原因說錯、「變多了」說錯、重讀邏輯抽成純函式）併入 suppression-list-ui；建議 3、4、5（停止後導覽數字沒更新、送審對話框讀失敗時沒說明、放行成功提示換頁後又出現）併入下一張改旅程頁的前端單。導覽有變動的單，驗收測試都要列 web/tests/acceptance/shell/。下一張 designer 單另評估：結果不明後遇到 404 的說法、略過失敗變 0 人後又有人等時換成放行、送出加查結果最長約 60 秒不能關對話框
- 開 export-list-ui 時：接點照 .agent/reports/export-ui.review.md（architect APPROVE 098b250；之後會被下一輪覆寫，追加後看 .agent/tasks/export-ui.md 檔尾）；驗收測試要列 web/tests/acceptance/ 的 shell、field-registry-ui、audience-builder-ui（模擬後有 4 個既有測試會失敗）。下張 architect 單順手：export.md 補「預覽逾時時可帶受眾頁讀到的版本號」、design/export.md 受影響測試那句過時。uat 要實測：下載失敗時留在原頁
- 下一張改旅程頁的前端單順手（entry-hold-ui 第 2 輪 qa 建議 1～3）：放行成功的提示跟 A／B 旅程頁共用一格會互相蓋掉、經旅程列表離開再回來就沒有提示；/entry-holds 送出中離開再回來，清單要按重新整理才移掉那張卡。下一張 designer 單：0 人恢復入口結果不明時的「查結果」文案（沒有人在等，不可寫這批客戶）
- 開 export-outbound-api、audience-perf-test 時：接點照 .agent/reports/export-core-api.review.md（architect APPROVE 9d1bfa3）。建議 1～5 併入 export-outbound-api，負責檔案加 ApiExceptionHandler、J/common/web/、SuppressionSql。audience-perf-test 必量 100 萬人的預覽：上限是 CDP_AUDIENCE_QUERY_TIMEOUT（預設 10 秒），PGlite 量到 9.6 秒，很接近。v0.5.0 部署注意：甲方 .env 的 CDP_SCHEDULER_POOL_SIZE 改成 8（取代前面寫的 7），三個 CDP_EXPORT_* 可不填，ae check-env 可能列為缺少
- 開 export-outbound-api 時一併處理（export-core-api qa 建議 1～3，.agent/reports/export-core-api.qa.md）：補行為條件、排除清單的受眾與已刪除受眾的匯出測試；期限設定沒帶單位時會被當毫秒（604800 變成 10 分鐘），要擋或寫明；欄名去重後仍可能重複。開 export-list-ui 時：接點以 .agent/reports/export-ui.review.md（c2b4786）的 5 點與 .agent/reports/export-ui.ruling.md 第 7 節優先，其餘照 .agent/tasks/export-ui.md 檔尾
- 下一張 designer 單（suppression-list-ui 審查與 qa）：上傳查結果的「剛才沒有加入」改成「上傳紀錄裡還沒有這一批」；解除查結果後仍被封鎖時對話框直接回到表單、沒有說明；回報 open_questions 的新文案。開 canvas-message-type-ui、export-list-ui、suppression-integration 時：新增接點在 .agent/tasks/suppression-list-ui.md 檔尾追加的 architect 審查；結果不明的做法抄修好後的版本，不要抄 3a9f4dc 的時間比對
- v0.5.0 部署注意（V22）：升級帳號要有 CREATEROLE；核心帳號不是超級使用者時先授權 pg_signal_backend；出件區帳號的 pg_hba.conf 與 TLS 照 tools/outbound/README.md；CDP_EXPORT_* 沒帶單位會拒絕啟動。開 audience-perf-test 時加量：出件區分批讀的兩種寫法（row_no 區間、ORDER BY row_no LIMIT），後者會隨名單大小平方變慢。下張 architect 單評估：契約 export.md §6 補建議用 row_no 區間分批讀
- 開 export-list-ui、export-integration、audience-perf-test 時：接點照 .agent/reports/export-outbound-api.review.md。發版前請 security 判定：收件區帳號腳本的密碼可能進 log（backlog issue，出自 PR #453 審查建議 2）、出件區帳號用 EXPLAIN ANALYZE 看得到底表列數（建議 5）。v0.5.0 部署注意：建立第一個出件區帳號前確認密碼加密是 scram-sha-256、log 等級不低於 warning；資料庫搬到新主機後名單要重新放
- 開 export-list-ui 時：「製作中的名單不要送 PUT、DELETE」這條接點作廢（523e41e 已改成立刻回應），其他接點仍照 .agent/tasks/export-outbound-api.md 檔尾追加的第 1 次審查。v0.5.0 部署注意更正：建立出件區帳號前不用再確認密碼加密方式（腳本已固定 scram-sha-256），log 等級仍要 warning 以上；收件區帳號腳本在 #454 修好前兩項都要確認
- 開 export-list-ui 時：結果不明的判斷抄 suppression-list-ui 改好後的 judge()，把「排在 before 前面」換成「不在記下的那組 export_id 裡」，規則見 .agent/tasks/suppression-list-ui.md 檔尾追加的第 2 次仲裁。下一張 designer 單追認：上傳查結果 B、C、D 三種文案與 warn 樣式、「只有欄名，沒有名單」；評估上傳結果不明時離開頁面再回來要不要提醒。uat 目視：warn 樣式
- v0.5.0 部署注意（出件區，qa 建議）：建立或換密碼腳本沒顯示密碼時，代表訊息等級設成 warning，要調回 notice 再換一次密碼；README 收回 PUBLIC 函式的區塊要用超級使用者跑，看到 no privileges could be revoked 代表沒生效。下張 architect 單：export.md §6 註明不可能回列的查詢（LIMIT 0）不會報 0A000
- 開 export-list-ui 時：結果不明的做法照 .agent/reports/suppression-list-ui.review.md（architect APPROVE fc3b7ab）「開單接點」，取代第 2 次審查那張表；重點：找新匯出時讀到第一筆記下的 export_id 就要停，並測受眾有 100 筆以上匯出。下一張動到上傳頁的前端單順手：補翻頁測試（建議 1）。下一張 designer 單：再送被拒絕且有先前那一份時的說法（建議 2）。uat 目視：認不出是哪一份時完成卡佔整欄（375、1440）
- 2026-12-29 audience-integration 草稿在 .agent/reports/drafts/audience-integration.md，負責檔案（web/tests/unit/）跟 suppression-list-ui 重疊，等 PR #451 合併後開；同時開 canvas-message-type-ui
- 開 export-list-ui 時：把 suppression-list-ui 第 2 次仲裁的「所有組合」表改寫成匯出版，直接放進驗收條件（送出後沒有回應、再送、被拒絕後再送、超過 100 筆），qa 第一次寫測試就要涵蓋；規模太大先拆（例：名單與下載、出件區分開）。甲方 2026-12-29 詢問 PR 來回輪數，已答覆這樣調整
- 開 suppression-integration、export-integration、audience-perf-test 時：接點照 .agent/reports/audience-integration.review.md（architect APPROVE 79f34f6）。前端整合流程的旅程要接完（選好受眾後加「結束」節點），假後端的 validate 至少檢查必填出口；後端受眾入口的測試要帶 mode、debounce。uat 要實跑（建議 2）：還沒匯入假客戶的資料庫，先新增欄位、發佈受眾入口的旅程、把 CDP_AUDIENCE_ENTRY_HOLD_THRESHOLD 調低，再 make demo-customers，看大批匯入會不會先暫停
- 工具摩擦（2026-12-29）：D-076 要 worker 在鎖定後補空 commit 交件，但 guard_bash.py 擋 git commit --allow-empty、ae wt commit 建不了空 commit；整合單 audience-integration 改成整理重複測試後交件。請流程維護者讓 ae wt commit 支援空 commit，或讓只改測試的單不需要 worker commit
- 開 suppression-integration、export-integration 時：接點先看 .agent/tasks/audience-integration.md 檔尾第 1 次審查，再看 .agent/reports/audience-integration.review.md（第 2 次，61c60a4）的變動：必填出口檢查抄 PORTS、issuesOf，PORTS 要加發送節點的 sent（skipped 選填不列）；受眾要選「等於」以外的比較用 stringField；「沒啟用的選不到」一律比對整份清單，不可比代碼
- 開 export-list-ui、suppression-integration 時：接點另看 canvas-message-type-ui 審查「開單接點」（.agent/reports/canvas-message-type-ui.review.md，之後追加到派工單檔尾）。suppression-integration 加一個情況：第 1 則被擋、第 2 則交易通知還在排隊時，摘要卡不可寫「沒有」。下一張 designer 單：「客戶在封鎖名單上，行銷訊息不會發給他」在解除之後要不要改成「當時」。uat 目視：1024 發送紀錄「哪一步」欄寬、375 交易通知清單捲動、流程圖節點的封鎖說明有沒有被截斷
- contract-tidy 回報：甲方驗收說明裡「欄位在名單做好後才改成高度敏感，已做好的名單不變」改成「按下匯出之後才改的，這份名單不變」（程式只在建立時檢查，D-111 不變）。發版前請 security 一起看：出件區帳號從 PostgreSQL 系統目錄看得到各表大約列數、看不到內容。PR #461 合併後開小單 outbound-readme-fix（backend，fast）：README 分段讀完要前後各查一次且 shared_at 相同才算完整，加上 #455 的 3 點
- 開 outbound-readme-fix 時：README 要改的 5 處與改法照 contract-tidy 第 1 輪 architect 審查（.agent/tasks/contract-tidy.md 檔尾追加），加上 #455 的 3 點。開 export-integration 時加情境：分段讀到一半收回再重新放，中間那段 0 列、shared_at 不同，要在真的 PostgreSQL 上跑。開 audience-perf-test 時：出件區照契約 §6 三種讀法各量一次。甲方驗收說明加一句：出件區帳號看不到平台其他資料的內容，但看得到各表名稱與大約列數（例：大約有幾位客戶）
- 開 outbound-readme-fix 時：README 對「哪些情況要比 shared_at、max(row_no) 是空值怎麼辦」只引用契約 export.md §6，不要再寫一份。開 audience-perf-test 時加量（contract-tidy 回報）：名單剛做好、資料庫統計還沒更新時出件區的讀取耗時；PGlite 上 12,000 人的名單配 12,000 筆封鎖，沒有統計約 3 秒、更新統計後約 0.01 秒，名單很大時可能碰到讀取帳號 5 分鐘的時間限制；太慢就評估名單做好後主動更新統計
- contract-tidy 第 2 次審查：開 outbound-readme-fix 時 SQL 照抄契約 export.md §7 的順序，判斷規則只寫「見契約 §6」。開 audience-perf-test 時出件區讀取要量「用了一陣子」的情況（封鎖名單先有上傳的 email、之後才指定退訂欄位，新增的都不到 10%），自動統計保持開著，分 export-stats-fix 修正前後各量一次。下張改契約的 architect 單順手：export.md §6 補「count(*) 得到 0 也算一列都沒有」、journeys.md §4.4 註明事件派發列適用於派發中的任何查詢失敗
- 下一張改軌跡頁的前端單：照 .agent/reports/canvas-message-type-ui.ruling.md 第 3 節改 useDeliveryPages.ts（用 idempotency_key 去重、載入中不重複送、重新整理時舊的載入作廢、錯誤跟著清掉）並補 5 條單元測試；若第 2 次 architect 審查有必修就這張一起做。下一張 designer 單：同檔第 4 節三項文案（已知 N 則沒有送出、還沒載入的步驟說法、載入失敗後的按鈕名稱）。下張 architect 單順手：journey-engine.md §4 補「發送紀錄寫入後不再改變；同一筆不會出現在兩頁」
- 下一張改軌跡頁或審核頁的前端單：照 .agent/reports/canvas-message-type-ui.review.md（APPROVE 6a9ce82）建議 1（紀錄區空狀態跟摘要卡對不上）、2（6 處改壞測試照過，補單元測試）、3（同 ruling 第 3 節）。開 suppression-integration 時：第 1 則被擋、第 2 則還在排隊的實際文案、只有一則在排隊、假後端要用 trace_seq 對應，照同檔「開單接點」。下一張 designer 單：「查不到發送結果。」後面的「另有 1 則」改成「有 1 則」
- export-list-ui 拆成兩張依序開：export-records-ui（匯出紀錄、單筆、下載、出件區）→ export-create-ui（受眾頁標頭、勾選、確認）。先前寫「開 export-list-ui 時」的接點已整理進 .agent/reports/drafts/export-ui-cases.md，之後以那份為準；export-create-ui 用第 1、4、5 節
- export-stats-fix 審查（.agent/reports/export-stats-fix.review.md）：出件區讀取很慢只解決一半，剩下的併進 outbound-reader-fix（取代先前寫的 outbound-readme-fix，負責檔案 tools/outbound/，qa 要寫驗收測試）。開 audience-perf-test 時加量：同檔「開單接點」三項。發版前請 security 判定：更新統計會把約 200 人的識別碼與屬性留在資料庫統計表，名單刪光後仍在（只有資料表擁有者與超級使用者看得到），D-104「180 天後刪除」包不包含。下張 architect 單：export.md §6「建立」補上新的帳號設定。升級與執行若以後分成兩個資料庫帳號，ANALYZE 會無聲略過
- 開 export-create-ui 時：驗收要列編輯者、檢視者直接開 /audience/{id}/export 的整頁說明；假後端沿用 web/tests/acceptance/export-records-ui/fixtures.tsx；組合表在 .agent/reports/drafts/export-ui-cases.md 第 1、4、5 節
- v0.5.0 發版前 export-create-ui 一定要合併：export-records-ui 的「再匯出一次」「再做一次」在那之前會到找不到頁面。下一張 designer 單追認 export-records-ui（.agent/reports/export-records-ui.json 的 open_questions）：移除已不在的帳號、放的對話框遇到 401／403、重新放時發現已放過或帳號不能用的句子；欄位與剩餘時間摘要；「請求編號」與「請求代碼」統一；375 寬欄位很多時要捲動才看到帳號清單
- 開 export-integration、export-create-ui 時：接點照 .agent/reports/suppression-integration.review.md「開單接點」與建議 1、2（假後端 5 處要改成跟真後端一樣、長流程測試自設 60 秒逾時、分頁必須是真的）。uat 要實跑（封鎖名單）：真瀏覽器接真後端走完一次、背景迴圈照自己的間隔跑、收件區帳號用 tools/landing 腳本建立、被封鎖的人經「進入受眾就觸發」進旅程
- outbound-reader-fix（PR #468）接點：開 export-integration 時讀取帳號要用 reader-create.sql 建，需要共用容器就在 support/ 加公開的取得方法、不要再抄反射。開 audience-perf-test 時：帳號用腳本建，在正式的 PostgreSQL 18 上量 100 萬客戶時 100 人的名單、一段 5,000 列與 500 列（注意 JIT），以及 100 萬人名單分段走完要多久；「名單剛做好、統計沒更新」降為確認即可。下張 architect 單：export.md §6「建立」改成五項設定並寫明 enable_nestloop 是為了速度，讀法 3 補「段不要切小，建議 5,000 列以上」。部署注意「沒顯示密碼要調回 notice 再換一次」作廢。#455 合併後可關（請甲方）
- 工具誤判（2026-12-29）：ae pr ruling export-records-ui 說仲裁提到的 web/tests/acceptance、web/tests/unit 不在驗收測試範圍要 amend；那只是仲裁跑過的整套指令，要改的測試都在原本範圍，未加。下一張 designer 單追認（export-records-ui 仲裁）：出件區遇到 401、403 的兩句、「誰讀得到」、登入確認不了的兩句；docs/ui/export.md 補「原按鈕不在時，焦點放到出件區標題」
- 下一張 designer 單追認 export-records-ui 第 1～3 輪的文案（.agent/reports/export-records-ui.json 的 open_questions）；按鈕消失後焦點放哪裡一起定（#471）。uat 目視（匯出紀錄）：下載在 Chrome、Safari、Edge 遇到錯誤回應時留在原頁；人數很多的名單，收回後放著 20 秒，那一列不會再出現；用鍵盤走一次「結果不明 → Esc」「重試」。經驗：有「結果不明」的畫面，開單前先請 architect 把狀態 × 離開方式 × 收到回應的時機窮舉成表，再派 qa 寫測試（export-records-ui 因此多走兩輪）
- 開 export-integration-ui、audience-perf-test 時：接點照 export-integration-api 第 1 次 architect 審查（.agent/reports/export-integration-api.review.md「開單接點」，之後追加到派工單檔尾）。重點：假後端的「製作中」由測試決定何時做好，不可用計時；用腳本建帳號時容器從 SharedContainers.postgres() 拿。uat 要實跑：把 CDP_EXPORT_CSV_RETENTION 調成幾分鐘，等它真的過期，看下載按鈕與說明；從另一台機器或外部工具用腳本建的帳號讀一次名單（測試沒有走加密與 pg_hba.conf）
- 2026-12-29 export-integration-api 已合併（PR #473）：布告欄驗收條件 4（匯出部分）、5、6 的後端已由真流程證明，畫面留給 export-integration-ui 與 uat。#470 三處已改好可關（請甲方）；backlog #475（舊測試沒比對錯誤碼）。跑過舊版收回區塊的開發環境，pg_advisory_unlock_all 仍是收回狀態，正式環境不受影響
- 經驗（export-create-ui 第 1 次審查）：有「結果不明」的畫面，開單時的窮舉表要多一格「回應剛到、畫面還沒更新完時按 Esc」。測試的按鍵包在 act 裡抓不到，要在 act 外面送。寫入狀態一律走同一個函式、讀取一律讀 ref。uat 要在真瀏覽器試：切斷網路後送出、連按 Esc，頁面要留著「不確定」。開 export-integration-ui 時：流程、假後端注意事項、不必重複的，照 export-create-ui 第 1 次 architect 審查「開單接點」（之後追加到派工單檔尾）
- 下一張 designer 單追認 export-create-ui（.agent/reports/export-create-ui.json 的 open_questions）：定案標〔新〕的文案、「這次沒有開始製作。可以再按一次。」、設計稿沒畫的四個樣子、屬性說明小字；百萬級人數在 768～1440 換成兩行（欄寬 7em）；被 409 擋、開框取消後又換版時上方與右欄的說法；docs/ui/export.md 的「AUDIENCE_NOT_FOUND 回列表」改成定案列 5。uat 目視：768、1024 右欄主按鈕只佔半寬、太長的請求編號換行（連按 Esc 前端已在真瀏覽器試過，不用再做）
- ui-ratify 合併後的排程（architect 拆單建議，.agent/tasks/ui-ratify.md 檔尾第 1 次審查）：ratify-journey-ui（畫布、審核、旅程進度、流程圖、app.css；ui-ratify 合併後可開）與 ratify-forms-ui（放行、封鎖、欄位、匯出、受眾、登入；另等 PR #481）檔案不重疊、可同時做；WA/entry-hold-ui/ 兩張都有用到，開單要列到檔案。一張 architect 單 contract-tidy-2：journeys.md §4.2 補 A1 兩種例外（文字已寫好）＋布告欄各處「下張 architect 單」順手項目；合併後開後端小單改 JourneyDependencyCheck。entry-hold-ui 審查建議 3～5 已由 PR #459 做完，不用再排
- v0.5.0 uat 名單匯出的清單照 .agent/reports/export-integration-ui.review.md「還有什麼只能由 uat 確認」（9 項：串接、三個人數一致、角色、兩位管理員的紀錄、三種瀏覽器下載、期限調短、另一台機器加密讀出件區、真的斷網後查結果、目視）。版面與文案等 ratify-journey-ui、ratify-forms-ui 合併後再看。Safari 登入 cookie 只走 https，本機先試登入。開 ratify-forms-ui 時：同檔建議 1～3 一起做
- 2026-12-29 名單匯出全部合併（後端 #449 #453 #468 #473，前端 #469 #476 #481）。開 ratify-forms-ui 時另帶 .agent/reports/export-integration-ui.qa.md 建議 1（同一句寫兩次的兩種順序，跟審查建議 2 同一處）、2（假後端時間）、3（註解）
- 效能測試的量測清單已合成一份：.agent/reports/audience-perf-test-plan.md（27 項，建議拆三張），取代布告欄各處「開 audience-perf-test 時」的備註。發版前一定要有結果：1、2（升級時間）、3（人數與樣本）、13（指定退訂欄位時客戶寫入等多久）、16（#408）、18（100 萬人預覽）、26（出件區整份讀完）。開單前先定誰來跑（make perf 要 .env，agent 讀不到），等 architect 審查 PR #484 時一起給建議
- 效能測試改成開 1 張 audience-perf-release（backend，full；負責檔案 tools/perf/**、docs/perf/v0.5.0.md），由 agent 跑、甲方不用跑：另開 tools/perf/compose.yaml＋假值的 tools/perf/perf.env，不讀 .env、不掛 docker socket、不開 port、Maven 快取用自己的 volume。開單接點照 .agent/reports/submit-check-contract.review.md「誰來跑」「最少開幾張單」；發版前必要項改成 1、2、3、5、6（縮小版）、18、26（取代前一則）。第一步先查 Docker 分到多少記憶體（至少 8 GB）並確認守衛放行。寫腳本可跟其他單同時做，真正在量時不能有其他 agent 跑測試、電腦不能休眠。#408 看第 5 項結果再決定。v0.5.0 部署注意：升級後不要再跑舊版；指定退訂欄位在離峰做
- 開三張前端單（ratify-journey-ui、ratify-forms-ui、ratify-trace-ui）時：列、負責檔案、測試照合併後的 docs/ui/ratify-v0.5.0.md 1.1、1.2、1.4；背景照抄 .agent/tasks/ui-ratify.md 檔尾第 2 次審查的「開單接點」（純函式、窮舉狀態、容易漏）與仲裁檔第 3 節（A15-3 做法）；驗收測試一律列到檔案；forms、trace 的目視排在 journey 合併後。ui-ratify 合併後把 L-1～L-9 開 backlog（L-8 併入 #471）。工具摩擦（2026-12-29）：視覺評審的瀏覽器操作卡住 40 分鐘沒有回報，之後派有瀏覽器的 agent 時限定時間，並看輸出檔有沒有在動
- 效能測試小資料量結果（docs/perf/v0.5.0.md，分支 chore/audience-perf-release）：單人受眾判斷第 95 百分位 2.2 秒，原因是 PostgreSQL JIT 編譯，關掉後 5～9 毫秒 → 發版前開後端單修（AudienceMembership 的 savepoint 內關 jit、查完還原），範圍等 JIT 對照結果。#408 目前不需改，大資料量量完定案。第 17 項（1 萬筆推進失敗時挑下一筆 4.2 秒）與延後項目開 backlog。跑大資料量前：先停共用開發環境的 cdp 容器（要甲方同意），電腦不可休眠
- ui-ratify 已合併（PR #482），延後項目開了 backlog #493（其他畫面的「不確定有沒有成功」）、#494（6 個小問題，含併入 #471 的焦點）；效能延後項目 #490、#491。下張 architect 單把「後端連線一律 jit = off」記進 docs/design/audience.md（member-check-jit-fix qa 建議 3）。v0.5.0 部署注意：若部署時另外設定連線池的初始化語句，要保留 set jit = off
- 下一張 designer 單（ratify-trace-ui）：docs/ui/enrollment-trace.md「狀態與互動」的 404 改成「請求編號」；取消原因三種混在一起時，括號內兩個數字加起來小於總則數要不要補句；A12-4 補「手上混有不同結果時 N 只算那一句講的那一種」。uat 目視：旅程進度頁 375 寬較長句子的斷行、數字與單位不拆行
- uat 要看（旅程進度頁，.agent/reports/ratify-trace-ui.review.md「開單接點」7 項，等 ratify-journey-ui 合併後）：四種寬度的長句與數字不拆行、一筆進度超過 50 則訊息時三處數字一致、載入途中按重新整理、斷網後重試、剛排入還沒處理完的訊息、404 寫請求編號。下一張 designer 單評估：旅程剛走完的幾秒內就寫「請聯絡技術人員」，要不要改成請人稍後重新整理
- 做 #493 時一起定（ratify-forms-ui qa）：指定退訂欄位、移除、標記封鎖的對話框關掉再打開後，要不要記得先前那一次結果不明；現在只有放行、解除、整批解除會記得，標記封鎖重開後遇到 404 會寫「沒有加入」。manager 2026-12-29 裁定 ratify-forms-ui 照現況、不擴大範圍
- uat 要看（放行、封鎖、匯出、受眾，.agent/reports/ratify-forms-ui.review.md 第 6 節 10 項，等 ratify-journey-ui 合併後）：匯出上方兩段與右欄底色、三種放行對話框、改型別被擋、指定退訂欄位的藍底提示、只用鍵盤移除與復原、Safari 的「⋯」、真的斷網與後端 5xx、換頁進等待放行不會閃很多次、生日條件用真資料。下一張 designer 單：請求編號兩種寫法要不要統一；「不篩選了」按下後焦點不見（併入 #471）
- 發版前請 security 一起看（ratify-journey-ui 仲裁）：審核頁的差異表會寫出條件的值，可能是個資；檢視者以上本來就讀得到草稿與版本，權限沒有放寬。下一張 designer 單：把仲裁檔第 4 節（A5-4 與三處補句）貼進 docs/ui/ratify-v0.5.0.md；第一次送審沒有上一版時「這次有沒有換版本看不出來」要不要改短；受眾條件句讀不到的說明
- 開 #502 時：接點與窮舉表照 .agent/reports/ratify-journey-ui.review.md 第 8 節；範圍加上建議 1（節點與旅程設定同時改時，審核頁完全沒提再次進入、達標、隨時退出有改），順手做建議 5（補 3 條單元測試）、6（4 處收成一份）。要先由 designer 定句子。uat 要看（畫布與審核頁）：同檔第 8 節 10 項。下一張 designer 單：同檔建議 2～4。contract-tidy-2：同檔建議 7（is_control 省略、null、false 都不是對照組；選填設定寫 null 等於省略）
- 開 #502 時另加（ratify-journey-ui qa，.agent/reports/ratify-journey-ui.qa.md）：建議 1（第 5 節前六條各補一條測試）、建議 2（比較兩格是否一樣時不含受眾名稱與版本）、建議 4（節點 ID 相同但種類換掉也要列為修改）。下一張 designer 單：A/B 加、拿掉對照組要不要寫出「對照組」
- v0.5.0 uat 的項目已合成一份：.agent/reports/drafts/uat-v0.5.0-plan.md（三輪），取代布告欄各處「uat 要看／要實跑／目視」的備註；環境用獨立的 uatcdp 容器與假設定，伺服器由 manager 開關（這樣不會留下關不掉的程序），不碰甲方的 cdp
- uat v0.5.0 第一輪（docs/uat/v0.5.0.md）：驗收條件 1～3 PASS；blocker 0、major 2（F-1 README 指令，manager 已改成 make demo-customers；F-3 受眾列表人數與名稱沒對齊）、minor 9。三輪跑完後把要修的合成一張前端單，不要一輪開一張；F-5～F-7、F-9 的文字要先由 designer 定
- uat v0.5.0 第二輪（docs/uat/v0.5.0.md）：驗收條件 4～6 本機能測的部分 PASS；blocker 0、major 0、minor 1（F-12 高度敏感的說明沒講不能匯出）。第三輪拆兩段：前半 B7、斷線、鍵盤、各審查的操作項目進行中；後半 四種寬度版面、backlog 可否關閉、甲方驗收清單
- uat v0.5.0 第三輪前半：B7、斷線、鍵盤、各審查的操作項目 PASS；blocker 0、major 0、minor 3（F-13～F-15）。累計 major 1 待修（F-3）、minor 13。留到修正後重測再做：恢復入口對話框、真後端 5xx、backlog #351 #354 #355 #356 #361～#365 可否關閉、甲方驗收清單。後半（四種寬度版面）進行中
- uat v0.5.0 三輪完成（docs/uat/v0.5.0.md）：驗收條件 1～6 本機能測的都 PASS；blocker 0、major 4（F-1 已改好；待修 F-3 列表沒對齊、F-16 旅程進度清單 375 水平捲動、F-17 手動排版後唯讀圖誤畫迴圈）、minor 19。先開 uat-fix-ui（designer 定案），再兩張前端單，修完重測並寫甲方驗收清單。測試用容器 uatcdp 先停著（資料留給重測），重測完 down -v
- 甲方驗收時請看：匯出 CSV 的「是或否」欄位寫 true／false（契約 export.md §4 的規定），要不要改成「是／否」，看收檔的是人還是系統（backlog，出自 uat 第二輪與 uat-fix-ui B-4）
- uat 重測要看（uat-fix-ui 第 2 次審查）：手動排成上下兩排的迴圈，其中一張再接到右邊別排的卡，在旅程頁與旅程進度頁各看一次；CDP_EXPORT_CSV_RETENTION 調短等它真的到期，切到別的分頁再回來；受眾頁 1024 的標頭；五組以上高卡片、兩個出口接同一目標的流程圖
- 開 uat-fix-journey-ui、uat-fix-forms-ui、uat-fix-export-expiry-ui 時：接點照 uat-fix-ui 第 2 次 architect 審查「開單接點（完整版）」（.agent/tasks/uat-fix-ui.md 檔尾追加），另照仲裁檔第 6 節改三處：旅程類要窮舉的欄距加 48、數字對規格「算好的數字」；點狀線跟實線的檢查排除規格「不處理」列的；「容易漏」加一條「隔壁的距離是連續算的，不是 52 以內就 24」
- 做 #508 時一起（uat-fix-ui 第 3 次審查建議 5）：findLoops 改成照出口順序走（targetsInOrder），否則存檔再載入後點狀線可能換到另一條。下一張 designer 單順手：docs/ui/canvas-interaction/index.html 423 行的註解指到新規格。工具誤判（2026-12-30）：guard_bash.py 把 architect 用 Bash 讀 task.py 當成執行流程指令擋下
- 2026-12-30 甲方同意 #502 放進 v0.5.0（範圍已更新）：拆兩張依序做。設計單 review-diff-ui（designer）草稿在 .agent/reports/drafts/review-diff-ui.md、項目清單在同目錄 review-diff-items.md，跟 uat-fix-ui 都改 docs/ui/，等 PR #505 合併後開；前端單等設計合併，而且跟 uat-fix-journey-ui 都改 ReviewPage.tsx，要排在它後面
- 下一張 designer 單（uat-fix-journey-ui qa）：docs/ui/uat-fix-v0.5.0.md 1.2 說不管哪種按鈕停用都同一種樣子，但樣式沒涵蓋原生 disabled 的 .danger-solid、.link、錯誤框裡的次要按鈕、.hold-bar 裡的按鈕，也沒寫 aria-disabled 的選中分段按鈕、disabled 同時 btn-busy。manager 2026-12-30 核對程式目前沒有這些用法，這張照規格的樣式做，qa 驗證時不算問題；以後要用到再補。注意：$TMPDIR 是所有 agent 共用的，派工時要求各自用專屬子目錄
- 開 #502 前端單（review-diff-ui 的下一張）時：接點照 .agent/tasks/review-diff-ui.md 檔尾第 1 次 architect 審查第 7 節（下一輪若有更新以新的為準），一張做完、排在 uat-fix-journey-ui 合併之後。uat 要看：送審期間用管理金鑰建立新版本，審核頁有沒有說比的不是線上那一版。下張 architect 單：docs/domain/rules.md 165 行寫 goal.window 存而不用已過時，契約 journeys.md 174 行的設定清單補 goal.window
- 做 #508 時一起（uat-fix-journey-ui 第 1 次 architect 審查建議 2、3、4、8，.agent/tasks/uat-fix-journey-ui.md 檔尾）：三張卡以上的某些排法點狀線會被蓋超過三成，先由 designer 決定改走法還是寫進「不處理」；12 跟 24 在 card.ts 取名；有存位置的判斷抽成一份；兩個迴圈進不同目標又走同一段時點對不齊。更正：app.css 的 .eh .nm p 還有人用（AudienceForm.tsx 的標頭），不要刪
- v0.5.0 發版前再開一張小單把 minimatch 升到 11.0.31 以上（GHSA-j45f-28x4-x885，低度，上游 2026-12-29 公布，OSV 還沒收；收進去後所有 PR 的 Security 會再變紅）。11.0.31 發佈不到一天，2027-01-01 之後開；同屬 D-009，不用問甲方。之後修相依漏洞的單，除了 OSV 也要查套件自己的公告頁（.agent/reports/deps-minimatch-vuln-fix.review.md）
- 下一張 designer 單順手：docs/ui/uat-fix-v0.5.0.md 2.3 補上匯出到期的 8 項裁定（.agent/tasks/uat-fix-export-expiry-ui.md 檔尾追加），規格與程式才一致
- #502 前端單草稿在 .agent/reports/drafts/review-diff-web.md（取代前面兩則開 #502 前端單的備註），等 PR #513、#514 合併後開；接點照 .agent/reports/review-diff-ui.review.md 第 6 節。uat 要看：退回再送審後「送審之後又上線」的提示要消失、退出條件對調看得出順序有影響。下一張 designer 單：同檔第 5 節 4 項補進規格、設計稿 e-order 加粗
- uat 重測後若還要開修正單，一起做（都不擋發版；PR #515 的 architect 與 qa 建議，.agent/reports/uat-fix-forms-ui.review.md、.qa.md）：say.ts 的「最近」「未來」改回粗體（跟設計稿一致）；連續兩條的期間都沒填時第二條也要寫缺期間；上傳換編碼清掉訊息補測試。沒有開單就併入 #493。防重複送出集中到 useSubmit.ts、onEnter 的型別、刪掉 say.ts 的 untouched 排進 #493
- 小單草稿 .agent/reports/drafts/uat-fix-followups.md（fast，取代前一則「uat 重測後若還要開修正單」的前三項），等 PR #515、#522 合併後開，可跟 review-diff-web 同時做。uat 重測匯出到期：做法與 10 項照 .agent/reports/uat-fix-export-expiry-ui.review.md 第 5 節（名單到期要在 uatcdp 直接改期限；第 5 項休眠 agent 測不到，改由單元測試）。下一張 designer 單：到期後舊的下載提示要不要收掉（同檔建議 3、4）
- 合併順序：設計單含 docs/ui/ 的 .html、.css 時，ae pr merge 不當成只改文件，合併後其他已綠的 PR 都要重新 sync、重跑 CI（2026-12-30 先合 #513，#514、#515、#522 各多跑一輪）。之後有前端 PR 在等合併時，設計單排最後，除非有下一張單在等它
- uat 重測清單在 .agent/reports/drafts/uat-v0.5.0-retest.md，取代布告欄各處「uat 重測要看」的備註。重測一（旅程、表單、匯出）等 PR #522 合併就做；重測二（審核頁、版面、甲方驗收清單）等 review-diff-web、uat-fix-followups 合併後做
- 下一張 designer 單（review-diff-web 審查建議 2、7、8，.agent/reports/review-diff-web.review.md 第 5 節）：只有 API 做得到的三種舊資料在審核頁的寫法（退出條件用 attribute 包一組、必填出口沒接、讀不懂的時間）。下一張動到審核頁的前端單：同檔建議 1、3～6。發版前請 security 一起看：審核頁會寫出隨時退出條件的值與描述全文，值可能來自高度敏感欄位（同檔第 6 節）
- uat v0.5.0 重測一（docs/uat/v0.5.0.md 檔尾）：F-1～F-23 沒有仍在的；新發現 blocker 0、major 3（F-25 再等一輪被線劃過、F-27 被略過時被截斷、F-29 鎖住的畫布已選那格仍藍底）、minor 5（F-24、F-26、F-28、F-30、F-31）。九個舊問題 #351 #354 #355 #356 #361～#365 判可以關，請甲方關。等剩下的 R5、R3 第 1、2、7 項、R7 測完，合成一張前端單修；另看 F-29 那張截圖：畫布教學提示捲動後蓋在上方選單列上
- uat v0.5.0 重測一續（docs/uat/v0.5.0.md 檔尾）：後端斷線時送審、匯出、放行不會重複送出；新發現 F-32 major（768 畫布提示蓋在選單列上）。PR #525 三點沒驗到（網頁服務還是舊內容），併入重測二並先重啟網頁服務。F-24～F-32 合成一張 uat-fix-round2-ui（草稿在 .agent/reports/drafts/），等 PR #526 合併後開。重測二另補：黃、藍訊息框、六位數人數、手機名單真的送出、RabbitMQ 停住時的送審與放行、欄位管理長欄名
- 下一張 designer 單：review-diff-web 第 2 輪審查新建議 9、10（.agent/reports/review-diff-web.review.md 第 3 節，規格 2.4 補三種寫法、空的群組與只有空白的值）；下一張動到審核頁的前端單：同檔新建議 11、第 4 節沒做的 3、5，與 .agent/reports/review-diff-web.qa.md 的建議。工具摩擦（2026-12-30）：ae pr merge 在 git pull 時網路斷線，合併其實成功、本機分支先被 hook 清掉，再跑一次會報 unknown revision，但 develop 已更新、狀態已記成合併，不用再處理。另：ae task amend 只有放在 drafts/ 的檔能改負責檔案範圍
- uat v0.5.0 重測二前段（docs/uat/v0.5.0.md 檔尾）：審核頁 S1～S3 全部 PASS。F-33 併入 uat-fix-round2-ui；F-34（major，v0.3.0 就有：旅程頁與旅程進度頁的流程圖沒標是／否，規格 journey-platform.md 43 行有寫）等甲方決定放 v0.5.0 或 v0.6.0。uat-fix-round2-ui 另加：旅程進度頁「接下來」只列確定會走到的步驟（#301 F-53）、停在等事件時的摘要句。最後一輪 uat 還要補：匯出單筆頁到期、黃藍訊息框、六位數人數、手機名單真的送出、RabbitMQ 停住時的送審與放行、長欄名、受眾換版本那一句
- uat v0.5.0 重測二中段（docs/uat/v0.5.0.md 檔尾）：手機名單真的送出（驗收條件 4）、受眾換版本那一句、RabbitMQ 停住時的送審與放行、匯出單筆頁到期自己換，都 PASS；F-35（電腦反覆睡眠時匯出頁到期沒馬上換）uat 報 major，manager 降為 minor 進 backlog #529。最後一輪 uat 還要補：黃藍訊息框、六位數人數、欄位管理與「已處理」清單長欄名、RabbitMQ 恢復後再送一筆新訊息；測時間相關的項目前先讓電腦不休眠。uat 的前後端服務已停，uatcdp 容器留著；等事件期限欄位跟契約不一致開 #528
- 最後一輪 uat 清單在 .agent/reports/drafts/uat-v0.5.0-final.md（取代 uat-v0.5.0-retest.md 的 S4～S6），等 PR #530 合併後做。PR #530 第 2 輪只改 5 處（.agent/tasks/uat-fix-round2-ui.md 檔尾），審查留下的少見情況開 #531。v0.6.0 第一批建議帶上 #407（在條件面板按鈕上按 Delete 會刪掉整個節點，v0.3.0 就有，不在 v0.5.0 範圍）
- 2026-12-31 F-34（流程圖分支線旁標「是／否」）排到 v0.6.0，已開 backlog。效能量測不能跟甲方驗收或 uat 同時跑（Docker 記憶體 7.65 GiB，量測要用約 7.3 GB，而且數字會失真）；順序建議：最後一輪 uat → 晚上量測 → 甲方驗收。這台電腦接電源時不會自動休眠，用電池時 1 分鐘就休眠
- 2026-12-31 甲方同意：今晚效能量測時可以暫停他的 cdp 開發環境容器（用 stop，資料保留，量完開回來）。開始前確認：最後一輪 uat 已停、uatcdp 也先停、沒有其他 agent 在跑、電腦接著電源、螢幕沒闔上
- 做 #508 時一起（PR #530 第 3 輪審查與仲裁，.agent/tasks/uat-fix-round2-ui.md 檔尾）：手動排版時「再等一輪」的字底蓋住箭頭（約 1.8% 的圖，位置由 route.ts 決定）；兩張卡接回同一張、客戶走前面那條時共用段被灰線蓋住（挖空做好後可改成走過的線最後畫）；兩條迴圈共用走道時繪製順序。做 #533 時一起：A/B 分組出口名重複或空白時，移除第 1 組有殘影、下一步接不到（只有 API 做得出來）
- 2026-12-31 v0.5.0 資安審查拆兩份：a（資料庫、外部帳號、條件轉 SQL、名單匯出與保留）讀完 V15～V22 與 6 支帳號腳本後，一則回應被安全分類器中止，沒有任何結論（docs/security/v0.5.0-a.md 是 INCOMPLETE），未重試，等甲方決定怎麼補；b（權限、個資、前端、套件）進行中。a 補完之前不可發版。#454、#439、#443、統計表殘留樣本、出件區看得到的列數、#362～#365 都還沒有資安結論
- v0.5.0 部署注意（發版前告訴甲方，要加進 docs/uat/v0.5.0.md「上線前要做的事」）：升級前跑 #540 的唯讀查詢兩次（部署前幾天、停掉舊版後起新版前），0 列就不用處理；有線上版本就先發修正版本，還有人在走的受眾條件旅程要等走完或停止。高度敏感欄位的後續檢查在 #541。兩個修正（PR #538、#539）合併後：uatcdp 清空重建，請新的 uat 照甲方驗收清單從頭連著實走一次、重測手機選單 667×375 與 375×600，改好清單再交給甲方
- 下一張動到這些檔的前端單順手（mobile-menu-fix qa，.agent/reports/mobile-menu-fix.qa.md 第 5 節）：LiftFlash.tsx 21、31 行客戶英文名字前後沒有空格；spacedName 只認 A～Z 與數字（José、Émile 只有一側有空格）；exports/model.ts 的 noIdentifierText 改用 spacedName；menu-scroll 測試補「.menu 不可有定位」
- 2026-12-31 uat v0.5.0 全部完成（docs/uat/v0.5.0.md 三段都 PASS，新發現剩 minor #536）：甲方驗收清單 18 項已照全新環境實走、改成實際畫面，可交甲方；F-36、PR #538 重測 PASS。uatcdp 已停、資料留著（門檻 5、CSV 7 天），發版後再 down -v。剩下：資安 A 份等甲方決定、效能量測 21:57、minimatch 小單（2027-01-01 後）、資安重審到最新 develop
- 2027-01-01 甲方同意：資安 A 份拆三小份重審（受眾條件轉查詢／名單匯出與到期刪除／外部帳號與升級腳本），效能量測跑完後派；任一份再被安全分類器中止就停在那份、改整理檔案與問題請人審，不重試。效能量測 02:13 開始（cdp 已 stop，量完要開回來）；甲方早上起來做驗收，之前要把 cdp 開回並確認 healthy
- 2027-01-01 大資料量量測完成（PR #542，docs/perf/v0.5.0.md）：升級停機約 7 分鐘（V16 占 6 分 25 秒）、#408 不用改、製作 100 萬人名單 124 秒都通過；100 萬客戶時受眾人數（含送審畫面）17～23 秒、條件多的樣本 14 秒、匯出預覽 11～15 秒，都超過預設 10 秒回 503 → 先請 architect 定做法再開單，發版前處理。每份百萬人名單約 1.35 GB、保留 180 天，磁碟要算進去（要加進「上線前要做的事」）。cdp 已開回
- 2027-01-01 資安 A1 份（受眾條件轉查詢，docs/security/v0.5.0-a1.md）又被安全分類器中止，INCOMPLETE、5 題都沒有結論；照甲方同意的做法不重試，改請人審，清單在 .agent/reports/drafts/security-a1-human-review.md。A2、A3 份進行中。A1 補完前不可發版
- 2027-01-01 資安 A2 份（名單匯出、封鎖比對、到期刪除，docs/security/v0.5.0-a2.md）也被安全分類器中止，INCOMPLETE、7 題都沒有結論；不重試，改請人審，清單在 .agent/reports/drafts/security-a2-human-review.md。A3 份進行中
- 2027-01-01 資安 A3 份（外部帳號與升級腳本，docs/security/v0.5.0-a3.md）也被安全分類器中止，INCOMPLETE、7 題都沒有結論；不重試，改請人審，清單在 .agent/reports/drafts/security-a3-human-review.md。三份都改人審，等甲方指定誰審；補完前不可發版。人審的結果要收進 docs/security/v0.5.0.md（ae release open 會檢查）
- 開發版 PR 之前再查一次 minimatch 有沒有 11.0.32 以上：architect 審 PR #544 時發現上游還有一條沒公布的同類問題（只影響開發時的 lint，不進產品），公布後 Security 可能再變紅；有新版就再開一張同樣的小單，沒有就照常發版（.agent/reports/deps-minimatch-advisory-fix.review.md）
- 等甲方核可 PR #546（audience-count-timeout-contract）：人數、樣本、匯出預覽的計算上限 10 → 45 秒；qa、architect 都確認 D-038、D-106、D-108 內容沒變；一併告訴甲方：spec 06 第 277 行寫人數預估 p99 < 2 秒、允許抽樣，現在是精確計數，大資料量做不到。核可後：ae pr approve → merge → 開 audience-count-timeout-fix（草稿在 .agent/reports/drafts/，要等 PR #542 合併）→ 大資料量重量要再停一次 cdp（先問甲方）。發版後 backlog：等超過 5 秒的說明與取消前一次請求（前後端都要改）、百萬以上改彙總（判定檔第 8 節）
- 2027-01-01 PR #542 的 Check 連兩次紅，不是這張單的問題：收件區重試測試 RetryAfterWaitAcceptanceTest 會被前一個測試類別留下的等待列擋住（測試的重試間隔是 0，匯入程式一直取到同一列），類別順序不同就時好時壞；正式設定間隔 1 分鐘，不受影響。已開 landing-retry-flaky-fix（fast，#547），#542 同時重跑失敗的那一項；重跑過了就先合併 #542
- 2027-01-01 PR #542（效能量測）、#548（收件區重試測試）已合併；人數逾時的兩張 backlog 已開 #549（等待說明、取消前一次、兩種逾時分開寫）、#550（百萬以上改彙總或定時算好）。開 audience-count-timeout-fix 只等甲方核可 PR #546，草稿已補審查的接點。下次動到 field-registry-api 測試時順手：FieldBase 的測試中途失敗會留下等待列，同庫後面的事件列最多卡 1 小時（PR #548 qa 建議）
- 2027-01-01 甲方核可 PR #546（計算上限 45 秒），已合併；audience-count-timeout-fix（#551）已開，派 qa A 中。取代前面「等甲方核可 PR #546」那幾則。後端修好、合併前要做大資料量重量：再停一次 cdp 約 25～60 分鐘，要先問甲方，而且不能跟甲方驗收同時。甲方驗收期間（主目錄 develop 可能正開著服務）合併後端單前先問一聲
- 2027-01-01 PR #552（audience-count-timeout-fix）：qa PASS、architect APPROVE de1ca27，必修 0；等 CI、等甲方給重量時段（cdp 停約 1.5 小時，超過 2 小時就停下先還 cdp；小資料量預跑約 20 分鐘與建置不用停 cdp，但避開甲方驗收）。順序與接點照 .agent/reports/audience-count-timeout-fix.review.md。重量後：docs/perf/v0.5.0.md 結論表第 3、6、18 項一起改；docs/uat/v0.5.0.md「上線前要做的事」第 3 點補 CDP_AUDIENCE_ESTIMATE_TIMEOUT 可不填、要填就帶單位且不超過 45 秒，已知限制補「100 萬客戶約等 10～25 秒、同時超過 4 個會先看到算太久」（甲方驗收中，先不要動這個檔）。backlog：4 份時間設定的解析收成一份，順便決定舊設定要不要也擋沒帶單位的數字
- 2027-01-01 PR #552 的 Check 紅：2,451 個測試只有 EstimateTimeoutAcceptanceTest 一個失敗，測試準備資料時用了平台沒有的比較方式 NOT_EXISTS（契約是 IS_NULL），跟程式無關；已派 architect 仲裁，之後 qa A 修測試、重新 lock、跑 CI
- 2027-01-01 PR #552：仲裁 TEST_WRONG（只有一行，已修並重新 lock 36afb21），後端重新交件 1b1042a（只加單元測試與註解），CI 重跑中。qa B 與 architect review 已對 de1ca27 通過但沒有 record；等大資料量重量的結果 commit 後，再各派一位新的看 de1ca27 之後的差異，一次 record、合併，不要現在先跑一輪
- 2027-01-01 PR #552（audience-count-timeout-fix）大資料量重量全部通過（docs/perf/v0.5.0.md，cdp 停 31 分鐘已開回）；qa PASS、architect APPROVE e9ad136 已 record、CI 全綠，只等甲方回覆可不可以合併（他驗收時主目錄可能開著服務）。取代前面 PR #552 的幾則。合併後：board done → 照 .agent/reports/audience-count-timeout-fix.review.md 的句子補 docs/uat/v0.5.0.md（已知限制、上線前要做的事第 2、3、8 步、刪「還沒定案」的效能那點）；時間設定解析收成一份已開 #553；下一張 architect 單與下一張有 migration 的後端單（升級時自動 ANALYZE event）要帶的內容在同檔第 5、6 節；docs/perf 的 5 項小修併入 #491
- 2027-01-01 甲方核可並已合併 PR #552；docs/uat/v0.5.0.md 的已知限制與上線說明已補，資安人審清單 A1、A2 已改成看含 PR #552 的最新 develop。v0.5.0 程式單全部完成，發版前剩：甲方驗收 18 項、資安三份人審（甲方指定人選）、全部程式定案後資安補看差異並合成 docs/security/v0.5.0.md、再查 minimatch 新版、README 版本表加 v0.5.0。下一張 architect 單的文字在 .agent/reports/audience-count-timeout-fix.review.md 第 6 節
- 2027-01-01 minimatch 上游公布中度漏洞 GHSA-58cg-cf7x-xrp8（11.0.31 以下，11.0.33 修好，只影響開發工具、不進產品）：發版前要升。11.0.33 發佈還不到一天，比照前次等滿一天，2027-01-02 06:00 之後開單，草稿在 .agent/reports/drafts/deps-minimatch-tokenizer-fix.md；取代前一則『再查 minimatch 新版』
- 2027-01-02 甲方核可並已合併 PR #555（minimatch 11.0.33），取代前一則 minimatch 備註；v0.5.0 程式單全部完成。開發版 PR 當天再查一次 minimatch 公告頁與新版 commit 訊息，有新的已修版本再開一張小單，沒有就照常發版（.agent/reports/deps-minimatch-tokenizer-fix.review.md）。甲方驗收進行中（2027-01-01 晚上開始）：主目錄 node_modules 還沒重裝，等他關掉 make web-dev 再跑 ae check-env setup，之後才能開下一張單
- 2027-01-02 甲方驗收 v0.5.0 PASS（18 項全勾，docs/uat/v0.5.0.md）。第 14、15 項甲方請 manager 代查：帳號建立、放出、收回都有紀錄；收回後沒有再放一次，所以第 15 項當下讀到 0 而不是 31。用資料庫核對，重新放出會是 31 位（少的是 demo-c007），功能正確、不用重驗。甲方沒有寫 #506 的決定，維持 true／false。發版前只剩：資安三份人審（等甲方指定人選）→ 資安對最新 develop 補看差異並合成 docs/security/v0.5.0.md → README 版本表 → 開發版 PR

## 注意事項（踩過的坑）

- （無）
