PASS c758648

# QA deps-spring-vuln-fix（PR #368）

PR head = `c758648e344daa624e5b0e134e2ac43cba67cb4a`。CI run 51767835601 三個 job 的 head_sha 都是它（checkout 為與 develop 5cc29df 的合併 commit 18c94a5）。worktree `git status` 乾淨。

變更只有 `api/pom.xml`：Boot parent 4.1.2 -> 4.1.4、刪除 `rabbit-amqp-client.version=5.37.0` 覆寫。禁區未動。diff 沒有寫死的設定值。

## 驗收條件 1：解析版本（PASS）
`./mvnw -o -B -ntp dependency:tree`，BUILD SUCCESS：

    org.apache.tomcat.embed:tomcat-embed-core:jar:11.0.30      (需 >= 11.0.29)
    org.springframework.boot:spring-boot-security:jar:4.1.4    (需 >= 4.1.3)
    org.springframework.security:spring-security-web:jar:7.1.4 (需 >= 7.1.3)
    com.rabbitmq:amqp-client:jar:5.37.1                        (刪覆寫後未降版)

修正版門檻另用 `gh api /advisories/<GHSA>` 核對過，與派工單一致。

## 驗收條件 2：CI Security job（PASS）
job 160037890950 success：

    gitleaks: no leaks found
    Scanned .../package-lock.json file and found 280 packages
    Scanned .../api/pom.xml file and found 18 packages
    No issues found

對照 #366 失敗的 job 160032926687：同樣是 280／18 個套件，當時報 3 個漏洞（tomcat-embed-core 11.0.27、spring-boot-security 4.1.2、spring-security-web 7.1.2，皆為遞移相依），所以這次的 0 不是掃描範圍變小。`osv-scanner.toml` 沒有任何忽略條目。

## 驗收條件 3：測試（PASS）
本機（worker 同樣的 sandbox 變通：JAVA_TOOL_OPTIONS 指定 tmpdir 與 mockito javaagent、MAVEN_ARGS=-o）`make check CONTAINER_TESTS=skip`，exit 0：

    Docker not reachable or CONTAINER_TESTS=skip: skipping container tests (acceptance/, *IntegrationTest).
    Tests run: 254, Failures: 0, Errors: 0, Skipped: 0
    BUILD SUCCESS
     Test Files  123 passed (123)
          Tests  1298 passed (1298)
    check passed

（spotless、eslint／tsc lint 包含在內。）

含容器的測試以 CI Check job 160037970462 為準（success，9m0s，`make coverage`）：

    Creating container for image: postgres:18-alpine ... started
    :: Spring Boot ::                (v4.1.4)
    Tests run: 904, Failures: 0, Errors: 0, Skipped: 0
    BUILD SUCCESS
     Test Files  123 passed (123)
          Tests  1298 passed (1298)

log 內 acceptance 類別結果行 109 筆（原始碼 109 個 *Test.java）；persistence 的 3 個 *IntegrationTest 都有跑（6、9、8 個測試，Skipped 0）。含容器的測試確實執行，沒有被跳過。
覆蓋率閘門因沒有改到程式碼而略過（預期行為）。
`MakefileExportTest` 有 `assumeTrue`（既有），本次 CI Skipped 0。

## 驗收條件 4：回報內容（PASS）
- `grep -rnE 'RewriteValve|ELRequestMatcher|EndpointRequest|PathRequest' api/src api/pom.xml`：無輸出（exit 1）。
- 另搜 actuator／requestMatchers 等：main 只有 `SecurityConfig.java` 以字串樣式呼叫 `requestMatchers(...)`；actuator 只出現在兩個驗收測試的路徑斷言；dependency:tree 沒有 actuator。與回報結論一致。
- 用 `gh api .../releases/tags/v4.1.3`、`v4.1.4` 核對：唯一 Attention Required 是 4.1.4 預設關閉 gRPC reflection（本專案不用）。RabbitMQ 相關修正涉及 addresses／URI／SSL，本專案 `application.yml` 用 host／port，不受影響。回報「沒有破壞性變更」屬實。

## 其他
- compose.yaml、Makefile、.env.example 未改。派工單的 docker compose 測試指令受 guard hook 限制，未嘗試繞過，依驗收條件採 CI。
- scan 通道、整合單項目不適用。

## 建議（不影響判定）
- `docs/design/INIT-01.md`、`DESIGN-01.md` 仍寫 Boot 4.1.1（本單之前就已落後於 4.1.2），下張 architect 單可順手處理。
- guard hook 擋 `docker compose … run --rm test` 的既有問題仍在（布告欄已記）。
