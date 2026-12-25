APPROVE 5a268b3

# trace-customer-name-fix review（PR #360，head 5a268b3）

## 檢查範圍

| 項目 | 結果 |
|---|---|
| 改動檔案 | `web/src/pages/TracePage.tsx`、`web/src/pages/trace/model.ts`、`web/tests/unit/trace/customer-label.test.ts`，都在負責檔案內（TracePage.tsx 由追加補進）；兩個驗收測試檔由 qa 改，在追加的驗收測試範圍內（trace-graph.test.tsx 只改了仲裁點名的第 57、60 行） |
| 禁區 | 沒有改到 `api/`、`docs/`、`.github/`、`web/src/canvas/`、逾時設定 |
| CI | Changes、Check、Security 都 pass（run 50253686977） |
| qa | PASS 5a268b3，跟 head 相同 |

## 顯示順序與契約

- journey-engine.md §4.1 規定 `EnrollmentDetail` 帶 `profile_name`（只有明文才帶，否則為 null，不回遮罩值）和 `profile_identifier`（遮罩值加 `masked`），退回順序是「姓名 → 識別碼 → 未具名客戶」（§4.1 第 90、91 行；派工單寫的是 §3，實際條文在 §4.1 的資料模型表）。新順序是：快照姓名 → `profile_name` → `/profiles` 的明文姓名 → `profile_identifier` → `/profiles` 的識別碼 → 未具名客戶。姓名類都排在識別碼前面，符合契約，也跟 `web/src/format.ts` 的 `customerLabel` 全站規則（`EnrollmentBrowsePage.tsx:135` 用同一個 `profile_name`）一致。
- D-082、D-083：後端 `PiiMasker.maskName` 只在明文清單含 `name` 時才帶 `profile_name`，前端照值顯示、`masked:false` 是對的。`/profiles` 的姓名遇到 `masked_paths` 含 `attributes.name` 就不採用。`profile_identifier` 照後端給的遮罩值顯示，並帶「（部分資料已遮罩）」。遮罩的姓名不會被當成明文外露。
- 後端確實會帶這個欄位：`JdbcEnrollmentQueryStore` 的 `detail()` 用的 `SUMMARY_SELECT` 會從 `profile.attributes ->> 'name'` 取 `profile_name`（第 47、48 行），列表和詳情都一樣。

## 不發 GET /profiles 的影響

`TracePage.tsx` 裡 `profile` 只在第 154 行 `customerLabel(d, profile.data)` 用到，`trace/` 底下其他元件（Summary、Timeline、Deliveries、Advanced）都不吃客戶資料。所以 detail 有姓名時不發請求，不會讓頁面其他地方少資料。請求變少，觸發條件只看 `detailName(d) === null`，`useMemo` 的相依也正確。

## 根本原因與 F-6 覆蓋度

- 已確認的結構性原因：列表頁用 `profile_name`，旅程進度頁不用。進度頁的姓名只來自快照（只含條件引用的屬性，常為 `{}`）和額外的 `/profiles` 請求，所以兩頁的資料來源不同。
- uat 的紀錄有矛盾：F-6 寫「副標未具名客戶」，又寫「麵包屑也是 Alice」。舊程式的麵包屑和副標都用同一個 `customer.text`，同一次畫面不可能一個是 Alice、一個是未具名。所以現場確切的觸發路徑（`/profiles` 的時序、`masked_paths`，或兩次觀察的畫面不同）無法從程式碼還原。
- 修法夠不夠：uat 看到 `/profiles` 回明文 `attributes.name = "Alice"`，表示當時明文清單有 `name`。`maskName` 用的是同一份清單，所以同一時間 detail 的 `profile_name` 也會是 Alice。新程式只要 `profile_name` 不是 null，就完全不經過 `/profiles` 那條路，因此不管舊路徑當時壞在哪裡，F-6 的資料條件下都會顯示 Alice。判斷：足以覆蓋 F-6。
- 剩下的唯一缺口是現場 detail 的 `profile_name` 是 null，那就是後端問題，不在這張單的範圍。

## uat 重測要查的

1. 用 R2-2 同樣的做法（暫停 rabbitmq → `make demo-seed WITH_ADMIN=1` → 停止旅程），開 Alice 的旅程進度頁，看麵包屑和副標都是 Alice。重新整理兩次，結果要一樣。
2. 在 DevTools 看 `GET /api/v1/enrollments/{id}` 的回應：`profile_name` 要是 `"Alice"`。如果是 null，記錄 `profile_identifier`，並把它列為後端問題回報（不是前端）。
3. 同一頁的 Network 不應該出現 `GET /api/v1/profiles/{id}`。如果有，代表 detail 沒帶姓名。
4. 回歸測試：同批正常送出、等待中、已中止的進度頁也是 Alice。找一個沒有姓名的客戶，有識別碼時顯示遮罩後的識別碼，沒有識別碼時顯示「未具名客戶」。

## 測試是否測到驗收條件

`name.test.tsx` 涵蓋以下情況：COMPLETED 加 CANCELLED、ABORTED 加取消、`/profiles` 回 500、`/profiles` 連線失敗、detail 沒有姓名時退回 `/profiles`、只有識別碼、正常送出、等待中、已中止、完全沒有資料、姓名被遮罩。每個案例都同時斷言麵包屑和「客戶：」。單元測試涵蓋空白姓名、識別碼、未具名三種情況。三條驗收條件都有對應。

## 非阻擋建議（不需這張單處理）

- 快照姓名排在 `profile_name` 前面，這是原本就有的行為。客戶改過名字時，進度頁會顯示觸發當時的舊名，列表頁則顯示目前的名字。契約沒有規定快照姓名的地位，要不要改成以目前的姓名為準，留給下一張 architect 或 designer 單決定。
- `detailName` 和 `customerLabel` 各自寫了一次空白判斷，可以合併（qa 也提過）。
