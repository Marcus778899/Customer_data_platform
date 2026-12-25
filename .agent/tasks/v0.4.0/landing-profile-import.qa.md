PASS 0c0b112

# QA 第 2 輪 landing-profile-import（PR #327）

驗證 commit：0c0b112。與 lock 版本 06970af 比：`git diff --stat 06970af..HEAD` 只有 `tools/landing/sender-rotate.sql` 一行註解。驗收測試與 lock 差異：只有 `LandingBase.java` 一行（qa 修的白名單補 note，即 f928511..HEAD 的差異）。

## 證據來源

後端完整測試依 manager 指示以 PR CI 為準，本輪未在本機重跑：
- `gh run view 49003426366` 的 Security、Changes、Check 三項全綠。
- 原始輸出取自 `gh run view 49003426366 --log --job 150725332799`（Check job），摘錄：

```
Tests run: 815, Failures: 0, Errors: 0, Skipped: 0
Tests run: 3, Failures: 0, Errors: 0, Skipped: 0 -- in com.cdp.acceptance.landingprofileimport.SenderScriptsAcceptanceTest
Tests run: 2, Failures: 0, Errors: 0, Skipped: 0 -- in ...RetentionCleanupAcceptanceTest
Tests run: 5, Failures: 0, Errors: 0, Skipped: 0 -- in ...SenderPermissionAcceptanceTest
Tests run: 7, Failures: 0, Errors: 0, Skipped: 0 -- in ...ProfileImportAcceptanceTest
Tests run: 5, Failures: 0, Errors: 0, Skipped: 0 -- in com.cdp.persistence.JdbcLandingStoreIntegrationTest
Tests run: 12 / 11 / 3 -- LandingImporterTest / ProfileUpsertProcessorTest / LandingValueTest (全過)
BUILD SUCCESS
```
- 覆蓋率（make coverage，jacoco）：行 94.75%；`ae ci coverage-gate`：新增行 100.0%（314 行），門檻 80% 通過。
- landing 相關測試無 `@Disabled`、assume、skip（grep 無結果；各類 Skipped: 0）。

## 驗收條件對照

| 條件 | 對應測試（CI 全過） |
|---|---|
| 客戶列數秒內 APPLIED、客戶 API 查得到（新客戶、合併補識別碼） | `newProfile_isApplied_andQueryableThroughCustomerApi`、`existingProfile_isMerged_withNewIdentifier_andAttributeOverwriteAndNullDelete` |
| 同一批重送不建新客戶 | `sameBatchResent_doesNotCreateNewProfile`、`sameCustomerTwiceInOneBatch_laterRowOverwritesEarlier` |
| 識別碼分屬多人 CONFLICT；格式錯誤 REJECTED 附原因；不寫核心 | `identifiersOfTwoCustomers_isConflict_andNothingIsWritten`、`invalidRows_areRejected_withReasonAndFieldPath_andWriteNothing` |
| 送件帳號對核心表、他人結果 permission denied；view 只看自己；撤銷後無法登入 | `SenderPermissionAcceptanceTest` 5 項、`SenderScriptsAcceptanceTest.revoke_blocksNewLogins_terminatesExistingConnections_andKeepsSubmittedRows`、create／rotate |
| 過期列依保留期清理；重試達上限 PROCESSING_FAILED | `RetentionCleanupAcceptanceTest` 2 項、`unexpectedFailure_retriesUntilLimit_thenProcessingFailed` |

## 其他檢查

- 寫死設定值：`tools/landing/*.sql` 密碼由 `gen_random_uuid()` 產生，無寫死 port、網址、token。
- `.env.example` 有 7 個 `CDP_LANDING_*`，保留期 `P7D` / `P30D`，符合 D-096。
- compose.yaml 只加一行唯讀掛載（派工單追加已授權）。

## 建議（不列 FAIL）

- worker 回報提到既有 `.env` 需補 7 個 `CDP_LANDING_*` 否則後端啟動失敗：發版或合併後請通知使用者更新 `.env`。
- 交件 commit 只改註解（因 ae wt 不能建空 commit），內容無風險。
- 本機未實跑 `make lint`；Check job 已含 lint 與 spotless 並通過。
