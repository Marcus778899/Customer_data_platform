APPROVE 126aff5

# landing-event-import review（PR #334，第 2 輪）

要改：0 項。

## 上一輪 3 項（都已修好，讀 `git diff ff4913f 126aff5` 確認）

| 項目 | 現況 | 單元測試（`LandingEventImporterTest`） |
|---|---|---|
| 去重早於格式檢查 | `LandingEventImporter.java:84-89` 先回 `REJECTED`，再查 `events.exists`，之後才 `owners`；符合設計做法 #6、契約 §4 #4；Javadoc 已改 | `existingValidEvent_isDuplicate_withoutResolvingOwner`（認人次數 0）、`existingButInvalidEvent_isRejected_notDuplicate` |
| `external_key` 長度 | `:69` 改用 `codePointCount` | `externalKey_countsCodePoints_notUtf16Units`（200 通過、201 拒絕） |
| `properties` 32 KB | `:169` 改量緊湊序列化的 UTF-8 位元組數，同 `ProfileWriter` | `propertiesSize_isMeasuredOnCompactSerialization`（剛好 32768 通過、多 1 拒絕） |

## 檢查了什麼

- 本輪只改 `LandingEventImporter.java` 與 `LandingEventImporterTest.java`；驗收測試目錄自 77fea03 起沒有變動
- 整個 PR 13 個檔案都在負責檔案或驗收測試目錄內；`EventDispatcher`、migration、`docs/` 沒有動
- 重看全部正式程式：回填落地、`received_at = submitted_at`、等滿放棄、衝突、並行插入轉 `DUPLICATE`、SQL 參數綁定、log 不含識別碼，都符合契約與設計
- PR head 與工作目錄都是 126aff5；CI run 50089517615 第 2 次執行的 Changes、Security、Check 都是 SUCCESS
- 測試數量（849 個、0 失敗）與覆蓋率（96.8%）引用 qa 證據檔；CI log 在 sandbox 內下載不到，沒有自己核對。本機沒有重跑測試
- CI 第 1 次失敗依 qa 記錄是前端 `advanced-states.test.tsx`；本單沒有動 `web/`
- 與本機 develop 試合併沒有衝突

## 備註（不擋）

- 等客戶與出錯重試共用 `attempts`：由 landing-retry-design（PR #339）的實作單處理，本單不列問題
- `event_id` 向量已由 PR #339 補進 develop 的契約 §4
- `LandingEventImporter.java:32` Javadoc 一行過長，lint 有過，不用為此再改一輪
