// 目錄是 audience-count-timeout-fix，package 沿用 audiencecoreapi：AudienceBase 是 package-private。
package com.cdp.acceptance.audiencecoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.test.context.TestPropertySource;

import com.cdp.acceptance.audiencecounttimeoutfix.Slow;
import com.cdp.acceptance.audiencecounttimeoutfix.Slow.Timed;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** audience.md §2：人數與樣本的排隊上限（短）與計算上限（長）；判定第 6 題情況表的前四列。 */
@TestPropertySource(properties = {Slow.SHORT, Slow.LONG, "cdp.audience.query-concurrency=2"})
@ExtendWith(OutputCaptureExtension.class)
@Timeout(value = 120, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class EstimateTimeoutAcceptanceTest extends AudienceBase {

    /** 四個端點：編輯中的人數、樣本，已存的人數、樣本。 */
    private Map<String, Call> endpoints(Map<String, Object> definition, String segmentId) {
        Map<String, Call> calls = new LinkedHashMap<>();
        calls.put("estimate draft", () -> key("POST", "/api/v1/audiences/estimate", obj("definition", definition)));
        calls.put("sample draft", () -> key("POST", "/api/v1/audiences/sample", obj("definition", definition)));
        calls.put("estimate saved", () -> key("GET", "/api/v1/audiences/" + segmentId + "/estimate", null));
        calls.put("sample saved", () -> key("GET", "/api/v1/audiences/" + segmentId + "/sample", null));
        return calls;
    }

    private static void assertAnswer(String label, Resp r, String member) {
        JsonNode body = ok(r, 200);
        if (label.startsWith("estimate")) {
            assertThat(body.path("count").asInt()).as(label).isEqualTo(1);
            assertThat(body.path("total").asInt()).as(label).isEqualTo(2);
        } else {
            assertThat(sampleIds(body)).as(label).containsExactly(member);
        }
    }

    @Test
    void slowerThanTheShortLimit_butWithinTheLongOne_stillAnswers() throws Exception {
        String member = person("city", "台北");
        person("city", "高雄");
        Map<String, Object> d = def(attr("city", "EQ", "台北"));
        List<Map.Entry<String, Call>> calls = List.copyOf(endpoints(d, createId(d)).entrySet());

        // 同時上限 2：兩個一組
        for (int i = 0; i < calls.size(); i += 2) {
            CompletableFuture<Timed> first;
            CompletableFuture<Timed> second;
            try (Slow.Lock lock = Slow.lock(env, "profile")) {
                Call a = calls.get(i).getValue();
                Call b = calls.get(i + 1).getValue();
                first = Slow.start(a::run);
                second = Slow.start(b::run);
                Slow.awaitBlocked(jdbc, 2);
                Thread.sleep(Slow.HOLD.toMillis());
                assertThat(first.isDone()).as("%s 不可在短上限就放棄", calls.get(i).getKey()).isFalse();
                assertThat(second.isDone()).as("%s 不可在短上限就放棄", calls.get(i + 1).getKey()).isFalse();
            }
            assertAnswer(calls.get(i).getKey(), Slow.get(first).resp(), member);
            assertAnswer(calls.get(i + 1).getKey(), Slow.get(second).resp(), member);
        }
    }

    @Test
    void slowerThanTheLongLimit_returns503_releasesTheSlots_andLogsNoValues(CapturedOutput output)
            throws Exception {
        String member = person("city", "台北");
        person("city", "高雄");
        String secret = "SECRET-" + uniq();
        Map<String, Object> d = def(and(attr("city", "EQ", "台北"), attr("nickname", "NOT_EXISTS"),
                not(attr("city", "EQ", secret))));
        String id = createId(d);
        List<Map.Entry<String, Call>> calls = List.copyOf(endpoints(d, id).entrySet());

        for (int i = 0; i < calls.size(); i += 2) {
            try (Slow.Lock lock = Slow.lock(env, "profile")) {
                Call a = calls.get(i).getValue();
                Call b = calls.get(i + 1).getValue();
                CompletableFuture<Timed> first = Slow.start(a::run);
                CompletableFuture<Timed> second = Slow.start(b::run);
                for (CompletableFuture<Timed> call : List.of(first, second)) {
                    Timed t = Slow.get(call);
                    assertProblem(t.resp(), 503, "AUDIENCE_QUERY_TIMEOUT");
                    assertThat(t.took()).as("要算到長上限才放棄")
                            .isBetween(Slow.LONG_AT_LEAST, Slow.LONG_AT_MOST);
                }
            }
        }
        assertThat(output.getAll()).doesNotContain(secret);

        // 名額都還回去了：兩個同時卡住也都拿得到名額
        CompletableFuture<Timed> first;
        CompletableFuture<Timed> second;
        try (Slow.Lock lock = Slow.lock(env, "profile")) {
            first = Slow.start(calls.get(0).getValue()::run);
            second = Slow.start(calls.get(1).getValue()::run);
            Slow.awaitBlocked(jdbc, 2);
        }
        assertAnswer(calls.get(0).getKey(), Slow.get(first).resp(), member);
        assertAnswer(calls.get(1).getKey(), Slow.get(second).resp(), member);
    }

    @Test
    void queueFull_returns503AfterTheShortLimit_whileOtherApisKeepAnswering() throws Exception {
        String member = person("city", "台北");
        person("city", "高雄");
        Map<String, Object> d = def(attr("city", "EQ", "台北"));
        Map<String, Call> calls = endpoints(d, createId(d));

        CompletableFuture<Timed> holderA;
        CompletableFuture<Timed> holderB;
        try (Slow.Lock lock = Slow.lock(env, "profile")) {
            holderA = Slow.start(calls.get("estimate draft")::run);
            holderB = Slow.start(calls.get("sample draft")::run);
            Slow.awaitBlocked(jdbc, 2);

            List<CompletableFuture<Timed>> queued = new ArrayList<>();
            for (Call call : calls.values()) queued.add(Slow.start(call::run));

            long begin = System.nanoTime();
            ok(key("GET", "/api/v1/fields", null), 200);
            assertThat(Duration.ofNanos(System.nanoTime() - begin)).as("其他 API 照常回應")
                    .isLessThan(Duration.ofMillis(1500));

            for (CompletableFuture<Timed> call : queued) {
                Timed t = Slow.get(call);
                assertProblem(t.resp(), 503, "AUDIENCE_QUERY_TIMEOUT");
                assertThat(t.took()).as("排隊用短上限，不等到長上限").isLessThan(Slow.SHORT_BOUND);
            }
            assertThat(holderA.isDone()).as("占住名額的查詢還在長上限內").isFalse();
            assertThat(holderB.isDone()).as("占住名額的查詢還在長上限內").isFalse();
        }
        assertAnswer("estimate draft", Slow.get(holderA).resp(), member);
        assertAnswer("sample draft", Slow.get(holderB).resp(), member);
        for (Map.Entry<String, Call> call : calls.entrySet()) {
            assertAnswer(call.getKey(), call.getValue().run(), member);
        }
    }

    /** suppression.md §5：指定退訂欄位在會擋住客戶寫入的交易裡，維持短上限。 */
    @Test
    void optOutRulePreviewAndCreate_stayOnTheShortLimit_andLeaveNothingBehind() throws Exception {
        JsonNode field = newField("STRING", "PUBLIC");
        person(field.path("key").asString(), "yes");
        Map<String, Object> body = obj("field_id", field.path("field_id").asString(), "values", List.of("yes"));
        int suppressions = count("select count(*) from suppression");

        try (Slow.Lock lock = Slow.lock(env, "profile")) {
            for (String path : List.of("/api/v1/suppression-rules/preview", "/api/v1/suppression-rules")) {
                Timed t = Slow.get(Slow.start(() -> key("POST", path, body)));
                assertProblem(t.resp(), 503, "SERVICE_UNAVAILABLE");
                assertThat(t.took()).as(path).isLessThan(Slow.SHORT_BOUND);
            }
        }

        assertThat(ok(key("GET", "/api/v1/suppression-rules", null), 200).path("items")).isEmpty();
        assertThat(count("select count(*) from suppression")).isEqualTo(suppressions);
        ok(key("POST", "/api/v1/suppression-rules/preview", body), 200);
    }
}
