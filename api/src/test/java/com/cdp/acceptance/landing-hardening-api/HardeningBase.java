package com.cdp.acceptance.landinghardeningapi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.AfterEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistrar;

import com.cdp.acceptance.support.SharedContainers;

import tools.jackson.databind.json.JsonMapper;

/** landing-hardening-api 驗收共用：送件方一律用真的 DB 登入帳號（JDBC）；收件區 0.2 秒取件、失敗立即重試、上限 3 次。 */
@SpringBootTest(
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
@Import(HardeningBase.Containers.class)
abstract class HardeningBase {

    @TestConfiguration(proxyBeanMethods = false)
    static class Containers {
        @Bean
        DynamicPropertyRegistrar sharedContainers(Environment env) {
            return SharedContainers.registrar(false);
        }
    }

    protected static final JsonMapper JSON = new JsonMapper();
    protected static final String SENDER_PASSWORD = "sender-pw-" + UUID.randomUUID();

    @Autowired protected JdbcTemplate jdbc;
    @Autowired protected Environment env;

    private final java.util.List<String> senders = new java.util.ArrayList<>();

    protected static String uniq() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    protected static String emailIdentifiers(String email) {
        return JSON.writeValueAsString(List.of(Map.of("type", "EMAIL", "value", email)));
    }

    protected String createSender() {
        String name = "etl_" + uniq();
        jdbc.execute("CREATE ROLE " + name + " LOGIN PASSWORD '" + SENDER_PASSWORD + "' IN ROLE cdp_landing_sender");
        senders.add(name);
        return name;
    }

    /** 等客戶的事件列在重試間隔 0 時一直到期、seq 又最小，留著會讓同一資料庫後面的測試輪不到（#547）。 */
    @AfterEach
    void deleteWaitingRows() {
        for (String sender : senders) {
            jdbc.update("delete from landing.event_import where source_id = ? and status = 'PENDING'", sender);
        }
        senders.clear();
    }

    protected Connection connect(String sender) throws SQLException {
        return DriverManager.getConnection(env.getProperty("spring.datasource.url"), sender, SENDER_PASSWORD);
    }

    /** 客戶列的送件欄位；沒改的欄位是合法的小值。 */
    protected static Map<String, Object> profileColumns() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("batch_id", "b-" + uniq());
        m.put("identifiers", emailIdentifiers("p-" + uniq() + "@example.com"));
        m.put("attributes", null);
        m.put("source_payload", null);
        return m;
    }

    protected static Map<String, Object> eventColumns() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("batch_id", "b-" + uniq());
        m.put("external_key", "k-" + uniq());
        m.put("name", "order_completed");
        m.put("occurred_at", OffsetDateTime.now().minusMinutes(1));
        m.put("identifiers", emailIdentifiers("e-" + uniq() + "@example.com"));
        m.put("properties", null);
        m.put("source_payload", null);
        return m;
    }

    /** 以送件帳號寫一列（jsonb 欄位傳 JSON 文字）。 */
    protected void insert(String sender, String table, Map<String, Object> columns) throws SQLException {
        String marks = String.join(
                ", ",
                columns.keySet().stream()
                        .map(c -> List.of("identifiers", "attributes", "properties", "source_payload").contains(c)
                                ? "?::jsonb"
                                : "?")
                        .toList());
        String sql = "insert into landing." + table + " (" + String.join(", ", columns.keySet()) + ") values (" + marks + ")";
        try (Connection c = connect(sender);
                PreparedStatement ps = c.prepareStatement(sql)) {
            int i = 1;
            for (Object v : columns.values()) ps.setObject(i++, v);
            assertThat(ps.executeUpdate()).isEqualTo(1);
        }
    }

    /** DB CHECK 擋下（SQLSTATE 23514），整句失敗。 */
    protected static void assertCheckViolation(String what, ThrowingCallable insert) {
        assertThatThrownBy(insert)
                .as(what)
                .isInstanceOfSatisfying(SQLException.class, e -> assertThat(e.getSQLState()).isEqualTo("23514"));
    }

    protected static <T> T await(String what, Supplier<T> probe) throws Exception {
        long deadline = System.currentTimeMillis() + 20_000;
        while (System.currentTimeMillis() < deadline) {
            T v = probe.get();
            if (v != null) return v;
            Thread.sleep(100);
        }
        throw new AssertionError("timeout waiting for " + what);
    }
}
