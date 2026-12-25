PASS 8acd67e

# canvas-wait-summary-fix 驗證（PR #359）

## 指令與輸出（自己在 .worktrees/canvas-wait-summary-fix 跑）
- `npm run lint -w web`：`eslint . && tsc --noEmit`，無輸出、exit 0
- `npm test -w web`：`Test Files 121 passed (121)`、`Tests 1281 passed (1281)`（含 acceptance/canvas-wait-summary-fix 與 unit/canvas/eventFilter.test.ts）；無 skip／only
- PR CI：Changes pass、Security pass、Check pass（7m55s）

## 變更範圍（git diff 731971f..8acd67e -- web/src）
- `model.ts` summaryOf／WaitForEventNode 無篩選：`最多 {時限}，事件 {名稱}`／`不設時限，事件 {名稱}`（等待上限在前）
- `Canvas.tsx`：`.n-sum` 加 `title={summary}`（hover 全文）
- 沒有改 CSS（app.css 無變動）

## 驗收條件
1. 事件名稱很長時等待上限完整可見（有篩選／無篩選）：PASS。無篩選：上限排最前，`.n-sum` 為 nowrap＋ellipsis，截斷只會發生在事件名稱尾端；durationText 只輸出「數字 單位」（例「1 天」），「最多 24 小時，」約 110px < 卡內 167px。有篩選：摘要本來就是「24 小時・N 項條件」，不含事件名稱。另有 title 全文。驗收測試 wait-summary.test.tsx 涵蓋兩種。
2. 卡片等高、其他卡摘要不變、接點不變：PASS。驗收測試「其他卡摘要照舊」「等高 120、寬 200、anchorMismatches 為空」通過；CSS 未動且卡片固定尺寸、nowrap，內容變動不會改變尺寸。
3. 1440／1024／375：PASS（以推論＋測試）。沒改 CSS、卡片固定 200×120 與 nowrap，字串只換順序且長度不變，節點卡尺寸與斷點無關，因此不會因寬度而不同；我沒另跑 headless 瀏覽器（需要整套後端與 seed，成本高、且與 CSS 未變的結論無新增資訊）。若甲方要目視，留給 uat 重測 F-9。

## 其他地方是否跟著變
- `summaryOf` 只有兩處使用：畫布節點卡（Canvas.tsx）與送審／審核頁的版本差異（pages/review/model.ts，before／after 都用同一函式，兩邊一起變，比較不會出現假差異）。
- 軌跡頁（pages/trace）、旅程頁沒有使用此函式；grep web/src、docs/ui 沒有舊句「事件 x，最多 N」殘留。
- 旅程頁唯讀圖若共用 Canvas 的 CardView，則同步套用新句子與 title，合理。

## 建議（不列 FAIL）
- 句子順序改變，docs/ui 沒有範例句需要追認；worker 提的 designer 追認可在下張 designer 單順手註記。
- 事件名稱仍可能在尾端被省略號截斷（規格「數字在截斷點之前」已滿足），全文靠 title；觸控裝置沒有 hover，若要求完整顯示需 designer 補規格。
