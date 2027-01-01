package com.cdp.acceptance.audiencecounttimeoutfix;

import static com.cdp.acceptance.security.AuthHttp.ADMIN_KEY;
import static com.cdp.acceptance.security.AuthHttp.INGEST_KEY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;

import com.cdp.CdpApplication;
import com.cdp.acceptance.engine.EngineTestSupport;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;
import com.cdp.acceptance.support.SharedContainers;
import com.cdp.acceptance.support.TestKeys;

/**
 * CDP_AUDIENCE_ESTIMATE_TIMEOUT：沒設或空字串 = 45 秒；0、負數、亂寫拒絕啟動；比短的小也照樣啟動。不載入 test
 * profile，以環境變數名稱啟動 main 的 application.yml。
 *
 * <p>不真的等 45 秒：啟動後把 profile 換成只有 {@code statement_timeout} 等於指定值時才看得到資料的 view，試算、樣本、
 * 匯出預覽數得到人，就代表那次查詢用的正是這個上限。
 */
@Timeout(value = 10, unit = TimeUnit.MINUTES, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class EstimateTimeoutSettingsAcceptanceTest {

    private static final String NAME = "CDP_AUDIENCE_ESTIMATE_TIMEOUT";

    private static ConfigurableApplicationContext run(String... extra) {
        Map<String, Object> containers = new LinkedHashMap<>();
        SharedContainers.registrar(false).accept((key, value) -> containers.put(key, value.get()));
        List<String> args = new ArrayList<>(List.of(
                "--API_PORT=0",
                "--POSTGRES_HOST=unused", "--POSTGRES_PORT=1", "--POSTGRES_DB=unused",
                "--POSTGRES_USER=unused", "--POSTGRES_PASSWORD=unused",
                "--RABBITMQ_HOST=unused", "--RABBITMQ_PORT=1", "--RABBITMQ_USER=unused",
                "--RABBITMQ_PASSWORD=unused",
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
                "--CDP_TRUSTED_PROXIES=-",
                "--CDP_AUDIENCE_SCAN_INTERVAL=PT1H",
                "--spring.rabbitmq.listener.simple.auto-startup=false"));
        containers.forEach((key, value) -> args.add("--" + key + "=" + value));
        args.addAll(List.of(extra));
        return new SpringApplicationBuilder(CdpApplication.class).run(args.toArray(String[]::new));
    }

    private static Resp ok(Resp r, int status) {
        assertThat(r.status()).as(r.body()).isEqualTo(status);
        return r;
    }

    /** 啟動後確認試算、樣本、匯出預覽的單次查詢上限是 expected（PostgreSQL 的寫法，例 45s）。 */
    private static void assertEstimateQueriesRunWith(String expected, String... settings) throws Exception {
        try (ConfigurableApplicationContext ctx = run(settings)) {
            int port = Integer.parseInt(ctx.getEnvironment().getProperty("local.server.port"));
            ok(AuthHttp.bearer(port, "POST", "/api/v1/fields", ADMIN_KEY,
                    "{\"scope\":\"PROFILE\",\"key\":\"probe_city\",\"display_name\":\"探測城市\","
                            + "\"data_type\":\"STRING\",\"sensitivity\":\"PUBLIC\"}"), 201);
            ok(AuthHttp.bearer(port, "PUT", "/api/v1/profiles/" + EngineTestSupport.ulid(), INGEST_KEY,
                    "{\"attributes\":{\"probe_city\":\"x\"}}"), 200);
            String definition = "{\"tree\":{\"type\":\"attribute\",\"field\":\"probe_city\",\"operator\":\"EQ\","
                    + "\"value\":\"x\"},\"exclusions\":[]}";
            String segment = ok(AuthHttp.bearer(port, "POST", "/api/v1/audiences", ADMIN_KEY,
                            "{\"name\":\"probe\",\"description\":null,\"definition\":" + definition + "}"), 201)
                    .json().path("segment_id").asString();
            String admin = AuthHttp.loginNewUser(port, "ADMIN");

            JdbcTemplate jdbc = ctx.getBean(JdbcTemplate.class);
            jdbc.execute("alter table profile rename to profile_probe_base");
            jdbc.execute("create view profile as select * from profile_probe_base"
                    + " where current_setting('statement_timeout') = '" + expected + "'");

            String body = "{\"definition\":" + definition + "}";
            assertThat(ok(AuthHttp.bearer(port, "POST", "/api/v1/audiences/estimate", ADMIN_KEY, body), 200)
                            .json().path("count").asInt())
                    .as("試算的 statement_timeout 應是 %s", expected).isEqualTo(1);
            assertThat(ok(AuthHttp.bearer(port, "POST", "/api/v1/audiences/sample", ADMIN_KEY, body), 200)
                            .json().path("items").size())
                    .as("樣本的 statement_timeout 應是 %s", expected).isEqualTo(1);
            assertThat(ok(AuthHttp.session(port, "POST", "/api/v1/exports/preview", admin,
                            "{\"segment_id\":\"" + segment + "\",\"identifiers\":[]}"), 200)
                            .json().path("counts").path("members").asInt())
                    .as("匯出預覽的 statement_timeout 應是 %s", expected).isEqualTo(1);
        }
    }

    @Test
    void unset_is45Seconds_whateverTheShortLimitIs() throws Exception {
        assertEstimateQueriesRunWith("45s");
        assertEstimateQueriesRunWith("45s", "--CDP_AUDIENCE_QUERY_TIMEOUT=PT3S");
    }

    @Test
    void blank_is45Seconds() throws Exception {
        assertEstimateQueriesRunWith("45s", "--" + NAME + "=", "--CDP_AUDIENCE_QUERY_TIMEOUT=");
    }

    @Test
    void setValue_isUsed_evenWhenShorterThanTheShortLimit() throws Exception {
        assertEstimateQueriesRunWith("7s", "--" + NAME + "=PT7S", "--CDP_AUDIENCE_QUERY_TIMEOUT=PT20S");
    }

    /** 沒帶單位的數字（45、45000）不是時間長度：不可默默當成毫秒。 */
    @Test
    void zeroNegativeOrNotADuration_refusesToStart_andNamesTheVariable() {
        for (String value : List.of("0", "PT0S", "-PT5S", "-1", "abc", "45 seconds please", "45", "45000")) {
            ConfigurableApplicationContext[] started = new ConfigurableApplicationContext[1];
            try {
                assertThatThrownBy(() -> started[0] = run("--" + NAME + "=" + value))
                        .as(NAME + "=" + value)
                        .satisfies(t -> {
                            StringBuilder all = new StringBuilder();
                            for (Throwable x = t; x != null; x = x.getCause()) all.append(x).append('\n');
                            assertThat(all.toString()).contains(NAME);
                        });
            } finally {
                if (started[0] != null) started[0].close();
            }
        }
    }
}
