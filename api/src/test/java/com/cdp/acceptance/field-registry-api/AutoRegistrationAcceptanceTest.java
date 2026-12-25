package com.cdp.acceptance.fieldregistryapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp;
import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** fields.md §2「自動登記」：各入口寫入後出現在待確認、型別推測、已有的只更新 last_seen_at。 */
class AutoRegistrationAcceptanceTest extends FieldBase {

    @Test
    void newProfileAttribute_appearsAsPendingPii() throws Exception {
        String k = "tier_" + uniq();
        putProfile(obj(k, "gold"));

        JsonNode f = awaitField(null, k);
        assertThat(f.path("status").asString()).isEqualTo("PENDING");
        assertThat(f.path("sensitivity").asString()).isEqualTo("PII");
        assertThat(f.path("data_type").asString()).isEqualTo("STRING");
        assertThat(f.path("scope").asString()).isEqualTo("PROFILE");
        assertThat(f.path("event_name").isNull()).isTrue();
        assertThat(f.path("ref").asString()).isEqualTo(k);
        assertThat(f.path("display_name").isNull()).isTrue();
        assertThat(f.path("description").isNull()).isTrue();
        assertThat(strings(f.path("allowed_values"))).isEmpty();
        assertThat(f.path("needs_review").asBoolean()).isFalse();
        assertThat(f.path("updated_by").isNull()).isTrue();
        assertThat(f.path("first_seen_at").isNull()).isFalse();
        assertThat(f.path("last_seen_at").isNull()).isFalse();
        assertThat(f.path("used_by_count").path("audiences").asInt()).isZero();
        assertThat(f.path("used_by_count").path("journeys").asInt()).isZero();
    }

    @Test
    void newEventAndItsProperties_appearAsPending() throws Exception {
        String name = "evt_" + uniq();
        ingest(name, obj("amount", 100));

        JsonNode e = awaitEvent(name);
        assertThat(e.path("status").asString()).isEqualTo("PENDING");
        assertThat(e.path("display_name").isNull()).isTrue();
        assertThat(e.path("first_seen_at").isNull()).isFalse();
        assertThat(e.path("property_count").asInt()).as("只算 ACTIVE 屬性").isZero();
        assertThat(e.path("recent_count").asInt()).isEqualTo(1);

        JsonNode f = awaitField(name, "amount");
        assertThat(f.path("status").asString()).isEqualTo("PENDING");
        assertThat(f.path("scope").asString()).isEqualTo("EVENT");
        assertThat(f.path("event_name").asString()).isEqualTo(name);
        assertThat(f.path("ref").asString()).isEqualTo("properties.amount");
        assertThat(f.path("data_type").asString()).isEqualTo("NUMBER");
        assertThat(f.path("sensitivity").asString()).isEqualTo("PII");
    }

    @Test
    void batchEndpoint_alsoRegisters() throws Exception {
        String name = "evt_" + uniq();
        Resp r = AuthHttp.bearer(port, "POST", "/api/v1/events/batch", AuthHttp.INGEST_KEY,
                js(obj("events", List.of(event(name, obj("sku", "A-1"), minutesAgo(1))))));
        assertThat(r.status()).as(r.body()).isEqualTo(202);
        awaitEvent(name);
        awaitField(name, "sku");
    }

    @Test
    void landingProfileAndEvent_includingBackfill_register() throws Exception {
        String sender = createSender();
        String email = "l" + uniq() + "@example.com";
        String attr = "city_" + uniq();
        String live = "evt_live_" + uniq();
        String old = "evt_old_" + uniq();
        landProfile(sender, email, obj(attr, "taipei"));
        awaitField(null, attr);

        landEvent(sender, email, live, obj("amount", 1), minutesAgo(1), false);
        landEvent(sender, email, old, obj("coupon", "X"), minutesAgo(60 * 24 * 40), true);

        awaitEvent(live);
        awaitField(live, "amount");
        assertThat(awaitEvent(old).path("recent_count").asInt()).as("40 天前的不算近 30 天").isZero();
        awaitField(old, "coupon");
    }

