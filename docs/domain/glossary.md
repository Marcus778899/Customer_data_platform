# 術語

<!-- 中英對照與程式命名；畫面用語以「畫面」欄為準（D-079、D-080）。規則細節見 rules.md -->

| 術語 | 程式命名 | 畫面 | 定義 | 來源 |
|---|---|---|---|---|
| 旅程 | `journey` | 旅程 | 一組自動化流程；有生命週期狀態（`DRAFT`／`ACTIVE`／`ABORTED`） | spec 03、`journeys.md` §1 |
| 版本 | `journey_definition`、`version` | 版本 | 核准後建立、不可變的旅程內容；新進入的客戶綁定當下最新版本 | spec 03 §1、D-056 |
| 草稿 | `draft`、`revision` | 草稿 | 尚未發佈、可編輯的內容；每存一次 `revision` +1；一個旅程最多一份 | `journeys.md` §3 |
| 送審／核准／退回／撤回 | `submit`／`approve`／`reject`／`withdraw` | 送審／核准／退回／撤回 | 草稿發佈的審核動作，見 rules.md「審核」 | D-056、D-060 |
| 審核紀錄 | `Review`（`journey_review`） | 審核紀錄 | 每次送審一筆，終態後不可改、不可刪 | `journeys.md` §3.2 |
| 帳號稽核紀錄 | `UserAudit`（`app_user_audit`） | （無畫面） | 帳號建立、角色變更、停用／啟用、管理員重設密碼的紀錄；與「審核紀錄」（旅程送審）不同 | D-098、rules.md「帳號稽核」 |
| 停止 | `stop`、`ABORTED` | 停止 | 旅程終止，不可恢復；不經審核 | D-060、rules.md「停止」 |
| 刪除旅程 | `DELETE /journeys/{id}`、`deleted_at` | 刪除旅程 | 移除從未發佈的旅程（含草稿）；與「捨棄草稿」（只丟草稿、旅程還在）不同 | #276、rules.md「刪除旅程」 |
| 取消原因 | `cancel_reason`（`JOURNEY_STOPPED`／`ENROLLMENT_ENDED`） | （由 designer 定） | 訊息未送出就被取消的原因：旅程停止，或客戶中途結束 | `journey-engine.md` §2、rules.md「停止」「中途結束」 |
| 旅程進度 | `Enrollment` | 旅程進度 | 一位客戶在一個旅程版本中的一次參與 | D-079 |
| 軌跡 | `trace`（`node_trace`） | 經過的步驟 | 旅程進度依序經過的節點與原因 | journey-engine §4 |
| 節點 | `node` | 步驟 | 旅程圖上的一格；型別見 rules.md「節點」 | spec 03 §4、spec 04 |
| 出口 | `outputs`、`out_port` | （依節點：是／否、發生／逾時、組別） | 節點往下一步的連線名稱 | spec 03 §4 |
| 分支節點 | `ConditionNode`、`SplitTestNode`、`WaitForEventNode` | 條件判斷、分流、等待事件 | 有兩個以上出口的節點 | `journeys.md` §4 |
| 匯流 | `MergeNode` | 匯流 | 把多條分支接回同一條 | `journeys.md` §4 |
| 目標 | `goal`、`GoalNode`、`GOAL_MET` | 達成目標 | 客戶完成指定事件即結束並記為達成 | spec 03 §3 |
| 全域退出 | `global_exit`、`EXITED` | 提前離開 | 任何時候符合條件即離開旅程 | spec 03 §3 |
| 重入 | `reentry`、`dedup_key` | 重複進入 | 同一客戶能否再次進入同一旅程 | spec 03 §3、spec 02 §6 |
| 節點統計 | `node-stats` | 各步驟人數 | 每個節點的進入人數、停留中人數、各出口人數 | `journeys.md` §5 |
| 明文清單 | `plain keys` | — | 可明文顯示的屬性鍵；其餘遮罩 | D-021、rules.md「遮罩」 |
| 客戶標示 | `profile_name` | 客戶姓名／未具名客戶 | 畫面上辨識客戶的文字；規則由 `docs/ui/` 定 | D-080、D-082、#180、#187 |
| 收件區 | `landing`（schema）、`profile_upsert`、`event_import` | （無畫面） | 外部資料進平台的唯一資料庫入口：送件方只能放進來，平台定時取件、檢查、認人後寫入，結果寫回原列 | D-058、`landing.md` |
| 送件方／送件帳號 | `source_id`、群組角色 `cdp_landing_sender` | （無畫面） | 送資料的外部系統（每個 ETL、轉接器各一）與它專用的資料庫帳號；只能寫收件區、看自己的結果 | D-058、rules.md「收件區」 |
| 批次 | `batch_id` | （無畫面） | 送件方一次執行送進來的一組列；以它查整批成敗 | `landing.md` §1 |
| 批次結果 | `batch_summary` | （無畫面） | 每個批次各狀態的筆數，送件方據此判斷成敗 | `landing.md` §2 |
| 回填 | `backfill` | （無畫面） | 匯入的歷史資料：保留供查詢與受眾，不觸發旅程 | D-058、rules.md「收件區」 |
| 受眾 | `segment`、`audience`（API 路徑與表名） | 受眾 | 一組條件圈出的客戶；成員隨資料變動。存一次條件就生效，不經審核 | spec 06、`audience.md`、D-099 |
| 受眾版本 | `audience_version` | （由 designer 定） | 條件每次改變產生的不可變版本；旅程固定用送審當下的版本 | rules.md「受眾」 |
| 排除 | `exclusions` | 排除 | 受眾裡獨立於條件的「在這些受眾裡的人不要」 | spec 06 §6 |
| 屬性／行為／受眾條件 | `attribute`／`behavior`／`segment` | （由 designer 定） | 這個人是什麼樣的人／做過什麼／在不在另一個受眾 | spec 06 §3 |
| 欄位管理 | `field_definition`、`event_definition` | 欄位管理 | 管理員確認欄位與事件的顯示名稱、型別、敏感等級後啟用；啟用的才出現在下拉 | D-101、`fields.md` |
| 敏感等級 | `sensitivity`（`PUBLIC`／`INTERNAL`／`PII`／`RESTRICTED`） | 一般／內部／個資／高度敏感 | 決定誰能用這個欄位當條件、受眾樣本看不看得到值 | `fields.md` §3 |
| 進入受眾就觸發 | `AudienceSourceNode` | 進入受眾就觸發 | 發佈後才變成受眾成員的人自動進旅程；發佈時已在內的人不進 | D-100、`journeys.md` §4.2 |
| 入口暫停 | `entry hold`（放行 `release`、略過 `skip`） | 等待放行（狀態與頁面名稱；一筆稱「一批客戶」）；放行／略過／已取消 | 單次進入受眾的人數超過門檻時先不建旅程進度，等管理員決定 | D-108、`journeys.md` §4.3 |
| 平台時區 | `CDP_TIME_ZONE`、`time_zone` | （由 designer 定） | 受眾條件的日期與日期區間用的時區，全平台一個；跟顯示時間用的瀏覽器時區（D-016）不同 | `audience.md` §3.1 |
| 抖動抑制 | `debounce` | （由 designer 定） | 一段時間內反覆進出受眾只觸發一次 | spec 03 §5 |
| 歸戶 | `resolve` | （無畫面） | 依識別碼認出資料屬於哪位客戶；客戶資料認不到就建新客戶，事件資料認不到就等 | spec 01 §5、rules.md「收件區」 |
| 外部鍵 | `external_key` | （無畫面） | 來源系統自己的事件代號（例訂單編號）；同一送件方送兩次視為同一事件 | `landing.md` §4 |
| 封鎖名單 | `suppression` | 封鎖名單 | 不可以收行銷訊息的人；全平台一份，全管道、不分類別 | D-102、`suppression.md` |
| 封鎖／解除封鎖 | `Suppression`（`ACTIVE`／`LIFTED`）、`lift` | 封鎖／解除（狀態：封鎖中／已解除） | 一筆封鎖指向一位客戶或一個識別碼；解除只能由管理員做、留原因，不刪紀錄 | D-102、rules.md「封鎖名單」 |
| 先記住 | `unmatched` | 還不認得，先記住 | 名單上還不認得的識別碼：記著，之後資料進來歸到某位客戶，他就被封鎖 | D-102 |
| 退訂欄位 | `suppression_rule` | 退訂欄位 | 管理員指定的客戶屬性與代表退訂的值；資料變成退訂值就自動封鎖 | D-102、`suppression.md` §5 |
| 行銷訊息／交易通知 | `MessageType`（`MARKETING`／`TRANSACTIONAL`） | 行銷訊息／交易通知 | 發送節點的訊息類型：促銷、關懷、活動是行銷；訂單、出貨、驗證碼這類客戶必須收到的是交易通知 | D-103、`journeys.md` §4.4 |
| 未發送（略過） | `SKIPPED`、`skip_reason`（`SUPPRESSED`） | 未發送（原因：客戶在封鎖名單上） | 判斷後決定不發，跟「已取消」（旅程停止或中途結束）不同 | `journeys.md` §4.4 |
| 匯出、名單快照 | `Export`（`audience_export`）、`audience_export_member` | 匯出名單／（快照由 designer 定） | 某個時間點的受眾名單，做好就不再變動；CSV 與出件區都讀這一份 | D-104、`export.md` |
| 匯出紀錄 | `Export`、`ExportEvent` | 匯出紀錄 | 誰、何時、哪個受眾、幾筆、誰下載過、放給誰；不含名單內容，一直保留 | D-104 |
| 出件區 | `outbound`（schema） | 出件區 | 讓客戶自己的工具來讀名單的唯讀區；跟「收件區」方向相反 | D-105、`export.md` §6 |
| 出件區帳號 | `OutboundReader`、群組角色 `cdp_outbound_reader` | （由 designer 定） | 每個讀取方一個資料庫帳號，只讀得到放給它的名單 | D-105 |
