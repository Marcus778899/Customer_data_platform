package com.cdp.acceptance.exportcoreapi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.rabbitmq.RabbitMQContainer;

import com.cdp.CdpApplication;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;
import com.cdp.acceptance.support.TestKeys;

import tools.jackson.databind.JsonNode;

/**
 * export.md §5 的三個設定：不載入 test profile，以環境變數名稱啟動 main 的 application.yml。空白用預設、超出範圍拒絕啟動。
 */
@Timeout(value = 10, unit = TimeUnit.MINUTES, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class ExportSettingsAcceptanceTest {

    private static final String CSV = "CDP_EXPORT_CSV_RETENTION";
    private static final String KEEP = "CDP_EXPORT_RETENTION";
    private static final String TIMEOUT = "CDP_EXPORT_TIMEOUT";

    private static PostgreSQLContainer pg;
    private static RabbitMQContainer mq;

    @BeforeAll
    static void start() {
        pg = new PostgreSQLContainer("postgres:18-alpine");
        mq = new RabbitMQContainer("rabbitmq:4.3-management-alpine");
        pg.start();
        mq.start();
    }

    @AfterAll
    static void stop() {
        if (pg != null) pg.stop();
        if (mq != null) mq.stop();
    }

    private static ConfigurableApplicationContext run(String... extra) {
        List<String> args = new ArrayList<>(List.of(
                "--API_PORT=0",
                "--POSTGRES_HOST=" + pg.getHost(),
                "--POSTGRES_PORT=" + pg.getMappedPort(5432),
                "--POSTGRES_DB=" + pg.getDatabaseName(),
                "--POSTGRES_USER=" + pg.getUsername(),
                "--POSTGRES_PASSWORD=" + pg.getPassword(),
                "--RABBITMQ_HOST=" + mq.getHost(),
                "--RABBITMQ_PORT=" + mq.getAmqpPort(),
                "--RABBITMQ_USER=" + mq.getAdminUsername(),
                "--RABBITMQ_PASSWORD=" + mq.getAdminPassword(),
                "--RABBITMQ_CONNECTION_TIMEOUT=PT10S",
                "--ENGINE_POLL_INTERVAL=PT1H",
                "--ENGINE_BATCH_SIZE=100",
                "--ENGINE_DISPATCH_MAX_ATTEMPTS=5",
                "--ENGINE_DISPATCH_BACKOFF_INITIAL=PT10S",
                "--ENGINE_DISPATCH_BACKOFF_MAX=PT10M",
                "--OUTBOX_RELAY_POLL_INTERVAL=PT1H",
                "--OUTBOX_RELAY_BATCH_SIZE=100",
                "--OUTBOX_RELAY_RETRY_DELAY=PT30S",
                "--OUTBOX_RELAY_CONFIRM_TIMEOUT=PT5S",
                "--OUTBOX_RELAY_LEASE=PT30S",
                "--DELIVERY_REQUEUE_DELAY=PT5S",
                "--DELIVERY_SHUTDOWN_TIMEOUT=PT5S",
                "--CDP_SCHEDULER_POOL_SIZE=8",
                "--CDP_LOOP_MAX_DRAIN=PT10S",
                "--CDP_INGEST_API_KEY=" + TestKeys.INGEST,
                "--CDP_ADMIN_API_KEY=" + TestKeys.ADMIN,
                "--CDP_SESSION_IDLE_TIMEOUT=PT30M",
                "--CDP_PHONE_DEFAULT_COUNTRY_CODE=886",
                "--CDP_LANDING_POLL_INTERVAL=PT1H",
                "--CDP_LANDING_BATCH_SIZE=500",
                "--CDP_LANDING_RETRY_INTERVAL=PT1M",
                "--CDP_LANDING_PROFILE_WAIT=PT1H",
                "--CDP_LANDING_MAX_ATTEMPTS=5",
                "--CDP_LANDING_RETENTION=P7D",
                "--CDP_LANDING_FAILED_RETENTION=P30D",
                "--CDP_LOGIN_MAX_FAILURES=5",
                "--CDP_LOGIN_LOCKOUT=PT15M",
                "--CDP_TRUSTED_PROXIES=-"));
        args.addAll(List.of(extra));
        return new SpringApplicationBuilder(CdpApplication.class).run(args.toArray(String[]::new));
    }

    /** 做一份空名單，回傳它的兩個期限距 snapshot_at 多久。 */
    private static List<Duration> retentionsOf(ConfigurableApplicationContext ctx) throws Exception {
        int port = Integer.parseInt(ctx.getEnvironment().getProperty("local.server.port"));
        String admin = AuthHttp.loginNewUser(port, "ADMIN");
        // 同一個資料庫重複使用：名稱每次不同
        String name = "設定" + System.nanoTime();
        Resp field = AuthHttp.bearer(port, "POST", "/api/v1/fields", AuthHttp.ADMIN_KEY,
                "{\"scope\":\"PROFILE\",\"key\":\"settings_grp\",\"display_name\":\"設定分組\","
                        + "\"data_type\":\"STRING\",\"sensitivity\":\"PUBLIC\"}");
        assertThat(field.status()).as(field.body()).isIn(201, 409);
        Resp audience = AuthHttp.bearer(port, "POST", "/api/v1/audiences", AuthHttp.ADMIN_KEY,
                "{\"name\":\"" + name + "\",\"description\":null,\"definition\":{\"tree\":{\"type\":\"attribute\","
                        + "\"field\":\"settings_grp\",\"operator\":\"EQ\",\"value\":\"none\"},\"exclusions\":[]}}");
        assertThat(audience.status()).as(audience.body()).isEqualTo(201);
        Resp created = AuthHttp.session(port, "POST", "/api/v1/exports", admin,
                "{\"segment_id\":\"" + audience.json().path("segment_id").asString()
                        + "\",\"segment_version\":1,\"identifiers\":[\"EMAIL\"],\"attributes\":[]}");
        assertThat(created.status()).as(created.body()).isEqualTo(201);
        String id = created.json().path("export_id").asString();
        JsonNode e = null;
        for (int i = 0; i < 5; i++) {
            ExportBase.runLoopOn(ctx);
            e = AuthHttp.session(port, "GET", "/api/v1/exports/" + id, admin, null).json().path("export");
            if (!"PREPARING".equals(e.path("status").asString())) break;
            // 啟動時的第一輪可能正在做這份
            Thread.sleep(500);
        }
        assertThat(e.path("status").asString()).as(e.toString()).isEqualTo("READY");
        OffsetDateTime snapshot = OffsetDateTime.parse(e.path("snapshot_at").asString());
        return List.of(
                Duration.between(snapshot, OffsetDateTime.parse(e.path("csv_expires_at").asString())),
                Duration.between(snapshot, OffsetDateTime.parse(e.path("expires_at").asString())));
    }

    private static void assertStarts(Duration csv, Duration keep, String... args) throws Exception {
        try (ConfigurableApplicationContext ctx = run(args)) {
            assertThat(retentionsOf(ctx)).containsExactly(csv, keep);
        }
    }

    @Test
    void unsetOrBlank_useTheDefaults() throws Exception {
        assertStarts(Duration.ofDays(7), Duration.ofDays(180));
        assertStarts(Duration.ofDays(7), Duration.ofDays(180), "--" + CSV + "=", "--" + KEEP + "=",
                "--" + TIMEOUT + "=");
    }

    @Test
    void shorterValues_areUsed() throws Exception {
        assertStarts(Duration.ofDays(2), Duration.ofDays(3),
                "--" + CSV + "=P2D", "--" + KEEP + "=P3D", "--" + TIMEOUT + "=PT1H");
    }

    /** 沒帶單位的數字不是期間格式（§5）：不可默默當成毫秒。 */
    @Test
    void numbersWithoutUnit_refuseToStart_andNameTheVariable() {
        assertRefused(List.of(
                new String[] {CSV, "604800"},
                new String[] {KEEP, "15552000"},
                new String[] {TIMEOUT, "300000"}));
    }

    @Test
    void valuesOutOfRange_refuseToStart_andNameTheVariable() {
        List<String[]> cases = List.of(
                new String[] {CSV, "PT0S"},
                new String[] {CSV, "P7DT1S"},
                new String[] {CSV, "seven days"},
                new String[] {KEEP, "P180DT1S"},
                // 要比 CSV 期限（預設 7 天）長至少 1 天
                new String[] {KEEP, "P7DT23H"},
                new String[] {KEEP, "abc"},
                new String[] {TIMEOUT, "PT0S"},
                new String[] {TIMEOUT, "PT1H1S"},
                new String[] {TIMEOUT, "5m please"});
        assertRefused(cases);
    }

    private static void assertRefused(List<String[]> cases) {
        for (String[] c : cases) {
            ConfigurableApplicationContext[] started = new ConfigurableApplicationContext[1];
            try {
                assertThatThrownBy(() -> started[0] = run("--" + c[0] + "=" + c[1]))
                        .as(c[0] + "=" + c[1])
                        .satisfies(t -> {
                            StringBuilder all = new StringBuilder();
                            for (Throwable x = t; x != null; x = x.getCause()) all.append(x).append('\n');
                            assertThat(all.toString()).contains(c[0]);
                        });
            } finally {
                if (started[0] != null) started[0].close();
            }
        }
    }
}
