package com.cdp.acceptance.audiencecoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.test.context.TestPropertySource;

import com.cdp.acceptance.security.AuthHttp.Resp;

/**
 * 查詢逾時與同時執行上限（audience.md §2、design 做法 #3）。另一條連線鎖住 profile 表讓查詢卡住，
 * 不靠資料量製造慢查詢。
 */
@TestPropertySource(properties = {
    "cdp.audience.query-timeout=PT2S",
    "CDP_AUDIENCE_ESTIMATE_TIMEOUT=PT2S",
    "cdp.audience.query-concurrency=2"
})
@ExtendWith(OutputCaptureExtension.class)
class QueryLimitAcceptanceTest extends AudienceBase {

    private Connection lockProfiles() throws SQLException {
        Connection c = DriverManager.getConnection(
                env.getProperty("spring.datasource.url"),
                env.getProperty("spring.datasource.username"),
                env.getProperty("spring.datasource.password"));
        c.setAutoCommit(false);
        try (Statement st = c.createStatement()) {
            st.execute("lock table profile in access exclusive mode");
        }
        return c;
    }

    private static CompletableFuture<Resp> async(ExecutorService pool, Call call) {
        return CompletableFuture.supplyAsync(() -> {
            try {
                return call.run();
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        }, pool);
    }

    @Test
    void slowQueriesReturn503_andWorkAgainAfterwards(CapturedOutput output) throws Exception {
        String a = person("city", "台北");
        String secret = "SECRET-" + uniq();
        Map<String, Object> d = def(attr("city", "NEQ", secret));
        String id = createId(d);

        ExecutorService pool = Executors.newCachedThreadPool();
        try (Connection lock = lockProfiles()) {
            List<CompletableFuture<Resp>> calls = List.of(
                    async(pool, () -> key("POST", "/api/v1/audiences/estimate", obj("definition", d))),
                    async(pool, () -> key("POST", "/api/v1/audiences/sample", obj("definition", d))),
                    async(pool, () -> key("GET", "/api/v1/audiences/" + id + "/estimate", null)),
                    async(pool, () -> key("GET", "/api/v1/audiences/" + id + "/sample", null)));
            for (CompletableFuture<Resp> call : calls) {
                assertProblem(call.get(30, TimeUnit.SECONDS), 503, "AUDIENCE_QUERY_TIMEOUT");
            }
            lock.rollback();
        } finally {
            pool.shutdownNow();
        }
        assertThat(output.getAll()).doesNotContain(secret);
        assertThat(savedEstimate(id).path("count").asInt()).isEqualTo(1);
        assertThat(sampleIds(savedSample(id))).containsExactly(a);
    }

    @Test
    void tooManyQueriesDoNotStarveTheRestOfThePlatform() throws Exception {
        person("city", "台北");
        Map<String, Object> d = def(attr("city", "EQ", "台北"));
        // 先跑一次，確認功能存在再鎖表
        assertThat(estimate(d).path("count").asInt()).isEqualTo(1);

        ExecutorService pool = Executors.newCachedThreadPool();
        try (Connection lock = lockProfiles()) {
            List<CompletableFuture<Resp>> calls = new ArrayList<>();
            // 多於資料庫連線池（預設 10）
            for (int i = 0; i < 15; i++) {
                calls.add(async(pool, () -> key("POST", "/api/v1/audiences/estimate", obj("definition", d))));
            }
            Thread.sleep(700);
            long begin = System.nanoTime();
            ok(key("GET", "/api/v1/fields", null), 200);
            assertThat(TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - begin))
                    .as("其他查詢拿得到資料庫連線").isLessThan(1000);
            for (CompletableFuture<Resp> call : calls) {
                assertProblem(call.get(30, TimeUnit.SECONDS), 503, "AUDIENCE_QUERY_TIMEOUT");
            }
            lock.rollback();
        } finally {
            pool.shutdownNow();
        }
        // 名額有放回去；事件照常攝取
        for (int i = 0; i < 3; i++) assertThat(estimate(d).path("count").asInt()).isEqualTo(1);
        order(person("city", "台北"), 1, daysAgo(1));
        assertThat(count("select count(*) from event")).isEqualTo(1);
    }
}
