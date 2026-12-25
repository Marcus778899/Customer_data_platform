PASS 3813424

# QA demo-seed-safety（PR #330，第 3 輪）

HEAD 3813424；34ed81d..HEAD 只動 seed.py docstring 一行，demo-seed.test.ts 與 lock 一致。

## 實跑
- `npm test -w web -- demo-seed`：Test Files 1 passed, Tests 9 passed（無 skip／only）
- `npm run lint -w web`：eslint＋tsc exit 0
- `gh pr checks 330`：Changes、Check（6m45s）、Security 全 pass
- import 檢查：`python3 -c "import sys; sys.path.insert(0,'tools/demo-seed'); import seed"` 無任何輸出、exit 0（未讀環境變數、未打 API）
- `python3 -m py_compile tools/demo-seed/*.py`：exit 0
- `python3 tools/demo-seed/seed.py --help`：列出 `[-h] [--with-admin]`
- `make -n demo-seed` -> `python3 tools/demo-seed/seed.py `（無旗標）
- `make -n demo-seed WITH_ADMIN=1` -> `python3 tools/demo-seed/seed.py --with-admin`
- `make -n demo-verify` -> `python3 tools/demo-seed/verify.py `
- `make -n demo-verify WITH_ADMIN=1` -> `python3 tools/demo-seed/verify.py --with-admin`
- 後端未啟動時 `seed.py` 回清楚錯誤（Connection refused，提示 make api-run），確認 init_env 在 main 內

## 程式碼路徑對照驗收條件
1. import 不執行：init_env() 移進 main、`__main__` 防護 -> 通過
2. 預設不建／不重新啟用 ADMIN：`users` 濾掉 ADMIN、main_without_admin 只用 editor session；`--with-admin` 走原流程 -> 通過（真後端未跑）
3. verify.py 一致：預設模式 ROLES 只有 viewer／editor，第 3、4 節略過並印說明，第 5、6 節不依賴完整示範；--with-admin 全跑；docstring 與 seed.py docstring 已修 -> 通過
4. 回報列出 README 要改的句子：已列於 open_questions -> 通過

## 問題數量：0

## 建議（不列 FAIL）
- 真後端實跑（有無 WITH_ADMIN=1）交 uat；既有 demo-admin 在預設模式不會被停用，uat 留意。
- Makefile help 那行多改了一處說明，在「兩段」之外，僅文字，不影響。
