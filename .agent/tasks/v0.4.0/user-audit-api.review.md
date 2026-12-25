APPROVE 3917ccb

# user-audit-api review（PR #337，head 3917ccb）

對照：派工單 `.agent/tasks/user-audit-api.md`（含 2026-12-17 追加）、設計 `docs/design/user-audit.md`、契約 `docs/contracts/auth.md` §2、§4、§4.1、`docs/domain/rules.md`「帳號稽核」、D-098、qa 證據 `.agent/reports/user-audit-api.qa.md`。

## 負責檔案

- 改動檔案：`V13__app_user_audit.sql`、`api/src/main/java/com/cdp/user/` 下 6 個新檔＋`UserService`、`UserController`、`SecurityConfig`、`api/src/test/java/com/cdp/user/` 兩檔，都在負責檔案內。`ReviewPolicy`、既有 migration、`landing/`、`ingest/`、`docs/`、`.github/` 都沒動
- 驗收測試目錄 `api/src/test/java/com/cdp/acceptance/user-audit-api/` 的變動都是 qa 的 commit（5970894、0f9068b）；worker 的 commit（c9afa91、3917ccb）沒碰這個目錄

## 和設計、契約對照

| 項目 | 依據 | 結果 |
|---|---|---|
| 新表、四種動作、只記有變的 | 設計 #1、契約 §4.1 表 | 符合。`update` 拿鎖內的 `current` 比對 role／status，`newHash != null` 才記 PASSWORD_RESET；只改名稱、值沒變都不寫 |
| 只存 ID、動作、前後值、時間；名稱用 LEFT JOIN 取 | 設計 #3 | 符合。`UserAuditStore.SELECT` LEFT JOIN `app_user` 兩次，查無名稱時用 ID 代替；表、回應都沒有 email、密碼、雜湊 |
| 紀錄和帳號變更在同一交易 | 設計 #4、契約 §4.1 | 符合。`create` 改用 `tx.execute` 包 insert＋audit，`DuplicateKeyException` 在交易外接住，照樣轉 `EMAIL_TAKEN`（rollback 後不會留下紀錄）。`update` 在既有交易裡、`store.update` 之後寫紀錄；`at` 和 `updated_at` 用同一個 `now()`（截到微秒），`USER_CREATED` 用的 `now` 就是 `created_at` |
| 同一次 PATCH 多筆紀錄的順序 | 契約 §4.1 | 符合。寫入順序是 ROLE→STATUS→PASSWORD，`seq` 遞增；查詢依 `at desc, seq desc` 排序，回應順序就是 PASSWORD_RESET、STATUS_CHANGED、ROLE_CHANGED |
| 操作者 | 設計 #5 | 符合。`Caller.of(auth).userId()`，金鑰為 null；只從憑證取，請求內容改不了 |
| 查詢、分頁、400 | 設計 #6、契約 §4.1 | 符合。`^[A-Za-z0-9]{1,64}$`（空字串會擋）；limit 1–100、預設 20；cursor 解不開時回 400 `VALIDATION_FAILED`；limit 不是數字時由 `ApiExceptionHandler` 的 `MethodArgumentTypeMismatchException` 轉 400。游標寫法和 `JdbcJourneyReviewStore.list` 一樣（用 `(at, seq)` 加子查詢取 seq）；SQL 全部用參數綁定 |
| 授權 | 設計 #8、契約 §2 | 符合。`SecurityConfig` 明列 `GET /api/v1/user-audit` → `admin`（含管理金鑰）；其他方法落到 `anyRequest` → 405／403；沒有寫入 API |
| V13 DDL | spec 07 §12、派工單背景 | 不設外鍵；兩條 CHECK 外面包 `coalesce(…, false)`，處理 NULL 分支；down 寫在註解。V13 沒被別的單用掉 |
| 威脅與對策 | 設計表 | 只有 INSERT 和 SELECT，沒有更新或刪除的路徑；紀錄用 `user_id` 對人；沒有寫死設定值 |

## 測試和 CI

- PR CI run 50090356856（head 3917ccb）：Lint、Test with coverage、Coverage of changed lines、Security 都 success。改到的程式碼覆蓋率 100.0%（95 行），門檻 80%。qa 上一輪指出覆蓋率步驟被跳過，這次已補上
- 驗收測試涵蓋全部 6 條驗收條件：四種動作、金鑰和 session 的 actor、多筆變更的順序、沒變／只改名／400／404／EMAIL_TAKEN／LAST_ADMIN／自己改密碼都不寫、角色矩陣、篩選、分頁（含同一 `at` 跨頁）、400、欄位集合不含 email 和密碼、資料表沒有相關欄位、V13 的 CHECK 和 NULL 分支、端到端三個案例，以及「不可核准自己送的」規則不變
- 單元測試：`UserServiceTest` 新增 3 個（建立時的紀錄、多筆變更的順序、沒變時不寫）；`UserAuditServiceTest` 測分頁游標和 400 各分支
- qa 的 FAIL（第 252 行 `password` 子字串斷言）已經由 qa 在 0f9068b 改好；這輪 CI 全部通過

## 建議（不擋合併）

- 依 `actor_id` 篩選時沒有索引（只有 `(at, seq)` 和 `(user_id, at, seq)`）。目前資料量很小，影響可以忽略；量大了再補 `(actor_id, at desc, seq desc)`

問題數：0