    @Test
    void dataType_isInferredFromTheFirstValue() throws Exception {
        String name = "evt_" + uniq();
        ingest(name, obj(
                "num", 2.5,
                "flag", false,
                "list", List.of("a"),
                "day", "2026-01-31",
                "at_offset", "2026-01-31T08:00:00+08:00",
                "at_utc", "2026-01-31T00:00:00Z",
                "no_zone", "2026-01-31T08:00:00",
                "text", "hello",
                "numeric_text", "500",
                "nested", obj("a", 1)));

        String[][] expected = {
            {"num", "NUMBER"}, {"flag", "BOOLEAN"}, {"list", "ARRAY"}, {"day", "DATE"},
            {"at_offset", "DATETIME"}, {"at_utc", "DATETIME"}, {"no_zone", "STRING"}, {"text", "STRING"},
            {"numeric_text", "STRING"}, {"nested", "STRING"}
        };
        for (String[] e : expected) {
            assertThat(awaitField(name, e[0]).path("data_type").asString()).as(e[0]).isEqualTo(e[1]);
        }
    }

    @Test
    void conflictingType_whilePending_becomesString() throws Exception {
        String k = "mix_" + uniq();
        putProfile(obj(k, 5));
        assertThat(awaitField(null, k).path("data_type").asString()).isEqualTo("NUMBER");

        putProfile(obj(k, "five"));
        await("type becomes STRING", () -> {
            JsonNode f = findField(null, k);
            return "STRING".equals(f.path("data_type").asString()) ? f : null;
        });
    }

    @Test
    void existingDefinition_keepsItsSettings_andOnlyGetsSeenTimes() throws Exception {
        String k = "lvl_" + uniq();
        String name = "evt_" + uniq();
        createEvent(name, "事件" + uniq());
        JsonNode profileField = createField(null, k, "等級" + uniq(), "NUMBER", "PUBLIC");
        JsonNode eventField = createField(name, "amount", "金額", "NUMBER", "INTERNAL");
        assertThat(profileField.path("first_seen_at").isNull()).isTrue();
        assertThat(profileField.path("last_seen_at").isNull()).isTrue();
        assertThat(ok(patchField(eventField, obj("status", "DISABLED")), 200).path("status").asString())
                .isEqualTo("DISABLED");

        putProfile(obj(k, "not a number"));
        ingest(name, obj("amount", "not a number"));

        JsonNode p = await("last_seen_at of " + k, () -> {
            JsonNode f = findField(null, k);
            return f.path("last_seen_at").isNull() ? null : f;
        });
        assertThat(p.path("field_id").asString()).isEqualTo(profileField.path("field_id").asString());
        assertThat(p.path("status").asString()).isEqualTo("ACTIVE");
        assertThat(p.path("data_type").asString()).isEqualTo("NUMBER");
        assertThat(p.path("sensitivity").asString()).isEqualTo("PUBLIC");
        assertThat(p.path("display_name").asString()).isEqualTo(profileField.path("display_name").asString());
        assertThat(p.path("updated_at").asString()).isEqualTo(profileField.path("updated_at").asString());
        assertThat(p.path("first_seen_at").isNull()).isFalse();

        JsonNode e = await("last_seen_at of amount", () -> {
            JsonNode f = findField(name, "amount");
            return f.path("last_seen_at").isNull() ? null : f;
        });
        assertThat(e.path("status").asString()).isEqualTo("DISABLED");
        assertThat(e.path("data_type").asString()).isEqualTo("NUMBER");
        assertThat(findEvent(name).path("status").asString()).isEqualTo("ACTIVE");
        assertThat(findEvent(name).path("last_seen_at").isNull()).isFalse();
    }
}
