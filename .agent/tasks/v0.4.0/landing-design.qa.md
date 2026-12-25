PASS 50003c5

# landing-design 驗證（設計單，PR #322）

## 1. 檢查未被弄壞（以 PR CI 為準）
指令：`gh pr checks 322`（run 48998829657）

```
Changes	pass	7s
Check	pass	5m50s
Security	pass	45s
```

`Check` job 的 Test with coverage 日誌：`Tests run: 749, Failures: 0, Errors: 0, Skipped: 0` 與 `BUILD SUCCESS`。
這一輪包含 Testcontainers 的 Flyway 套用 V1～V12，所以 V12 沒有弄壞既有測試（含 relay 驗收）。
本機 Mockito self-attach 失敗、docker test 被 hook 擋，屬環境限制，不列為問題。

## 2. V12 與既有 schema 的一致性（自己讀檔）
- V12 的 `ALTER TABLE event` 先 DROP 再 ADD `ck_event_dispatch_outcome`，這個名稱與 V3 相同。
- 新的 `ck_event_backfill_outcome` 與 V4 的 `ck_event_dispatch_outcome_matches_dispatched` 不矛盾。
  回填事件寫 `dispatched_at = received_at` 加 `BACKFILL`，同時滿足兩條 CHECK。
- 兩張表的狀態 CHECK（`reason` 與 `status` 對應、`PENDING` 對應 `processed_at IS NULL`）與契約 §3 一致。
- 沒有 Java 變動；既有驗收測試沒被矛盾到。設計列的唯一衝突是 `LoginRateLimitAcceptanceTest.password_endpoint_does_not_count`，已指定給 auth-password-limit-api 改寫。

## 3. 契約能否對應派工單驗收條件
派工單三條：
- 設計寫明各項：兩張表欄位與狀態機（契約 §1、§3，V12）、吸收與歸戶（§4、設計 #5、#6）、回填（§4 #8、設計 #7）、batch_summary（§2）、送件帳號權限與撤銷（§5）、保留與清理（§6）、錯誤原因代碼（§3）、與既有攝取的關係（設計開頭、§4 #7、profiles.md、journey-engine §3.2）。齊全。
- 派工順序：每張單都有 task_id、角色、負責檔案、驗收重點、相依與平行。backlog 的 #155、#156、#311、#312、#263、#264、#269 都排入。#270 註明已由 48c8839 修掉，請 manager 關閉。
- 待決定 1～3（附建議）、需調查 2～4、自行決定表都有。

布告欄 v0.4.0 六條驗收條件，各能寫成測試：

| 條件 | 對應契約 |
|---|---|
| 1 幾秒內出現在客戶頁與軌跡頁 | §4 吸收週期 `CDP_LANDING_POLL_INTERVAL`、landing-e2e 單 |
| 2 同批重送不重複 | §4 #2（客戶列）、#4（事件列 `DUPLICATE`）、§4 `event_id` 演算法有可驗證向量 |
| 3 衝突與格式錯誤標原因 | §3 與 §4 #3，`errors` 欄位路徑、`reason` 代碼 |
| 4 回填不觸發旅程 | §4 #8，可驗證不建旅程進度、不喚醒 |
| 5 送件帳號只能寫收件區 | §5，逐項 `permission denied` |
| 6 backlog 全修 | 派工順序各單 |

## 4. 建議（不列 FAIL）
- `docs/design/landing.md` 有兩處表格列被合併編輯弄壞：
  - 做法 #11 的末尾多出 `|；照資安 L-3 修法；uat 需要管理員時明確加旗標 |`。
  - 「自行決定」第一列的建議值格有 `|；維持 3（只是下限檢查）；只改 …` 的殘段。
  內容讀得懂，但 markdown 會多出孤兒欄。請 architect 在 review 時順手整理。
- #263 除 F-22 以外，也把 F-32、F-34、F-35 排進 backlog-ui-spec 與 backlog-ui-fix。manager 若只要修 F-22，須拆 issue（回報已提）。
- 「風險」那段提到核心 DB 帳號沒有 `CREATEROLE` 時 V12 會整支回滾。CI 的 Testcontainers 以超級使用者跑，沒驗到這種情況，待需調查 3。
- 待決定 1～3 屬④，需 `ae pr approve` 甲方核可。

問題數量：0
