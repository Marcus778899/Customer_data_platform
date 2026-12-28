# 設計系統：客戶旅程平台（MASTER）

下次做 UI 先讀這份；token 在 `web/src/styles/tokens.css`（唯一來源，設計稿與前端共用），這裡只記規則。

## 來源與取捨
- 2026-11-01 plain-ux-ui 用 ui-ux-pro-max 查過（`--design-system`、ux、icons）。它推薦的 Dark OLED＋Fira 與 D-017（中性藍灰、中性書面語）和使用者（行銷、業務、客服，白天辦公）不合，不採用；沿用既有 token。
- 採用的建議：狀態一律文字＋顏色＋圖示、空狀態要有說明、進度用步驟指示、SVG 圖示（Lucide 線條風格，inline，`aria-hidden`）、尊重 reduced-motion。

## 規則
- 風格：中性藍灰、扁平、白底卡片（1px 邊框，圓角 `--radius-md`）；不用陰影堆疊，彈出層才用 `--shadow-popover`。
- 字體：系統字型堆疊（含 Noto Sans TC／微軟正黑）；等寬字型只給 ID 與技術值。字級 `--text-xs`～`--text-xl`；摘要答案用 `--text-lg` 加粗，問題用 `--text-sm` 灰色。
- 色彩語意：info 藍＝進行中／待送、success 綠＝已完成／已送出、warning 琥珀＝等待中／目前位置、danger 紅＝失敗、neutral 灰＝中止／未走到。文字 >= 4.5:1，邊框與圖形 >= 3:1。
- 外框：側欄固定整個視窗高度（sticky），內容區自然延伸；沒有外框線、圓角、body 留白；1024px 以下改頂列（sticky）＋選單。
- 版面：內容欄 `max-width` 960px（軌跡、表單）或 `--content-wide`（列表、圖）；`.page` 要有 `min-width: 0` 與 `overflow-wrap: anywhere`，避免長字串撐出橫向捲動。
- 觸控：640px 以下互動元件高 >= 44px；表格轉卡片（`td` 用 `data-l` 顯示欄名）。
- 語言：面向非工程人員的畫面不出現節點型別名、ISO 時間、ID（ID 只在「進階資訊」與客戶頁）；術語對照見 `docs/ui/enrollment-trace.md`。
- 動效：只有骨架脈動與按鈕 150ms 顏色轉場，reduced-motion 下關閉。
- 麵包屑：`ol`、`li` 皆 flex＋`align-items: center`；連結、分隔符、目前頁（`aria-current="page"`）同一垂直中線；分隔符用 CSS `content: "/" / ""`，讀屏不唸；觸控 44px。細則見 `docs/ui/enrollment-trace.md`「麵包屑」
- 窄螢幕 `dl` 單欄時 `dd` 下方要有間距（`--space-2`），避免下一個標籤貼著上一個值

## v0.3.0 擴充元件（journey-builder-ui，不改既有決定）
- 節點卡：左側 6px 類別色條＋類別圖示（Lucide 風格）＋白話類別字；不顯示型別名；底部可加統計條（進入次數、目前在此，等寬數字）。狀態只用既有 token（visited／current／unvisited、info 藍＝修改、success 綠＝新增、danger 紅＝錯誤）
- 畫布：編輯頁滿版（`.page.bleed`），屬性面板為右側抽屜（≤1100px 排到圖下方）；圖以 `zoom` 縮放至約 80% 以容納整張圖，節點字級（名稱 1.125rem）已放大補償
- 審核按鈕：停用鈕保留在畫面（`aria-disabled`＋`aria-describedby` 原因文字），不隱藏；版本流程用三步指示（草稿→審核中→上線）
- 程式聚焦目標（`[tabindex="-1"]`，如 h1）不畫焦點環；互動元件鍵盤聚焦才有環（#178）

## canvas-interaction-ui 增補（#276，規格見 `docs/ui/canvas-interaction.md`）
- 節點卡統一 200×120（有統計／狀態列 144）、名稱 `--text-lg` 20px 最多 2 行、類別 16px 灰字、摘要 16px 正文色，縮放下限 75%；初始縮放：放得下 100%、否則縮到放得下不低於 75%；編輯、旅程頁、軌跡共用
- 設計稿 class 不可用 base.css 已用的 `.top`、`.menu`、`.side`、`.shell`（≤1024 會套上 app 頂列樣式）
- 同一列只有一顆實心主要鈕；次要動作需要提醒時用 2px 主色外框
- 連接點：藍色圓點（16px、觸控區 32px）；未接出口橘色虛線；可接目標綠框；刪除連線紅色鈕
- 動作區：狀態不適用就隱藏，角色或鎖定才停用，原因整個區塊只寫一行；次要導覽用分頁列
- 儲存狀態文字＋圖示四態；危險確認預設焦點在取消

## backlog-ui-spec 增補（v0.4.0，規格見 `docs/ui/backlog-ui.md`）
- 旅程進度流程圖節點狀態（時間軸對照：已完成→已經過，其餘同字）：已經過（check）、目前位置（circle-dot）、已取消（ban，灰框）、已中止（circle-stop，灰底粗框）、發生問題（circle-alert，紅底粗框）、未經過（虛線）；圖示用 Lucide 路徑，不用 ✓ ● 文字符號
- 被取消的訊息一律灰色（neutral），不用綠色；有原因就在狀態旁或進階資訊寫原因
- class 不可用 `skip`（全站跳過連結已用，會被移出畫面）；同理避開 base.css 已用的 `.top`、`.menu`、`.side`、`.shell`
- 列表的審核狀態：審核中 info、已退回 warning 徽章；未送審只用灰字，不用徽章
- 軌跡圖圖例只列狀態、不列類別色塊；對話框說明欄 `flex: 0 0 auto`、標題與節點名 `text-wrap: balance`

