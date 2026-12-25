PASS 126aff5

# landing-event-import 驗證（PR #334，第 3 輪）

依指示不在本機跑 Docker／Mockito 測試，以 PR CI run 50089517615 為準（head 126aff52d93618a0dfe4fcc708e9a697289520b0，與工作目錄 HEAD 126aff5 相同）。證據來自第 2 次執行的 Check job（154438461449）log。

## 第 1 次執行失敗（照實記錄）

第 1 次（attempt 1）Check 失敗，失敗的是前端 `web/tests/acceptance/trace-plain-rewrite/advanced-states.test.tsx`「深層連結 401 → 登入 → 回原軌跡頁並顯示白話畫面」（`advanced-states.test.tsx:243`，該檔 21 個測試 1 個失敗，耗時 18.5 秒，疑似逾時類不穩定）。本單 diff 對 `web/` 的檔案數為 0，且同一 commit 的第 2 次全過，判定與本單無關（另開單處理）。Changes、Security 兩次都 success。

## 第 2 次執行結果（run 50089517615 attempt 2，conclusion success）

- Changes、Security、Check 全部 success
- Lint 步驟有跑：`make lint` -> `eslint . && tsc --noEmit`，無錯誤，步驟通過（後面的測試步驟才會開始）
- Test with coverage 步驟（`make coverage`）：`Tests run: 849, Failures: 0, Errors: 0, Skipped: 0`，`BUILD SUCCESS`
- 覆蓋率閘門：`改到的程式碼覆蓋率 96.8%（94 行），門檻 80%`；前端 Statements 94.75%、Lines 96.29%
- log 內 4 處「APPLICATION FAILED TO START」是既有負向啟動測試的預期輸出，測試彙總 0 失敗

### 本單測試實際有跑且通過（log 摘錄）

    Tests run: 11, Failures: 0, Errors: 0, Skipped: 0 -- com.cdp.acceptance.landingeventimport.EventImportAcceptanceTest
    Tests run: 2,  Failures: 0, Errors: 0, Skipped: 0 -- com.cdp.acceptance.landingeventimport.EventIdVectorAcceptanceTest
    Tests run: 2,  Failures: 0, Errors: 0, Skipped: 0 -- com.cdp.acceptance.landingeventimport.ProfileWaitExpiryAcceptanceTest
    Tests run: 3,  Failures: 0, Errors: 0, Skipped: 0 -- com.cdp.acceptance.landingeventimport.BackfillAcceptanceTest
    Tests run: 13, Failures: 0, Errors: 0, Skipped: 0 -- com.cdp.landing.LandingEventImporterTest
    Tests run: 2,  Failures: 0, Errors: 0, Skipped: 0 -- com.cdp.landing.EventIdDeriverTest
    Tests run: 6,  Failures: 0, Errors: 0, Skipped: 0 -- com.cdp.persistence.JdbcLandingStoreIntegrationTest

上一輪失敗的 BackfillAcceptanceTest（等事件旅程 fixture）這輪 3 個全過，「回填不喚醒等待中進度」已有通過的測試。`grep` 本單測試目錄無 `@Disabled`、`@Ignore`、`assumeTrue`，無 skip。

## 驗收條件對照

| 條件 | 證據 |
|---|---|
| 已認得客戶 APPLIED，軌跡看得到旅程進度；遲到以 submitted_at 為準 | EventImportAcceptanceTest（11）通過 |
| 重送 DUPLICATE、event_id 相同、符合 §4 向量 | EventImportAcceptanceTest、EventIdVectorAcceptanceTest（2）、EventIdDeriverTest 通過 |
| 先到事件後到客戶 APPLIED；等滿 PROFILE_NOT_FOUND 不寫核心 | ProfileWaitExpiryAcceptanceTest（2）、EventImportAcceptanceTest 通過 |
| CONFLICT；REJECTED 附原因與欄位路徑 | EventImportAcceptanceTest、LandingEventImporterTest 通過 |
| 回填寫入 event、不建進度、不喚醒等待中進度 | BackfillAcceptanceTest（3，含一般事件對照組）通過 |

## 審查要求的 3 項（單元測試 LandingEventImporterTest，皆通過）

1. 先驗證再去重：程式 `LandingEventImporter.java:84-87` 先 `if (!errors.isEmpty()) return rejected`，之後才 `events.exists`；測試 `existingValidEvent_isDuplicate_withoutResolvingOwner`（格式正確且已存在 -> DUPLICATE、不認人、`ownerCalls` 為 0）與 `existingButInvalidEvent_isRejected_notDuplicate`（格式錯誤且已存在 -> REJECTED，errors 含 `name`、`identifiers`）。
2. external_key 以 codePoint 計：程式 `LandingEventImporter.java:69` 用 `codePointCount`；測試 `externalKey_countsCodePoints_notUtf16Units`（200 個 emoji = 400 個 UTF-16 單位 -> APPLIED；201 個 -> REJECTED）。
3. properties 量緊湊序列化位元組：程式 `LandingEventImporter.java:169` 用 `json.writeValueAsString(node)` 的 UTF-8 位元組數；測試 `propertiesSize_isMeasuredOnCompactSerialization`（輸入帶空白的 jsonb 文字，緊湊後剛好 32768 位元組 -> APPLIED；多 1 位元組 -> REJECTED 且欄位為 `properties`）。

## 範圍

diff 13 個檔案，皆在負責檔案或驗收測試目錄內；`web/`、`EventDispatcher`、migration、`docs/` 無變動。

## 本機未驗證項目（環境限制）

本機未跑 Docker 驗收與 Mockito 單元測試，所有測試結論以 CI log 為準，非引用回報的 verification。

## 建議

- 前端 `advanced-states.test.tsx`「深層連結 401 → 登入」第 1 次失敗、重跑才過，屬不穩定測試，已另開單處理；建議排 backlog 時附兩次結果。
- 上輪 review 的「契約／設計問題」2 項（等客戶與處理錯誤共用 attempts、event_id 向量補進契約）依 manager 指示由 landing-retry-design 處理，本單不列問題。
