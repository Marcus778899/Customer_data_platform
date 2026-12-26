package com.cdp.acceptance.audiencecoreapi;

import static com.cdp.acceptance.security.AuthHttp.ADMIN_KEY;
import static com.cdp.acceptance.security.AuthHttp.INGEST_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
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
 * audience-core-api 驗收共用：真實 HTTP＋Testcontainers＋固定時鐘。
 *
 * <p>時間：「現在」固定在 {@link #NOW}（台北時間已是 6/16 凌晨、UTC 還是 6/15，用錯時區算「今天」會失敗），
 * 邊界案例不受執行當下的秒數影響。字典先建立並啟用、之後才寫資料，不與背景自動登記競爭；每個測試清空
 * 客戶、事件與受眾（字典保留），所以 {@code total} 就是本測試建的客戶數。
 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "cdp.engine.poll-interval=PT1H",
            "cdp.relay.poll-interval=PT1H",
            "cdp.landing.poll-interval=PT1H",
            "spring.rabbitmq.listener.simple.auto-startup=false",
            // 個資欄位故意列進明文清單：受眾樣本的遮罩只看敏感等級
            "cdp.trace.plain-keys=name,phone_no,coupon,card_fee"
        })
@ActiveProfiles("test")
@Import(AudienceBase.Config.class)
abstract class AudienceBase {

    /** 2026-06-16 01:30 Asia/Taipei。 */
    protected static final Instant NOW = Instant.parse("2026-06-15T17:30:00Z");

    static final class TestClock extends Clock {
        private volatile Instant now = NOW;

        void set(Instant at) {
            now = at;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class Config {
        @Bean
        DynamicPropertyRegistrar sharedContainers(Environment env) {
            return SharedContainers.registrar(false);
        }

        @Bean
        @Primary
        TestClock audienceTestClock() {
            return new TestClock();
        }
    }

    protected static final JsonMapper JSON = new JsonMapper();

    @LocalServerPort protected int port;
    @Autowired protected JdbcTemplate jdbc;
    @Autowired protected Environment env;
    @Autowired protected ApplicationContext ctx;
    @Autowired protected TestClock clock;

    @BeforeEach
    void resetData() throws Exception {
        clock.set(NOW);
        jdbc.execute("truncate table profile_identifier, profile, event cascade");
        if (jdbc.queryForObject("select to_regclass('audience') is not null", Boolean.class)) {
            jdbc.execute("truncate table audience_version, audience cascade");
        }
        ensureDictionary();
    }

    // ---------- 字典 ----------

    private void ensureDictionary() throws Exception {
        ensureEvent("order_completed", "完成訂單");
        ensureEvent("complaint_filed", "客訴");
        ensureProfileField("tier", "會員等級", "ENUM", "PUBLIC", List.of("GOLD", "SILVER", "BRONZE"));
        ensureProfileField("city", "城市", "STRING", "PUBLIC", null);
        ensureProfileField("age", "年齡", "NUMBER", "PUBLIC", null);
        ensureProfileField("vip", "貴賓", "BOOLEAN", "PUBLIC", null);
        ensureProfileField("birthday", "生日", "DATE", "PUBLIC", null);
        ensureProfileField("signup_at", "註冊時間", "DATETIME", "PUBLIC", null);
        ensureProfileField("tags", "標籤", "ARRAY", "PUBLIC", null);
        ensureProfileField("nickname", "暱稱", "STRING", "INTERNAL", null);
        ensureProfileField("phone_no", "聯絡電話", "STRING", "PII", null);
        ensureProfileField("income", "年收入", "NUMBER", "RESTRICTED", null);
        ensureEventField("order_completed", "amount", "金額", "NUMBER", "PUBLIC");
        ensureEventField("order_completed", "category", "品類", "STRING", "PUBLIC");
        ensureEventField("order_completed", "coupon", "折價券", "STRING", "PII");
        ensureEventField("order_completed", "card_fee", "手續費", "NUMBER", "PII");
        ensureEventField("order_completed", "risk_score", "風險分數", "NUMBER", "RESTRICTED");
    }

    private void ensureEvent(String eventName, String displayName) throws Exception {
        if (count("select count(*) from event_definition where event_name = ?", eventName) == 0) {
            ok(key("POST", "/api/v1/event-definitions",
                    obj("event_name", eventName, "display_name", displayName)), 201);
        }
    }

    private void ensureProfileField(
            String key, String displayName, String type, String sensitivity, List<String> allowed) throws Exception {
        if (count("select count(*) from field_definition where scope = 'PROFILE' and key = ?", key) == 0) {
            createField(null, key, displayName, type, sensitivity, allowed);
        }
    }

    private void ensureEventField(String event, String key, String displayName, String type, String sensitivity)
            throws Exception {
        if (count("select count(*) from field_definition where event_name = ? and key = ?", event, key) == 0) {
            createField(event, key, displayName, type, sensitivity, null);
        }
    }

    protected JsonNode createField(
            String eventName, String key, String displayName, String type, String sensitivity, List<String> allowed)
            throws Exception {
        Map<String, Object> body = obj("scope", eventName == null ? "PROFILE" : "EVENT");
        if (eventName != null) body.put("event_name", eventName);
        body.put("key", key);
        body.put("display_name", displayName);
        body.put("data_type", type);
        body.put("sensitivity", sensitivity);
        if (allowed != null) body.put("allowed_values", allowed);
        return ok(key("POST", "/api/v1/fields", body), 201);
    }

    /** 測試專用的新客戶屬性（代碼與名稱都不重複）。 */
    protected JsonNode newField(String type, String sensitivity) throws Exception {
        String k = "f_" + uniq();
        return createField(null, k, "欄位" + uniq(), type, sensitivity, null);
    }

    protected JsonNode findField(String fieldKey) throws Exception {
        for (JsonNode n : ok(key("GET", "/api/v1/fields?status=ACTIVE,DISABLED", null), 200).path("items")) {
            if (fieldKey.equals(n.path("key").asString())) return n;
        }
        for (String event : List.of("order_completed", "complaint_filed")) {
            for (JsonNode n : ok(key("GET",
                    "/api/v1/fields?scope=EVENT&event_name=" + event + "&status=ACTIVE,DISABLED", null), 200)
                    .path("items")) {
                if (fieldKey.equals(n.path("key").asString())) return n;
            }
        }
        throw new AssertionError("no field " + fieldKey);
    }

    protected Resp patchField(JsonNode field, Map<String, Object> body) throws Exception {
        return key("PATCH", "/api/v1/fields/" + field.path("field_id").asString(), body);
    }

    // ---------- 一般工具 ----------

    protected int count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }

