TEST_WRONG e44b55d

驗收測試 lock 檢查：跟 lock（commit b52114c）時一樣，沒被改過

觸發：worker disputes（`.agent/reports/landing-e2e.json`），不是 qa FAIL。第 2 次仲裁；上一次仲裁的修正（`LandingE2eBase.java` 第 229–230 行 `contains("Completed successfully")`＋`doesNotContainPattern("ERROR=[1-9]")`）已在 lock 版本裡，worker 也已移除 dbt 繞法（e44b55d）。

## 逐條判定

| 測試 | 契約／派工單條文 | 判定與理由 |
|---|---|---|
| `api/src/test/java/com/cdp/acceptance/landing-e2e/LandingE2eBase.java` 第 6 行 `import java.io.ByteArrayOutputStream;`（影響整個 `api/src/test/java/com/cdp/acceptance/landing-e2e/` 的 lint，非單一測試方法） | 派工單驗證指令 `make lint`（Makefile `lint` → `./mvnw -q spotless:check`）；CLAUDE.md spotless 規範 | **測試錯**。`grep -n ByteArrayOutputStream` 在該檔只命中第 6 行的 import 本身，沒有任何使用；spotless 的 removeUnusedImports 因此判格式違規，`make lint` 必定失敗，worker 不能改已鎖定的測試，任何實作都過不了驗證指令。 |

## 自行驗證

在 `.worktrees/landing-e2e/api` 跑 `./mvnw -q -B spotless:check`（exit 1）：

```
[ERROR] Failed to execute goal com.diffplug.spotless:spotless-maven-plugin:3.10.4:check (default-cli) on project cdp-api: The following files had format violations:
[ERROR]     src/test/java/com/cdp/acceptance/landing-e2e/LandingE2eBase.java
[ERROR]         @@ -3,7 +3,6 @@
[ERROR]         -import·java.io.ByteArrayOutputStream;
[ERROR] Run 'mvn spotless:apply' to fix these violations.
```

違規只有這一個檔、這一個 hunk（刪第 6 行）；同目錄的 `DbtExampleAcceptanceTest.java`、`ExamplesContentAcceptanceTest.java`、`SqlExamplesAcceptanceTest.java` 及 worker 改的檔都沒有被列出。

## 測試應該怎麼改（qa）

- `api/src/test/java/com/cdp/acceptance/landing-e2e/LandingE2eBase.java` 第 6 行：整行刪除 `import java.io.ByteArrayOutputStream;`，其餘不動。
- 交件前在 worktree 的 `api/` 跑 `./mvnw -q spotless:check`（或 `make lint`）確認通過，再重新 lock。

## 契約問題

無。
