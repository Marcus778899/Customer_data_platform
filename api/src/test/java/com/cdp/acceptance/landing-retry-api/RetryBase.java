package com.cdp.acceptance.landingretryapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import org.junit.jupiter.api.AfterEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistrar;

import com.cdp.acceptance.engine.EngineTestSupport;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;
import com.cdp.acceptance.support.SharedContainers;

import tools.jackson.databind.json.JsonMapper;

/**
 * landing-retry-api 驗收共用：真實 HTTP＋Testcontainers＋真實時鐘；送件方用真的 DB 登入帳號（JDBC）。
 * 暫時錯誤用 {@code event} 表上的 BEFORE INSERT trigger 造（事件列認到客戶後才會寫 event，trigger 才會觸發）；
 * 觸發次數用 sequence 記（不隨交易回滾），開關用一張控制表。
 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "cdp.engine.poll-interval=PT1H",
            "cdp.relay.poll-interval=PT1H",
            "spring.rabbitmq.listener.simple.auto-startup=false",
            "cdp.landing.poll-interval=PT0.2S",
            "cdp.landing.batch-size=50",
            "cdp.landing.retry-interval=PT0S",
            "cdp.landing.profile-wait=PT60S",
            "cdp.landing.max-attempts=3"
        })
@ActiveProfiles("test")
@Import(RetryBase.Containers.class)
abstract class RetryBase {

    @TestConfiguration(proxyBeanMethods = false)
    static class Containers {
        @Bean
        DynamicPropertyRegistrar sharedContainers(Environment env) {
            return SharedContainers.registrar(false);
        }
    }

    protected static final JsonMapper JSON = new JsonMapper();
    protected static final String SENDER_PASSWORD = "sender-pw-" + UUID.randomUUID();
    protected static final int MAX_ATTEMPTS = 3;

    @LocalServerPort protected int port;
    @Autowired protected JdbcTemplate jdbc;
    @Autowired protected Environment env;

    private final java.util.List<Fault> faults = new java.util.ArrayList<>();
    private final java.util.List<String> senders = new java.util.ArrayList<>();

    protected static String uniq() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    protected String createSender() {
        String name = "etl_" + uniq();
        jdbc.execute("CREATE ROLE " + name + " LOGIN PASSWORD '" + SENDER_PASSWORD + "' IN ROLE cdp_landing_sender");
        senders.add(name);
        return name;
    }

    protected Connection connect(String sender) throws SQLException {
        Connection c = DriverManager.getConnection(env.getProperty("spring.datasource.url"), sender, SENDER_PASSWORD);
        c.setAutoCommit(true);
        return c;
    }

    protected static String json(Object o) {
        return JSON.writeValueAsString(o);
    }

    protected static Map<String, Object> ident(String type, String value) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", type);
        m.put("value", value);
        return m;
    }

    protected long sendEvent(String sender, String batch, String externalKey, String email) throws SQLException {
        try (Connection c = connect(sender);
                PreparedStatement ps =
                        c.prepareStatement(
                                "INSERT INTO landing.event_import"
                                        + " (batch_id, external_key, name, occurred_at, identifiers, properties, backfill)"
                                        + " VALUES (?, ?, ?, ?, ?::jsonb, NULL, false)")) {
            ps.setString(1, batch);
            ps.setString(2, externalKey);
            ps.setString(3, "evt_" + uniq());
            ps.setObject(4, OffsetDateTime.now().minusMinutes(1));
            ps.setString(5, json(List.of(ident("EMAIL", email))));
            ps.executeUpdate();
        }
        return jdbc.queryForObject(
                "select max(seq) from landing.event_import where source_id = ? and batch_id = ?",
                Long.class, sender, batch);
    }

    /** 送件方看到的結果（結果 view）。 */
    protected Map<String, Object> result(String sender, long seq) {
        try (Connection c = connect(sender);
                PreparedStatement ps =
                        c.prepareStatement(
                                "select status, reason, event_id, profile_id, attempts"
                                        + " from landing.event_import_result where seq = ?")) {
            ps.setLong(1, seq);
            try (ResultSet rs = ps.executeQuery()) {
                if (!rs.next()) return null;
                Map<String, Object> m = new LinkedHashMap<>();
                for (String col : List.of("status", "reason", "event_id", "profile_id", "attempts")) {
                    m.put(col, rs.getObject(col));
                }
                return m;
            }
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    protected Map<String, Object> awaitFinal(String sender, long seq) throws Exception {
        return await("final status seq=" + seq, () -> {
            Map<String, Object> r = result(sender, seq);
            return r != null && !"PENDING".equals(r.get("status")) ? r : null;
        });
    }

    /** 底表上的內部計數（送件方看不到；測試以擁有者連線讀）。 */
    protected int failures(long seq) {
        return jdbc.queryForObject("select failures from landing.event_import where seq = ?", Integer.class, seq);
    }

    protected int attempts(long seq) {
        return jdbc.queryForObject("select attempts from landing.event_import where seq = ?", Integer.class, seq);
    }

    protected static <T> T await(String what, Supplier<T> probe) throws Exception {
        long deadline = System.currentTimeMillis() + 30_000;
        while (System.currentTimeMillis() < deadline) {
            T v = probe.get();
            if (v != null) return v;
            Thread.sleep(50);
        }
        throw new AssertionError("timeout waiting for " + what);
    }

    protected int coreEventCount(String sender) {
        return jdbc.queryForObject("select count(*) from event where source_id = ?", Integer.class, sender);
    }

    protected String createCoreProfile(String email) throws Exception {
        String id = EngineTestSupport.ulid();
        Resp r = AuthHttp.bearer(port, "PUT", "/api/v1/profiles/" + id, AuthHttp.INGEST_KEY,
                json(Map.of("identifiers", List.of(ident("EMAIL", email)))));
        assertThat(r.status()).as(r.body()).isEqualTo(200);
        return id;
    }

    // ---------- 造錯：event 的 INSERT trigger ----------

    /** 只對該送件帳號寫的 event 生效；開關關著時不丟錯也不計數。 */
    protected final class Fault {
        final String id = "zz_rf_" + uniq();
        final String sender;
        final int failFirst;

        Fault(String sender, int failFirst) {
            this.sender = sender;
            this.failFirst = failFirst;
        }

        /** 開關開著時，每次寫該帳號的 event 先 nextval；前 failFirst 次丟例外，其餘放行。 */
        void install() {
            jdbc.execute("CREATE TABLE " + id + "_ctl (on_flag boolean NOT NULL)");
            jdbc.execute("INSERT INTO " + id + "_ctl VALUES (false)");
            jdbc.execute("CREATE SEQUENCE " + id + "_seq");
            jdbc.execute(
                    "CREATE FUNCTION " + id + "_fn() RETURNS trigger LANGUAGE plpgsql AS $f$ "
                            + "DECLARE n bigint; "
                            + "BEGIN "
                            + "IF (SELECT on_flag FROM " + id + "_ctl) THEN "
                            + "  n := nextval('" + id + "_seq'); "
                            + "  IF n <= " + failFirst + " THEN RAISE EXCEPTION 'injected transient failure %', n; END IF; "
                            + "END IF; "
                            + "RETURN NEW; END $f$");
            jdbc.execute("CREATE TRIGGER " + id + "_trg BEFORE INSERT ON event FOR EACH ROW "
                    + "WHEN (NEW.source_id = '" + sender + "') EXECUTE FUNCTION " + id + "_fn()");
            faults.add(this);
        }

        void enable() {
            jdbc.execute("UPDATE " + id + "_ctl SET on_flag = true");
        }

        void disable() {
            jdbc.execute("UPDATE " + id + "_ctl SET on_flag = false");
        }

        /** 開關開著期間 event INSERT 觸發 trigger 的次數（含丟例外的與放行的）。 */
        long calls() {
            Boolean called = jdbc.queryForObject("select is_called from " + id + "_seq", Boolean.class);
            return called ? jdbc.queryForObject("select last_value from " + id + "_seq", Long.class) : 0L;
        }

        void drop() {
            jdbc.execute("DROP TRIGGER IF EXISTS " + id + "_trg ON event");
            jdbc.execute("DROP FUNCTION IF EXISTS " + id + "_fn()");
            jdbc.execute("DROP SEQUENCE IF EXISTS " + id + "_seq");
            jdbc.execute("DROP TABLE IF EXISTS " + id + "_ctl");
        }
    }

    protected Fault installFault(String sender, int failFirst) {
        Fault f = new Fault(sender, failFirst);
        f.install();
        return f;
    }

    /** 等客戶的事件列在重試間隔 0 時一直到期、seq 又最小，留著會讓同一資料庫後面的測試輪不到（#547）。 */
    @AfterEach
    void deleteWaitingRows() {
        for (String sender : senders) {
            jdbc.update("delete from landing.event_import where source_id = ? and status = 'PENDING'", sender);
        }
        senders.clear();
    }

    @AfterEach
    void dropFaults() {
        for (Fault f : faults) f.drop();
        faults.clear();
    }
}
