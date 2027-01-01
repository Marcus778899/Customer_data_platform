// 目錄是 audience-count-timeout-fix，package 沿用 exportcoreapi，重用 ExportBase。
package com.cdp.acceptance.exportcoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.test.context.TestPropertySource;

import com.cdp.acceptance.audiencecounttimeoutfix.Slow;
import com.cdp.acceptance.audiencecounttimeoutfix.Slow.Timed;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** export.md §3：匯出預覽用長上限，匯出單筆的「之後被封鎖幾人」仍用短上限；兩者共用同一組名額。 */
@TestPropertySource(properties = {Slow.SHORT, Slow.LONG, "cdp.audience.query-concurrency=2"})
@Timeout(value = 120, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class PreviewTimeoutAcceptanceTest extends ExportBase {

    private static final List<String> TYPES = List.of("EMAIL", "PHONE", "MEMBER_ID", "LINE_USER_ID", "DEVICE_ID");

    private String segmentWithOneMember() throws Exception {
        String g = "g" + uniq();
        person(g, obj(), ident("MEMBER_ID", "m" + uniq()), ident("DEVICE_ID", "d" + uniq()));
        return audienceOf(g);
    }

    private Resp previewRaw(String cookie, String segment) throws Exception {
        return as(cookie, "POST", "/api/v1/exports/preview",
                obj("segment_id", segment, "identifiers", List.of("MEMBER_ID")));
    }

    private static void assertPreview(Resp r) {
        JsonNode counts = ok(r, 200).path("counts");
        assertThat(counts.path("members").asInt()).isEqualTo(1);
        assertThat(counts.path("exported").asInt()).isEqualTo(1);
        assertThat(counts.path("identifiers").size()).isEqualTo(5);
        int[] people = {0, 0, 1, 0, 1};
        for (int i = 0; i < 5; i++) {
            JsonNode c = counts.path("identifiers").get(i);
            assertThat(c.path("type").asString()).isEqualTo(TYPES.get(i));
            assertThat(c.path("people").asInt()).as(TYPES.get(i)).isEqualTo(people[i]);
        }
    }

    @Test
    void slowerThanTheShortLimit_butWithinTheLongOne_stillAnswers() throws Exception {
        String segment = segmentWithOneMember();
        String cookie = admin();
        CompletableFuture<Timed> call;
        try (Slow.Lock lock = Slow.lock(env, "profile")) {
            call = Slow.start(() -> previewRaw(cookie, segment));
            Slow.awaitBlocked(jdbc, 1);
            Thread.sleep(Slow.HOLD.toMillis());
            assertThat(call.isDone()).as("預覽不可在短上限就放棄").isFalse();
        }
        assertPreview(Slow.get(call).resp());
    }

    @Test
    void slowerThanTheLongLimit_returns503_andTheExportCanStillBeCreated() throws Exception {
        String segment = segmentWithOneMember();
        String cookie = admin();
        String id;
        try (Slow.Lock lock = Slow.lock(env, "profile")) {
            Timed t = Slow.get(Slow.start(() -> previewRaw(cookie, segment)));
            assertProblem(t.resp(), 503, "AUDIENCE_QUERY_TIMEOUT");
            assertThat(t.took()).isBetween(Slow.LONG_AT_LEAST, Slow.LONG_AT_MOST);
            id = create(segment, List.of("MEMBER_ID"), List.of());
        }
        ready(id);
        assertPreview(previewRaw(cookie, segment));
    }

    @Test
    void longQueriesHoldTheOnlySlots_soPreviewAndDetailGiveUpAfterTheShortLimit() throws Exception {
        String segment = segmentWithOneMember();
        String cookie = admin();
        String id = create(segment, List.of("MEMBER_ID"), List.of());
        ready(id);

        CompletableFuture<Timed> holderA;
        CompletableFuture<Timed> holderB;
        try (Slow.Lock lock = Slow.lock(env, "profile")) {
            holderA = Slow.start(() -> previewRaw(cookie, segment));
            holderB = Slow.start(() -> previewRaw(cookie, segment));
            Slow.awaitBlocked(jdbc, 2);

            CompletableFuture<Timed> queued = Slow.start(() -> previewRaw(cookie, segment));
            CompletableFuture<Timed> detail =
                    Slow.start(() -> as(cookie, "GET", "/api/v1/exports/" + id, null));

            Timed q = Slow.get(queued);
            assertProblem(q.resp(), 503, "AUDIENCE_QUERY_TIMEOUT");
            assertThat(q.took()).as("排隊用短上限").isLessThan(Slow.SHORT_BOUND);

            // 名額只有一組：匯出單筆的計數也排不到，整頁照回、那一格是 null
            Timed d = Slow.get(detail);
            JsonNode body = ok(d.resp(), 200);
            assertThat(body.path("suppressed_since").isNull()).as(body.toString()).isTrue();
            assertThat(body.path("export").path("export_id").asString()).isEqualTo(id);
            assertThat(body.path("export").path("status").asString()).isEqualTo("READY");
            assertThat(d.took()).isLessThan(Slow.SHORT_BOUND);
            assertThat(holderA.isDone()).isFalse();
            assertThat(holderB.isDone()).isFalse();
        }
        assertPreview(Slow.get(holderA).resp());
        assertPreview(Slow.get(holderB).resp());
        assertThat(detail(id).path("suppressed_since").asInt(-1)).isZero();
    }

    /** 匯出單筆自己的計數很慢：仍在短上限放棄，不跟著預覽變長。 */
    @Test
    void slowSuppressedSinceCount_stillUsesTheShortLimit() throws Exception {
        String id = create(segmentWithOneMember(), List.of("MEMBER_ID"), List.of());
        ready(id);
        String cookie = admin();
        Map<String, Object> before = obj("export", export(id).toString());

        try (Slow.Lock lock = Slow.lock(env, "suppression")) {
            Timed t = Slow.get(Slow.start(() -> as(cookie, "GET", "/api/v1/exports/" + id, null)));
            JsonNode body = ok(t.resp(), 200);
            assertThat(t.took()).isLessThan(Slow.SHORT_BOUND);
            assertThat(body.path("suppressed_since").isNull()).as(body.toString()).isTrue();
            assertThat(body.path("export").toString()).isEqualTo(before.get("export"));
        }
        assertThat(detail(id).path("suppressed_since").asInt(-1)).isZero();
    }
}
