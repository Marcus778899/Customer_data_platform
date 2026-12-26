// 目錄是 audience-entry-engine，package 沿用 journeyaudienceapi：AudienceJourneyBase 是 package-private，派工單要求重用。
package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.InvocationTargetException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
import org.springframework.test.context.TestPropertySource;

import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/**
 * audience-entry-engine 驗收共用。重算時機由測試控制（docs/design/audience.md「設定」）：間隔設 PT1H，
 * 把時鐘撥過一個間隔後直接呼叫 AudienceEntryLoop.runOnce()。迴圈用類別名稱找 bean，不綁 package。
 */
@TestPropertySource(properties = {
    "cdp.audience.scan-interval=PT1H",
    "cdp.audience.entry-hold-threshold=3",
    "cdp.audience.query-timeout=PT2S",
    "cdp.audience.scan-timeout=PT8S"
})
abstract class EntryEngineBase extends AudienceJourneyBase {

    protected static final Duration ONE_SCAN = Duration.ofHours(1).plusSeconds(1);
    protected static final String STOPPED_NOTE = "旅程已停止，等待的客戶不會進入。";
    protected static final String CHANGED_NOTE = "新版本改了這個入口的受眾，等待的客戶不會進入。";
    protected static final String REMOVED_NOTE = "新版本拿掉了這個入口，等待的客戶不會進入。";

    @Autowired protected ApplicationContext context;

    private final List<String> published = new ArrayList<>();
    /** 受眾用的客戶屬性（每個測試一個新代碼，彼此的客戶不會混到）。 */
    protected String field;

    @BeforeEach
    void newAudienceField() throws Exception {
        field = newProfileField("STRING");
    }

    /** 停掉本測試發佈的旅程：之後的測試不再重算它們，暫停中的入口也一併取消。 */
    @AfterEach
    void stopPublished() throws Exception {
        for (String id : published) {
            key("POST", "/api/v1/journeys/" + id + "/stop", obj("reason", "測試結束"));
        }
        published.clear();
    }

    // ---------- 重算 ----------

    protected int runOnce() {
        for (String name : context.getBeanDefinitionNames()) {
            Class<?> type = context.getType(name);
            if (type == null || !type.getName().replaceAll("\\$\\$.*", "").endsWith(".AudienceEntryLoop")) continue;
            Object loop = context.getBean(name);
            try {
                return ((Number) loop.getClass().getMethod("runOnce").invoke(loop)).intValue();
            } catch (InvocationTargetException e) {
                throw new AssertionError("AudienceEntryLoop.runOnce() 丟出例外", e.getCause());
            } catch (ReflectiveOperationException e) {
                throw new AssertionError("AudienceEntryLoop 沒有公開的 runOnce()", e);
            }
        }
        throw new AssertionError("還沒有 AudienceEntryLoop（docs/design/audience.md「設定」）");
    }

    /** 不撥時鐘，跑到沒事可做（放行後建立旅程進度用）。 */
    protected void settle() {
        int rounds = 0;
        while (runOnce() > 0 && ++rounds < 30) {
            // 繼續
        }
        runOnce();
    }

    /** 撥過一個重算間隔後重算。 */
    protected void scan() {
        clock.advance(ONE_SCAN);
        settle();
    }

    /** 兩個工作同時起跑。 */
    protected static <A, B> Map.Entry<A, B> together(Supplier<A> first, Supplier<B> second) throws Exception {
        CyclicBarrier barrier = new CyclicBarrier(2);
        CompletableFuture<A> a = CompletableFuture.supplyAsync(() -> await(barrier, first));
        CompletableFuture<B> b = CompletableFuture.supplyAsync(() -> await(barrier, second));
        return Map.entry(a.get(30, TimeUnit.SECONDS), b.get(30, TimeUnit.SECONDS));
    }

