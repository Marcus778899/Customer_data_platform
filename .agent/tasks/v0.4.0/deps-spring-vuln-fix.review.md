APPROVE c758648

# Review deps-spring-vuln-fix（PR #368）

必改問題：0。變更只有 `api/pom.xml`（+1／-2），在負責檔案內；沒動 `api/src/`、忽略設定、`.github/`。

## 1. parent 版本 4.1.4：妥當

| 套件 | 修正版（GitHub advisory） | 4.1.3 BOM | 4.1.4 BOM |
|---|---|---|---|
| tomcat-embed-core | 11.0.29 | 11.0.27（不足） | 11.0.30 |
| spring-boot-security | 4.1.3 | 4.1.3 | 4.1.4 |
| spring-security-web | 7.1.3 | 7.1.3 | 7.1.4 |

- 4.1.3 的值查自 Boot v4.1.3 tag 的 `gradle.properties` 與 release notes，4.1.4 查自本機的 BOM pom。選 4.1.3 還要另外覆寫 tomcat；4.1.4 一次涵蓋，符合派工單「優先升 parent patch」。
- 仍在 4.1 線，技術棧不變（INIT-01 #1），不需 D-編號。

## 2. 移除 `rabbit-amqp-client.version` 覆寫：妥當

- 覆寫由 27cb351 加入，原因是 4.1.2 BOM 為 5.30.0，低於當時的修正版 5.36.1（deps-security-upgrade）。
- 4.1.4 BOM 已是 5.37.1；留著 5.37.0 反而降版，以後也會擋住 BOM 的修正。5.37.1 的 release notes 寫明與 5.37.0 相容。

## 3. 連帶升版風險：低

讀各套件 release notes，再 grep 本專案用法：

| 套件 | 可能影響 | 本專案 |
|---|---|---|
| spring-framework 7.0.10→7.0.12 | 7.0.11 修 13 個 CVE；RowMapper、cron、`@Retryable` 行為修正 | main 沒用 `SimplePropertyRowMapper`、`DataClassRowMapper`、`@Retryable`、cron |
| spring-security 7.1.2→7.1.4 | 修 4 個 CVE；`AuthorityAuthorizationManager` 容許重複權限 | 沒用 `IpAddressMatcher`、WebAuthn、RSocket；`SecurityConfig` 的字串 `requestMatchers` 不受影響，`RoleMatrixAcceptanceTest`、`DefaultDenyAcceptanceTest` 在 CI 通過 |
| spring-amqp 4.1.2→4.1.4（回報沒列） | 轉換失敗、致命訊息時 consumer 不再停止；修 6 個 CVE | `DeliveryConsumer` 用 `ImmediateRequeueAmqpException`／`AmqpRejectAndDontRequeueException`，release notes 沒有改這兩者的語意；含 RabbitMQ 容器的驗收測試通過 |
| tomcat 11.0.27→11.0.30 | `TrustedProxiesTomcatCustomizer` 直接用 `RemoteIpValve`、`ValveBase` | 編譯通過；`TrustedProxies*` 單元與驗收測試在 CI 全過（來源 IP、登入限速 D-091） |
| jackson 3.1.7→3.1.9 | 無效 UTF-8、屬性名稱中落單的 surrogate 改為拒絕 | main 沒有 `@Json*` 註解；只影響本來就不合法的 JSON，屬收緊 |
| postgresql 42.7.14→42.7.15 | SQL 解析修正；`ssl` 參數值變嚴 | 連線字串只有 `logServerErrorDetail=false`；沒用 JDBC escape、COPY、`preferQueryMode` |

flyway、hikaricp、testcontainers、mockito 版本不變。Boot 4.1.4 唯一的 Attention Required（gRPC reflection）與本專案無關。

## 4. CI 與驗收條件

自己讀 run 51767835601（head c758648）的 log：

- Check：`Tests run: 904, Failures: 0, Errors: 0, Skipped: 0`、BUILD SUCCESS，啟動版本 v4.1.4；前端 1298 passed
- Security：gitleaks no leaks；osv-scanner 掃 `package-lock.json` 280 個、`api/pom.xml` 18 個套件，No issues found
- 漏洞功能未使用的結論成立；本次仍應升版，因為掃描以版本判定

沒有做的：本機沒有重跑測試，以 CI 為準；tomcat changelog 只用關鍵字篩過，沒有逐條讀。

## 建議（不擋合併）

1. `docs/design/INIT-01.md`:9、`docs/design/DESIGN-01.md`:15 仍寫 Boot 4.1.1，下張 architect 單改成「4.1.x，以 `api/pom.xml` 為準」。
2. security v0.4.0 審的是 86f1c99，本單合併後相依有變；發版前請 security 確認這個差異。
