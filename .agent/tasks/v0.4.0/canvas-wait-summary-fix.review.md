APPROVE 8acd67e
甲方決策：無

# canvas-wait-summary-fix review（PR #359）

## 檢查了什麼
- `gh pr diff 359`：改了 `web/src/canvas/model.ts`（summaryOf：WaitForEventNode 無篩選）、`web/src/canvas/Canvas.tsx`（`.n-sum` 加 `title`）、`web/tests/unit/canvas/eventFilter.test.ts`；驗收測試 `web/tests/acceptance/canvas-wait-summary-fix/` 是 qa 的。都在負責檔案內；沒有碰 `api/`、`docs/`、`web/src/pages/trace/`、逾時設定
- CI：Changes／Check／Security 全部 pass；qa PASS 8acd67e（lint、1281 tests）

## 跟規格對不對得上
| 規格 | 判定 |
|---|---|
| `docs/ui/journey-builder.md` 原則「文字不得被截斷」 | 這條寫的是縮放後字級補償時的**垂直**裁切（名稱與摘要下緣、p／g 要完整），不是禁止單行省略號。水平截斷的規則後來由 `docs/ui/canvas-interaction.md` §截斷（第 13 行）定案：「名稱 2 行後『…』＋ `title`；摘要 1 行『…』；事件篩選摘要改『大於 500・購物車金額』（比較與值在前）」。這次沒改 CSS，卡片還是 200×120，`.n-sum` 維持 nowrap＋ellipsis，所以符合 |
| 事件篩選節點卡「數字要在截斷點之前」、等事件寫「24 小時・N 項條件」 | 有篩選時的路徑（`cardFilterSummary`）沒改，驗收測試確認還是「24 小時・2 項條件」。無篩選時把上限移到句首，跟 F-39「比較與值在前」是同一個做法，關鍵數字一律排在截斷點之前 |
| `journey-builder.md` 第 28 行「無篩選維持原摘要」 | 這句的意思是無篩選時不換成篩選摘要。規格沒有寫原本的句子長什麼樣，grep `docs/ui` 也找不到「事件 x，最多 N」，所以沒有規格文字被推翻 |

## 句序改變要不要先讓 designer 改規格
可以事後追認，不需要先改規格：
- 卡片外觀、版型、尺寸、樣式、接點都沒變（驗收測試的等高 120、寬 200、`anchorMismatches` 為空都通過；app.css 沒動）。派工單「必須改變卡片外觀或版型才停下」的條件沒有觸發
- 改的只是同一句文案的前後順序，用的字詞一樣，套用的是 canvas-interaction 已經定案的「關鍵值在前」原則。不屬於決策分級四類（不是品牌語氣，也不影響範圍）
- 建議：manager 把「等事件無篩選摘要改成『最多 N，事件 x』／『不設時限，事件 x』」和「`.n-sum` 加 title」列進下一張 designer 單的追認清單（寫進 canvas-interaction.md §截斷）

## 送審／審核頁共用 summaryOf 會不會誤導
不會：
- `web/src/pages/review/model.ts` 的 `diffNodes` 在前端用同一個 `summaryOf` 算 before 跟 after，判斷「有沒有修改」看的是 `stable(config)` 和 name，不是摘要字串。所以句序改了不會冒出假差異，也不會把真的差異藏起來
- 摘要字串沒有存到後端（審核紀錄不存摘要），舊版本的紀錄沒有新舊句序混在一起的問題
- 審核頁 `ReviewPage.tsx:182` 用 `<td>` 顯示，看得到全文；新句子在表格裡一樣好讀

## 觸控裝置只能靠 title
這是限制，但可以接受，不擋這次合併：
- 規格本來就是用 `title` 讓名稱在截斷後看得到全名（canvas-interaction §截斷），這次讓摘要也比照，沒有新增模式
- 觸控時點一下卡片會打開右側面板（NodePanel `WaitForEventNode`），「等這個事件」和「最多等」都完整顯示，資訊找得到
- F-9 的核心（等待上限看不到）已經解決，現在只有事件名稱尾端會被截。如果要在觸控裝置上卡面直接看到全名，得改卡片版型（例如摘要改兩行），那是 designer 的規格決定，建議一起放進上面那張追認單評估，不列為這張單的問題

## 其他
- `durationText` 只輸出「數字 單位」，解析失敗時才回原字串（例如 `P1DT12H`），「最多 …，」還是排在截斷點之前
- `title` 加在 `<button>` 裡的 span 上，按鈕的無障礙名稱仍然來自文字內容，不受影響
- 沒有寫死的設定，沒有安全問題
- 驗收測試有覆蓋：無篩選有上限、不設時限、有篩選、事件名稱還在句子裡、其他卡摘要不變、等高與接點都有測。單元測試也有涵蓋改到的那一行

問題數：0
