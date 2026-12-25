package com.cdp.acceptance.fieldregistryapi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.rabbitmq.RabbitMQContainer;

import com.cdp.CdpApplication;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;
import com.cdp.acceptance.support.TestKeys;

/**
 * 新設定都有預設值：不載入 test profile，只給 v0.4.0 既有的 .env 變數啟動 main 的 application.yml；
 * 時區無效時啟動失敗並說明原因。專屬容器（不走測試框架的連線注入）。
 */
class FieldSettingsStartupAcceptanceTest {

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
                "--ENGINE_POLL_INTERVAL=PT1S",
                "--ENGINE_BATCH_SIZE=100",
                "--ENGINE_DISPATCH_MAX_ATTEMPTS=5",
                "--ENGINE_DISPATCH_BACKOFF_INITIAL=PT10S",
                "--ENGINE_DISPATCH_BACKOFF_MAX=PT10M",
                "--OUTBOX_RELAY_POLL_INTERVAL=PT1S",
                "--OUTBOX_RELAY_BATCH_SIZE=100",
                "--OUTBOX_RELAY_RETRY_DELAY=PT30S",
                "--OUTBOX_RELAY_CONFIRM_TIMEOUT=PT5S",
                "--OUTBOX_RELAY_LEASE=PT30S",
                "--DELIVERY_REQUEUE_DELAY=PT5S",
                "--DELIVERY_SHUTDOWN_TIMEOUT=PT5S",
                "--CDP_SCHEDULER_POOL_SIZE=5",
                "--CDP_LOOP_MAX_DRAIN=PT10S",
                "--CDP_INGEST_API_KEY=" + TestKeys.INGEST,
                "--CDP_ADMIN_API_KEY=" + TestKeys.ADMIN,
                "--CDP_SESSION_IDLE_TIMEOUT=PT30M",
                "--CDP_PHONE_DEFAULT_COUNTRY_CODE=886",
                "--CDP_LANDING_POLL_INTERVAL=PT2S",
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

    private static String timeZone(ConfigurableApplicationContext ctx) throws Exception {
        int port = Integer.parseInt(ctx.getEnvironment().getProperty("local.server.port"));
        Resp r = AuthHttp.bearer(port, "GET", "/api/v1/settings", AuthHttp.ADMIN_KEY, null);
        assertThat(r.status()).as(r.body()).isEqualTo(200);
        return r.json().path("time_zone").asString();
    }

    @Test
    void existingEnvironment_startsWithDefaults() throws Exception {
        try (ConfigurableApplicationContext ctx = run()) {
            assertThat(timeZone(ctx)).isEqualTo("Asia/Taipei");
        }
    }

    @Test
    void timeZoneVariable_isUsed() throws Exception {
        try (ConfigurableApplicationContext ctx = run("--CDP_TIME_ZONE=Europe/Paris")) {
            assertThat(timeZone(ctx)).isEqualTo("Europe/Paris");
        }
    }

    @Test
    void invalidTimeZone_failsStartup_andSaysWhy() {
        for (String zone : List.of("Mars/Olympus", "+08:00")) {
            ConfigurableApplicationContext[] started = new ConfigurableApplicationContext[1];
            try {
                assertThatThrownBy(() -> started[0] = run("--CDP_TIME_ZONE=" + zone))
                        .as(zone)
                        .satisfies(t -> {
                            StringBuilder all = new StringBuilder();
                            for (Throwable c = t; c != null; c = c.getCause()) all.append(c).append('\n');
                            assertThat(all.toString()).containsPattern("CDP_TIME_ZONE|time-zone|時區");
                        });
            } finally {
                if (started[0] != null) started[0].close();
            }
        }
    }
}
