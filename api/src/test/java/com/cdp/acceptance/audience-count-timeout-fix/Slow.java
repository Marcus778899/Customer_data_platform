package com.cdp.acceptance.audiencecounttimeoutfix;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Duration;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;

import com.cdp.acceptance.security.AuthHttp.Resp;

/**
 * 時間上限驗收共用：另一條連線鎖表讓查詢卡住，不靠資料量。各測試類別的短上限 {@link #SHORT}（2 秒）、長上限
 * {@link #LONG}（10 秒），鎖 {@link #HOLD}（4 秒）= 比短的久、比長的短；判斷界線都留 3 秒以上給慢的 CI。
 */
public final class Slow {

    public static final String SHORT = "cdp.audience.query-timeout=PT2S";
    public static final String LONG = "CDP_AUDIENCE_ESTIMATE_TIMEOUT=PT10S";
    public static final Duration HOLD = Duration.ofSeconds(4);
    /** 受短上限（2 秒）約束的回應一定比這個快；受長上限（10 秒）約束的一定比它慢。 */
    public static final Duration SHORT_BOUND = Duration.ofSeconds(7);
    /** 長上限（10 秒）到期的回應不會比這個早。 */
    public static final Duration LONG_AT_LEAST = Duration.ofSeconds(9);
    public static final Duration LONG_AT_MOST = Duration.ofSeconds(25);

    private Slow() {}

    public record Timed(Resp resp, Duration took) {}

    /** 持有 table 的獨占鎖，close() 放開。不走連線池。 */
    public static final class Lock implements AutoCloseable {
        private final Connection connection;

        private Lock(Connection connection) {
            this.connection = connection;
        }

        @Override
        public void close() throws SQLException {
            if (connection.isClosed()) return;
            try {
                connection.rollback();
            } finally {
                connection.close();
            }
        }
    }

    public static Lock lock(Environment env, String table) throws SQLException {
        Connection c = DriverManager.getConnection(
                env.getProperty("spring.datasource.url"),
                env.getProperty("spring.datasource.username"),
                env.getProperty("spring.datasource.password"));
        try (Statement st = c.createStatement()) {
            // 測試自己出錯時鎖也會在 90 秒後放掉
            st.execute("set idle_in_transaction_session_timeout = '90s'");
            st.execute("set lock_timeout = '10s'");
            c.setAutoCommit(false);
            st.execute("lock table " + table + " in access exclusive mode");
        } catch (SQLException e) {
            c.close();
            throw e;
        }
        return new Lock(c);
    }

    /** 等到同一個資料庫上至少有 n 個查詢在等鎖（也就是已經拿到名額、正在算）。 */
    public static void awaitBlocked(JdbcTemplate jdbc, int n) throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(8);
        int seen = 0;
        while (System.nanoTime() < deadline) {
            seen = jdbc.queryForObject(
                    "select count(*) from pg_stat_activity where datname = current_database()"
                            + " and wait_event_type = 'Lock'",
                    Integer.class);
            if (seen >= n) return;
            Thread.sleep(50);
        }
        assertThat(seen).as("卡在鎖上的查詢數").isGreaterThanOrEqualTo(n);
    }

    /** 用專屬執行緒送出，記下花多久。 */
    public static CompletableFuture<Timed> start(Callable<Resp> call) {
        ExecutorService pool = Executors.newSingleThreadExecutor();
        long begin = System.nanoTime();
        CompletableFuture<Timed> future = CompletableFuture.supplyAsync(
                () -> {
                    try {
                        Resp r = call.call();
                        return new Timed(r, Duration.ofNanos(System.nanoTime() - begin));
                    } catch (Exception e) {
                        throw new IllegalStateException(e);
                    }
                },
                pool);
        pool.shutdown();
        return future;
    }

    public static Timed get(CompletableFuture<Timed> future) throws Exception {
        return future.get(40, TimeUnit.SECONDS);
    }
}