## audience-ui 增補（v0.5.0，規格見 `docs/ui/audience.md`；樣式 `docs/ui/audience/audience.css`）
- 條件句 `.cs`（在條件卡 `.cd` 裡）：一張卡一句話，每一段是「字＋控制項」並整段換行，下拉寬度跟著選到的字；卡與卡之間寫「而且／或」。640px 以下改成「標籤｜控制項」兩欄，不是把句子擠窄。還沒填完的卡用虛線框，錯誤用紅框＋下方一行
- 人數 `.ct`：大數字（`--text-xl` 的 2 倍、等寬數字）在上，下面像帳單一樣列「符合條件 － 排除 ＝ 會圈到」；重算時舊數字變淡、不清空；算不出來寫原因＋「再算一次」。1100px 以下數字固定在畫面底部
- 樣本 `.spl`：一位客戶一列，名字下面直接寫「為什麼符合」的值；遮罩寫「已遮罩」、沒有值寫「沒有填」，不留空白

## audience-surge-ui 增補（v0.5.0，規格見 `docs/ui/audience-surge.md`；樣式 `docs/ui/audience-surge/surge.css`）
- 待處理數 `.nav-cnt`：琥珀底小膠囊，只放需要管理員動手的數字；0 或查不到就不顯示。1024px 以下同一個數字放在「選單」鈕上
- 要人決定的提示條 `.hold-bar`：左側 4px 琥珀邊＋圖示＋粗體一句＋小字一句，按鈕靠右、都不用實心；一般狀態說明仍用 `.msg`
- 量尺 `.hold-gauge`：深色段是上限、斜紋段是超出的量，下面一定有文字說同一件事；只用在「有上限的數量」
- 會影響很多人而且收不回來的動作：對話框要重打看到的數字（`.hold-key`）才能按，按鈕寫「動作＋人數」；清單上的按鈕加「…」表示還會再問一次
- 節點出口 5 個以上：名稱寫進卡片一列一個（每列 28px，`.cnode.many`），不用出口旁的標籤
- 結果不確定（連線中斷）時先查現在的狀態，再決定要不要給「再試一次」

## suppression-ui 增補（v0.5.0，規格見 `docs/ui/suppression.md`；樣式 `docs/ui/suppression/suppression.css`）
- 封鎖記號：封鎖中 `.sup-on` 深色實心＋`bell-off`，已解除 `.sup-off` 空心；全站只用這一組。「未發送」深底 `bell-off`，「已取消」淺底 `ban`，兩者不混用
- 總數 `.sup-sumup`：上緣 2px 深線、大數字在左、補充數字在右，不用卡片；放在清單頁最上面
- 來源 `.sup-src`：圖示＋怎麼來的＋小字補充；選檔 `.sup-drop`、選欄 `.sup-cols` 用原生 `input`，選中的列淺藍底＋左側 4px 主色
- 客戶頁狀態 `.sup-me`：先回答現在怎樣，再列紀錄；時間｜事情｜誰的紀錄列共用 `.sup-log`
- 二選一說明 `.sup-type`：原生 radio，每個選項下面寫後果；送審要特別看的清單 `.txn-box`，沒有變動時改灰底 `.calm`

## export-ui 增補（v0.5.0，規格見 `docs/ui/export.md`；樣式 `docs/ui/export/export.css`）
- 減法長條 `.ex-wf`：人數一步步變少時用，每列「原因、人數、長條」，少掉的那段畫在它原本的位置，加起來一定等於第一列。起點與終點用 `--color-text` 深色（一對），深灰實心＝被封鎖，空框＝沒有聯絡方式；藍色與藍白斜紋（狀態未知）只給「放進名單」那一列；算不出來寫「暫時算不出來」，不畫長條、不寫 0
- 抬頭 `.ex-top`：現在最重要的一個數字放左邊（`--text-xl` 的 2.5 倍），怎麼算的放右邊；≤900px 上下排
- 期限線 `.ex-life`：同一份東西有好幾個期限時用，過了的那段變淡並寫「已過期」，內容刪除之後用點線；≤640px 改直線
- 勾選列 `.ex-row`：整列可點，選中同 `.sup-cols`；說明放在自己一列（`.many`），勾選框與右邊的標示對齊名稱；不能選的用鎖頭取代勾選框，原因寫在組名旁
- 整塊狀態 `.ex-state`：上緣 4px 色條（製作中 info、沒做成 danger）＋標題寫結果＋下一步按鈕
- 個資 `.ex-head small`、`.ex-pii`：琥珀小標「個資」，跟在欄名後面，或當組名；沒有遮罩的個資要離開平台前一定出現
- 不確定的結果 `.msg.info.ex-info`：不能說成功也不能說失敗時用藍色提示，寫現在知道什麼、下一步做什麼；對話框裡連線中斷、伺服器出錯的，照既有用 `.msg.error`
