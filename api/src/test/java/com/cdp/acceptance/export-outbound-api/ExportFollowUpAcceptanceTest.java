package com.cdp.acceptance.exportoutboundapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.engine.EngineTestSupport;
import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** export-core-api 審查與 qa 建議：欄名仍重複、行為條件與排除清單的受眾、已刪除的受眾。 */
class ExportFollowUpAcceptanceTest extends OutboundBase {

    private static final String EVENT = "export_follow_up";

    @Test
    void headers_stayUnique_whenTheKeyedHeaderIsAlsoTaken() throws Exception {
        String taken = ensureField("dup_taken", "裝置 ID（dup_key）", "STRING", "PUBLIC");
        String clash = ensureField("dup_key", "裝置 ID", "STRING", "PUBLIC");
        String group = "g" + uniq();
        person(group, obj("dup_taken", "t", "dup_key", "k"), ident("DEVICE_ID", "d" + uniq()));
        String id = create(audienceOf(group), List.of("DEVICE_ID"), List.of(taken, clash));
        JsonNode e = ready(id);

        List<String> headers = new ArrayList<>();
        e.path("columns").forEach(c -> headers.add(c.path("header").asString()));
        assertThat(headers).hasSize(3);
        assertThat(headers.stream().map(h -> h.toLowerCase(Locale.ROOT)).toList()).doesNotHaveDuplicates();
        assertThat(headers.get(0)).isEqualTo("裝置 ID");
        assertThat(headers.get(2)).contains("裝置 ID", "dup_key");
        assertThat(lines(csv(id)).get(0)).isEqualTo("\"" + String.join("\",\"", headers) + "\"");
    }

    private void bought(String profileId) throws Exception {
        Resp r = AuthHttp.bearer(port, "POST", "/api/v1/events", AuthHttp.INGEST_KEY, JSON.writeValueAsString(obj(
                "event_id", EngineTestSupport.ulid(),
                "source_type", "CUSTOMER_BEHAVIOR",
                "source_id", "web-sdk@2.1.0",
                "name", EVENT,
                "occurred_at", clock.instant().minus(Duration.ofDays(1)).toString(),
                "identity", obj("profile_id", profileId),
                "properties", Map.of())));
        assertThat(r.status()).as(r.body()).isEqualTo(202);
    }

    @Test
    void behaviorCondition_andExclusions_areHonoured() throws Exception {
        Resp event = key("POST", "/api/v1/event-definitions",
                obj("event_name", EVENT, "display_name", "匯出後續事件"));
        assertThat(event.status()).as(event.body()).isIn(201, 409);
        String u = uniq();
        String group = "g" + uniq();
        String markerKey = "marker_" + u;
        ensureField(markerKey, "排除標記" + u, "STRING", "PUBLIC");
        String in = person(group, obj(), ident("MEMBER_ID", "in" + u));
        person(group, obj(), ident("MEMBER_ID", "never" + u));
        String excluded = person(group, obj(markerKey, "yes"), ident("MEMBER_ID", "out" + u));
        bought(in);
        bought(excluded);
        String blockList = audience("排除" + u, obj("tree",
                obj("type", "attribute", "field", markerKey, "operator", "EQ", "value", "yes"),
                "exclusions", List.of()));
        String segment = audience("行為" + u, obj(
                "tree", obj("op", "AND", "children", List.of(
                        groupIs(group).get("tree"),
                        obj("type", "behavior", "event", EVENT, "occurrence", "ANY"))),
                "exclusions", List.of(obj("type", "segment", "segment_id", blockList))));

        assertThat(preview(segment, List.of("MEMBER_ID")).path("counts").path("exported").asInt()).isEqualTo(1);
        String id = create(segment, List.of("MEMBER_ID"), List.of());
        ready(id);
        assertThat(lines(csv(id))).containsExactly("\"會員編號\"", "\"in" + u + "\"");
    }

    @Test
    void deletedAudience_cannotBePreviewedOrExported() throws Exception {
        String segment = audienceOf("g" + uniq());
        assertThat(key("DELETE", "/api/v1/audiences/" + segment, null).status()).isEqualTo(204);
        assertProblem(as(admin(), "POST", "/api/v1/exports/preview",
                obj("segment_id", segment, "identifiers", List.of())), 404, "AUDIENCE_NOT_FOUND");
        assertProblem(createRaw(admin(), segment, 1, List.of("MEMBER_ID"), List.of()), 404, "AUDIENCE_NOT_FOUND");
    }
}