    private static <T> T await(CyclicBarrier barrier, Supplier<T> work) {
        try {
            barrier.await(10, TimeUnit.SECONDS);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        return work.get();
    }

    // ---------- 客戶與受眾 ----------

    /** 屬性 field = "in" 的人在受眾內。 */
    protected String fieldAudience() throws Exception {
        return audience(audienceDef(attr(field, "EQ", "in")));
    }

    protected String member() throws Exception {
        return person(field, "in");
    }

    protected List<String> members(int n) throws Exception {
        List<String> ids = new ArrayList<>();
        for (int i = 0; i < n; i++) ids.add(member());
        return ids;
    }

    protected String outsider() throws Exception {
        return person(field, "out");
    }

    protected void join(String... profileIds) throws Exception {
        for (String p : profileIds) putAttributes(p, field, "in");
    }

    protected void leave(String... profileIds) throws Exception {
        for (String p : profileIds) putAttributes(p, field, "out");
    }

    // ---------- 旅程 ----------

    protected static Map<String, Object> entry(String id, String segmentId, String next, Object... config) {
        Map<String, Object> c = obj("segment_id", segmentId);
        c.putAll(obj(config));
        Map<String, Object> n = node(id, "AudienceSourceNode", c, obj("next", next));
        n.put("name", "受眾入口 " + id);
        return n;
    }

    protected static Map<String, Object> waitNode() {
        return node("wait_1", "WaitDelayNode", obj("duration", "P300D"), obj("next", "end_1"));
    }

    /** 進入受眾 → 等待 → 結束；config 是 AudienceSourceNode 的額外設定。 */
    protected static Map<String, Object> entryJourney(String segmentId, Object... config) {
        return def(obj(), start("asrc_1"), entry("asrc_1", segmentId, "wait_1", config), waitNode(), end("end_1"));
    }

    protected static Map<String, Object> entryJourneyWith(Map<String, Object> settings, String segmentId) {
        return def(settings, start("asrc_1"), entry("asrc_1", segmentId, "wait_1"), waitNode(), end("end_1"));
    }

    protected String publishEntry(Map<String, Object> definition) throws Exception {
        String id = publish(definition);
        published.add(id);
        return id;
    }

    protected String createByKey(Map<String, Object> definition) throws Exception {
        String id = ok(key("POST", "/api/v1/journeys", definition), 201).path("journey_id").asString();
        published.add(id);
        return id;
    }

    protected void stop(String journeyId) throws Exception {
        ok(key("POST", "/api/v1/journeys/" + journeyId + "/stop", obj("reason", "不做了")), 200);
    }

    protected boolean hasEntryHold(Actor a, String journeyId) throws Exception {
        JsonNode detail = ok(as(a, "GET", "/api/v1/journeys/" + journeyId, null), 200);
        assertThat(detail.path("has_entry_hold").isBoolean()).as("JourneyDetail.has_entry_hold " + detail).isTrue();
        return detail.path("has_entry_hold").asBoolean();
    }

    // ---------- 旅程進度 ----------

    protected int count(String journeyId) {
        return jdbc.queryForObject(
                "select count(*) from enrollment_record where journey_id = ?", Integer.class, journeyId);
    }

    protected void assertEnrolledOnce(String journeyId, List<String> profileIds) {
        for (String p : profileIds) {
            assertThat(enrollments(journeyId, p)).as("客戶 " + p + " 應恰有 1 筆").hasSize(1);
        }
    }

    protected JsonNode enrollment(String enrollmentId) throws Exception {
        return ok(key("GET", "/api/v1/enrollments/" + enrollmentId, null), 200);
    }

    // ---------- 暫停 ----------

    protected JsonNode holds(String query) throws Exception {
        return ok(key("GET", "/api/v1/entry-holds" + query, null), 200);
    }

    /** 這個旅程全部狀態的暫停紀錄。 */
    protected JsonNode holdsOf(String journeyId) throws Exception {
        return holds("?journey_id=" + journeyId + "&status=OPEN,RELEASED,SKIPPED,CANCELLED").path("items");
    }

    protected JsonNode onlyHold(String journeyId) throws Exception {
        JsonNode items = holdsOf(journeyId);
        assertThat(items.size()).as("應恰有 1 筆暫停 " + items).isEqualTo(1);
        return items.get(0);
    }

    protected JsonNode getHold(String holdId) throws Exception {
        return ok(key("GET", "/api/v1/entry-holds/" + holdId, null), 200);
    }

    protected Resp resolveRaw(Actor a, String holdId, String action, Object body) throws Exception {
        return as(a, "POST", "/api/v1/entry-holds/" + holdId + "/" + action, body);
    }

    protected JsonNode release(Actor admin, String holdId, int waiting) throws Exception {
        return ok(resolveRaw(admin, holdId, "release", obj("waiting_count", waiting)), 200);
    }

    protected JsonNode skip(Actor admin, String holdId, int waiting) throws Exception {
        return ok(resolveRaw(admin, holdId, "skip", obj("waiting_count", waiting)), 200);
    }
}