    protected static String uniq() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    protected static Map<String, Object> obj(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    protected static Map<String, Object> with(Map<String, Object> base, Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>(base);
        m.putAll(obj(kv));
        return m;
    }

    protected static Instant daysAgo(long days) {
        return NOW.minus(Duration.ofDays(days));
    }

    // ---------- HTTP ----------

    protected Resp key(String method, String path, Object body) throws Exception {
        return AuthHttp.bearer(port, method, path, ADMIN_KEY, body == null ? null : JSON.writeValueAsString(body));
    }

    protected Resp as(String cookie, String method, String path, Object body) throws Exception {
        return AuthHttp.session(port, method, path, cookie, body == null ? null : JSON.writeValueAsString(body));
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

    // ---------- 併發 ----------

    protected interface Call {
        Resp run() throws Exception;
    }

    /** 用專屬執行緒同時送出（共用的 ForkJoinPool 在 2 核機器上只有 1 條，會變成排隊執行）。 */
    protected static List<Resp> race(Call... calls) {
        ExecutorService pool = Executors.newFixedThreadPool(calls.length);
        try {
            CyclicBarrier start = new CyclicBarrier(calls.length);
            List<CompletableFuture<Resp>> futures = new ArrayList<>();
            for (Call call : calls) {
                futures.add(CompletableFuture.supplyAsync(() -> {
                    try {
                        start.await();
                        return call.run();
                    } catch (Exception e) {
                        throw new IllegalStateException(e);
                    }
                }, pool));
            }
            return futures.stream().map(CompletableFuture::join).toList();
        } finally {
            pool.shutdown();
        }
    }

    // ---------- 客戶與事件 ----------

    protected String person(Object... attributes) throws Exception {
        String id = EngineTestSupport.ulid();
        putProfile(id, obj("attributes", obj(attributes)));
        return id;
    }

    protected void putProfile(String id, Map<String, Object> body) throws Exception {
        Resp r = AuthHttp.bearer(port, "PUT", "/api/v1/profiles/" + id, INGEST_KEY, JSON.writeValueAsString(body));
        assertThat(r.status()).as(r.body()).isEqualTo(200);
    }

    protected void addEmail(String id, String email) throws Exception {
        putProfile(id, obj("identifiers", List.of(obj("type", "EMAIL", "value", email))));
    }

    protected void event(String profileId, String name, Instant at, Object... properties) throws Exception {
        Map<String, Object> body = obj(
                "event_id", EngineTestSupport.ulid(),
                "source_type", "CUSTOMER_BEHAVIOR",
                "source_id", "web-sdk@2.1.0",
                "name", name,
                "occurred_at", at.toString(),
                "identity", obj("profile_id", profileId),
                "properties", obj(properties));
        Resp r = AuthHttp.bearer(port, "POST", "/api/v1/events", INGEST_KEY, JSON.writeValueAsString(body));
        assertThat(r.status()).as(r.body()).isEqualTo(202);
    }

    protected void order(String profileId, Object amount, Instant at) throws Exception {
        event(profileId, "order_completed", at, "amount", amount);
    }

    // ---------- 條件 ----------

    protected static Map<String, Object> attr(String field, String operator) {
        return obj("type", "attribute", "field", field, "operator", operator);
    }

    protected static Map<String, Object> attr(String field, String operator, Object value) {
        return with(attr(field, operator), "value", value);
    }

    protected static Map<String, Object> behavior(String event, String occurrence, Object... more) {
        return with(obj("type", "behavior", "event", event, "occurrence", occurrence), more);
    }

    protected static Map<String, Object> aggregate(String function, String field, String operator, Object value) {
        return behavior("order_completed", "AGGREGATE",
                "aggregation", obj("function", function, "field", "properties." + field),
                "operator", operator, "value", value);
    }

    protected static Map<String, Object> relative(String last) {
        return obj("kind", "RELATIVE", "last", last);
    }

    protected static Map<String, Object> segment(String segmentId, boolean isMember) {
        return obj("type", "segment", "segment_id", segmentId, "is_member", isMember);
    }

    protected static Map<String, Object> exclude(String segmentId) {
        return obj("type", "segment", "segment_id", segmentId);
    }

    protected static Map<String, Object> group(String op, Object... children) {
        return obj("op", op, "children", Arrays.asList(children));
    }

    protected static Map<String, Object> and(Object... children) {
        return group("AND", children);
    }

    protected static Map<String, Object> or(Object... children) {
        return group("OR", children);
    }

    protected static Map<String, Object> not(Object child) {
        return group("NOT", child);
    }

    protected static Map<String, Object> def(Object tree, Object... exclusions) {
        return obj("tree", tree, "exclusions", Arrays.asList(exclusions));
    }

    // ---------- 受眾 ----------

    protected static Map<String, Object> audienceBody(String name, Map<String, Object> definition) {
        return obj("name", name, "description", null, "definition", definition);
    }

    protected static String audienceName() {
        return "受眾" + uniq();
    }

    protected JsonNode create(String name, Map<String, Object> definition) throws Exception {
        return ok(key("POST", "/api/v1/audiences", audienceBody(name, definition)), 201);
    }

    protected String createId(Map<String, Object> definition) throws Exception {
        return create(audienceName(), definition).path("segment_id").asString();
    }

    protected JsonNode get(String segmentId) throws Exception {
        return ok(key("GET", "/api/v1/audiences/" + segmentId, null), 200);
    }

    protected Resp update(String segmentId, int version, String name, Map<String, Object> definition)
            throws Exception {
        return key("PUT", "/api/v1/audiences/" + segmentId, with(audienceBody(name, definition), "version", version));
    }

    /** 以目前版本與名稱換條件。 */
    protected JsonNode redefine(String segmentId, Map<String, Object> definition) throws Exception {
        JsonNode a = get(segmentId);
        return ok(update(segmentId, a.path("version").asInt(), a.path("name").asString(), definition), 200);
    }

    protected JsonNode estimate(Map<String, Object> definition) throws Exception {
        return ok(key("POST", "/api/v1/audiences/estimate", obj("definition", definition)), 200);
    }

    protected JsonNode savedEstimate(String segmentId) throws Exception {
        return ok(key("GET", "/api/v1/audiences/" + segmentId + "/estimate", null), 200);
    }

    protected JsonNode sample(Map<String, Object> definition) throws Exception {
        return ok(key("POST", "/api/v1/audiences/sample", obj("definition", definition)), 200);
    }

    protected JsonNode savedSample(String segmentId) throws Exception {
        return ok(key("GET", "/api/v1/audiences/" + segmentId + "/sample", null), 200);
    }

    protected static Set<String> sampleIds(JsonNode sample) {
        Set<String> ids = new LinkedHashSet<>();
        for (JsonNode row : sample.path("items")) {
            assertThat(ids.add(row.path("profile_id").asString())).as("duplicate row: %s", sample).isTrue();
        }
        return ids;
    }

    /** 單人判斷（docs/design/audience.md「介面」定案的簽名；旅程接上前沒有 HTTP 端點）。 */
    protected boolean isMember(String segmentId, String profileId) throws Exception {
        Class<?> type = Class.forName("com.cdp.audience.AudienceMembership");
        Method method = type.getMethod(
                "isMember", String.class, Integer.class, Map.class, String.class, Instant.class);
        method.setAccessible(true);
        try {
            return (boolean) method.invoke(ctx.getBean(type), segmentId, null, Map.of(), profileId, clock.instant());
        } catch (InvocationTargetException e) {
            throw new AssertionError("isMember failed", e.getCause());
        }
    }

    /**
     * 同一條件的試算人數與樣本、存檔後人數與樣本、每位客戶的單人判斷都等於 expected（成員不超過 20 位時樣本就是全部）。
     */
    protected void assertMembers(String label, Map<String, Object> definition, String... expected) throws Exception {
        Set<String> want = new LinkedHashSet<>(List.of(expected));
        assertThat(want.size()).as("test data").isEqualTo(expected.length).isLessThanOrEqualTo(20);
        int total = count("select count(*) from profile");

        JsonNode e = estimate(definition);
        assertThat(e.path("count").asInt()).as("%s: count %s", label, e).isEqualTo(want.size());
        assertThat(e.path("matched").asInt() - e.path("excluded").asInt()).as(label).isEqualTo(want.size());
        assertThat(e.path("total").asInt()).as("%s: total", label).isEqualTo(total);
        assertThat(sampleIds(sample(definition))).as("%s: sample", label).containsExactlyInAnyOrderElementsOf(want);

        String id = createId(definition);
        assertThat(savedEstimate(id).path("count").asInt()).as("%s: saved count", label).isEqualTo(want.size());
        assertThat(sampleIds(savedSample(id))).as("%s: saved sample", label)
                .containsExactlyInAnyOrderElementsOf(want);
        for (String profileId : new ArrayList<>(jdbc.queryForList("select profile_id from profile", String.class))) {
            assertThat(isMember(id, profileId)).as("%s: isMember(%s)", label, profileId)
                    .isEqualTo(want.contains(profileId));
        }
    }

    // ---------- 驗證錯誤 ----------

    protected static JsonNode errorUnder(Resp r, String path) {
        assertProblem(r, 400, "VALIDATION_FAILED");
        for (JsonNode e : r.json().path("errors")) {
            assertThat(e.has("rule") || e.has("node_id")).as("no rule/node_id: %s", r.body()).isFalse();
        }
        for (JsonNode e : r.json().path("errors")) {
            if (e.path("field").asString().startsWith(path)) {
                assertThat(e.path("message").asString()).isNotBlank();
                return e;
            }
        }
        throw new AssertionError("no error under " + path + ": " + r.body());
    }

    /** 試算與建立都回 400，且 errors 指到 path 之下。 */
    protected void assertInvalid(String label, Map<String, Object> definition, String path) throws Exception {
        try {
            errorUnder(key("POST", "/api/v1/audiences/estimate", obj("definition", definition)), path);
            errorUnder(key("POST", "/api/v1/audiences", audienceBody(audienceName(), definition)), path);
        } catch (AssertionError e) {
            throw new AssertionError(label + ": " + e.getMessage(), e);
        }
    }
}
