package com.cdp.acceptance.fieldregistryapi;

import static com.cdp.acceptance.security.AuthHttp.ADMIN_KEY;
import static com.cdp.acceptance.security.AuthHttp.INGEST_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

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

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * field-registry-api 驗收共用：真實 HTTP＋Testcontainers。只打對外行為；自動登記是背景寫入，一律輪詢等待
 * （application-test.yml 的 flush 間隔或預設 PT5S 都在等待上限內）。
 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "cdp.engine.poll-interval=PT1H",
            "cdp.relay.poll-interval=PT1H",
            "spring.rabbitmq.listener.simple.auto-startup=false",
            "cdp.landing.retry-interval=PT0S"
        })
@ActiveProfiles("test")
@Import(FieldBase.Containers.class)
abstract class FieldBase {

    @TestConfiguration(proxyBeanMethods = false)
    static class Containers {
        @Bean
        DynamicPropertyRegistrar sharedContainers(Environment env) {
            return SharedContainers.registrar(false);
        }
    }

    protected static final JsonMapper JSON = new JsonMapper();
    protected static final String ALL = "PENDING,ACTIVE,DISABLED";

    @LocalServerPort protected int port;
    @Autowired protected JdbcTemplate jdbc;
    @Autowired protected Environment env;

    protected static String uniq() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    /** 依序的鍵值對（值可為 null）。 */
    protected static Map<String, Object> obj(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    protected static String js(Object o) {
        return JSON.writeValueAsString(o);
    }

    // ---------- HTTP ----------

    protected Resp key(String method, String path, Object body) throws Exception {
        return AuthHttp.bearer(port, method, path, ADMIN_KEY, body == null ? null : js(body));
    }

    protected Resp as(String cookie, String method, String path, Object body) throws Exception {
        return AuthHttp.session(port, method, path, cookie, body == null ? null : js(body));
    }

    protected static JsonNode ok(Resp r, int status) {
        assertThat(r.status()).as(r.body()).isEqualTo(status);
        return r.json();
    }

    protected static void assertProblem(Resp r, int status, String code) {
        assertThat(r.status()).as(r.body()).isEqualTo(status);
        assertThat(r.headers().firstValue("Content-Type").orElse("")).startsWith("application/problem+json");
        assertThat(r.code()).as(r.body()).isEqualTo(code);
    }

    // ---------- 字典 ----------

    protected JsonNode items(String path) throws Exception {
        return ok(key("GET", path, null), 200).path("items");
    }

    protected static List<String> column(JsonNode items, String name) {
        List<String> out = new ArrayList<>();
        for (JsonNode n : items) out.add(n.path(name).asString());
        return out;
    }

    protected static List<String> strings(JsonNode array) {
        assertThat(array.isArray()).as("array: %s", array).isTrue();
        List<String> out = new ArrayList<>();
        for (JsonNode n : array) out.add(n.asString());
        return out;
    }

    /** 不分狀態找欄位；沒有回 null。eventName 為 null = 客戶屬性。 */
    protected JsonNode findField(String eventName, String key) {
        try {
            String q = eventName == null ? "scope=PROFILE" : "scope=EVENT&event_name=" + eventName;
            for (JsonNode n : items("/api/v1/fields?" + q + "&status=" + ALL)) {
                if (key.equals(n.path("key").asString())) return n;
            }
            return null;
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    protected JsonNode findEvent(String eventName) {
        try {
            for (JsonNode n : items("/api/v1/event-definitions?status=" + ALL)) {
                if (eventName.equals(n.path("event_name").asString())) return n;
            }
            return null;
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    protected JsonNode awaitField(String eventName, String key) throws Exception {
        return await("field " + eventName + "/" + key, () -> findField(eventName, key));
    }

    protected JsonNode awaitEvent(String eventName) throws Exception {
        return await("event definition " + eventName, () -> findEvent(eventName));
    }

    protected static <T> T await(String what, Supplier<T> probe) throws Exception {
        long deadline = System.currentTimeMillis() + 20_000;
        while (System.currentTimeMillis() < deadline) {
            T v = probe.get();
            if (v != null) return v;
            Thread.sleep(150);
        }
        throw new AssertionError("timeout waiting for " + what);
    }

    /** 管理金鑰新增事件（ACTIVE）。 */
    protected JsonNode createEvent(String eventName, String displayName) throws Exception {
        return ok(key("POST", "/api/v1/event-definitions",
                obj("event_name", eventName, "display_name", displayName)), 201);
    }

    protected static Map<String, Object> fieldBody(
            String eventName, String key, String displayName, String dataType, String sensitivity) {
        Map<String, Object> m = obj("scope", eventName == null ? "PROFILE" : "EVENT");
        if (eventName != null) m.put("event_name", eventName);
        m.put("key", key);
        m.put("display_name", displayName);
        m.put("data_type", dataType);
        m.put("sensitivity", sensitivity);
        if ("ENUM".equals(dataType)) m.put("allowed_values", List.of("GOLD", "SILVER"));
        return m;
    }

    protected JsonNode createField(
            String eventName, String key, String displayName, String dataType, String sensitivity) throws Exception {
        return ok(key("POST", "/api/v1/fields", fieldBody(eventName, key, displayName, dataType, sensitivity)), 201);
    }

    protected Resp patchField(JsonNode field, Map<String, Object> body) throws Exception {
        return key("PATCH", "/api/v1/fields/" + field.path("field_id").asString(), body);
    }

    protected Resp patchEvent(String eventName, Map<String, Object> body) throws Exception {
        return key("PATCH", "/api/v1/event-definitions/" + eventName, body);
    }

    protected List<String> values(JsonNode field) throws Exception {
        JsonNode r = ok(key("GET", "/api/v1/fields/" + field.path("field_id").asString() + "/values", null), 200);
        assertThat(r.path("as_of").asString()).isNotBlank();
        return strings(r.path("items"));
    }

    // ---------- 寫入入口 ----------

    protected String putProfile(Map<String, Object> attributes) throws Exception {
        String id = EngineTestSupport.ulid();
        putProfile(id, obj("attributes", attributes));
        return id;
    }

    protected void putProfile(String id, Map<String, Object> body) throws Exception {
        Resp r = AuthHttp.bearer(port, "PUT", "/api/v1/profiles/" + id, INGEST_KEY, js(body));
        assertThat(r.status()).as(r.body()).isEqualTo(200);
    }

    protected static Map<String, Object> event(String name, Map<String, Object> properties, OffsetDateTime at) {
        return obj(
                "event_id", EngineTestSupport.ulid(),
                "source_type", "CUSTOMER_BEHAVIOR",
                "source_id", "web-sdk@2.1.0",
                "name", name,
                "occurred_at", at.toInstant().toString(),
                "identity", obj("profile_id", EngineTestSupport.ulid()),
                "properties", properties);
    }

    protected static OffsetDateTime minutesAgo(int n) {
        return OffsetDateTime.now(ZoneOffset.UTC).minusMinutes(n);
    }

    protected void ingest(String name, Map<String, Object> properties) throws Exception {
        ingest(name, properties, minutesAgo(1));
    }

    protected void ingest(String name, Map<String, Object> properties, OffsetDateTime at) throws Exception {
        Resp r = AuthHttp.bearer(port, "POST", "/api/v1/events", INGEST_KEY, js(event(name, properties, at)));
        assertThat(r.status()).as(r.body()).isEqualTo(202);
    }

    // ---------- 收件區 ----------

    protected String createSender() {
        String name = "etl_" + uniq();
        jdbc.execute("CREATE ROLE " + name + " LOGIN PASSWORD 'pw-" + name + "' IN ROLE cdp_landing_sender");
        return name;
    }

    private Connection connect(String sender) throws SQLException {
        return DriverManager.getConnection(env.getProperty("spring.datasource.url"), sender, "pw-" + sender);
    }

    protected void landProfile(String sender, String email, Map<String, Object> attributes) throws SQLException {
        try (Connection c = connect(sender);
                PreparedStatement ps = c.prepareStatement(
                        "INSERT INTO landing.profile_upsert (batch_id, identifiers, attributes)"
                                + " VALUES ('b', ?::jsonb, ?::jsonb)")) {
            ps.setString(1, js(List.of(obj("type", "EMAIL", "value", email))));
            ps.setString(2, js(attributes));
            ps.executeUpdate();
        }
    }

    protected void landEvent(
            String sender, String email, String name, Map<String, Object> properties, OffsetDateTime at,
            boolean backfill)
            throws SQLException {
        try (Connection c = connect(sender);
                PreparedStatement ps = c.prepareStatement(
                        "INSERT INTO landing.event_import (batch_id, external_key, name, occurred_at, identifiers,"
                                + " properties, backfill) VALUES ('b', ?, ?, ?, ?::jsonb, ?::jsonb, ?)")) {
            ps.setString(1, uniq());
            ps.setString(2, name);
            ps.setObject(3, at);
            ps.setString(4, js(List.of(obj("type", "EMAIL", "value", email))));
            ps.setString(5, js(properties));
            ps.setBoolean(6, backfill);
            ps.executeUpdate();
        }
    }
}
