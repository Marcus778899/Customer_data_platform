package com.cdp.acceptance.exportcoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

/** export.md §1、§2：名單怎麼算、各計數、版本固定、快照之後的變動、之後才封鎖（D-112）。 */
class SnapshotAcceptanceTest extends ExportBase {

    private static final List<String> TYPES =
            List.of("EMAIL", "PHONE", "MEMBER_ID", "LINE_USER_ID", "DEVICE_ID");

    private void suppress(String profileId) throws Exception {
        ok(key("POST", "/api/v1/suppressions", obj("profile_id", profileId, "note", null)), 201);
    }

    private static void assertCounts(JsonNode c, int members, int suppressed, int noIdentifier, int exported) {
        assertThat(c.path("members").asInt()).as("members %s", c).isEqualTo(members);
        assertThat(c.path("suppressed").asInt()).as("suppressed %s", c).isEqualTo(suppressed);
        assertThat(c.path("no_identifier").asInt()).as("no_identifier %s", c).isEqualTo(noIdentifier);
        assertThat(c.path("exported").asInt()).as("exported %s", c).isEqualTo(exported);
    }

    private static void assertIdentifierCounts(JsonNode counts, int[] people, int[] multiple) {
        JsonNode ids = counts.path("identifiers");
        assertThat(ids.size()).isEqualTo(5);
        for (int i = 0; i < 5; i++) {
            assertThat(ids.get(i).path("type").asString()).isEqualTo(TYPES.get(i));
            assertThat(ids.get(i).path("people").asInt()).as("people " + TYPES.get(i)).isEqualTo(people[i]);
            assertThat(ids.get(i).path("multiple").asInt()).as("multiple " + TYPES.get(i)).isEqualTo(multiple[i]);
        }
    }

    @Test
    void counts_addUp_andPreviewMatchesTheExport() throws Exception {
        String g = "g" + uniq();
        String u = uniq();
        person(g, obj(), ident("EMAIL", "a" + u + "@x.com"), ident("EMAIL", "a2" + u + "@x.com"));
        person(g, obj(), ident("EMAIL", "b" + u + "@x.com"), ident("MEMBER_ID", "b" + u));
        person(g, obj(), ident("MEMBER_ID", "c" + u));
        person(g, obj());
        String blocked = person(g, obj(), ident("EMAIL", "d" + u + "@x.com"));
        // 被封鎖又沒有識別碼的只算在被封鎖
        String blockedBare = person(g, obj());
        person("other" + u, obj(), ident("EMAIL", "z" + u + "@x.com"));
        suppress(blocked);
        suppress(blockedBare);
        String segment = audienceOf(g);

        JsonNode preview = preview(segment, List.of("EMAIL"));
        assertThat(preview.path("segment_version").asInt()).isEqualTo(1);
        assertThat(time(preview, "as_of")).isEqualTo(NOW);
        assertCounts(preview.path("counts"), 6, 2, 2, 2);
        assertIdentifierCounts(preview.path("counts"), new int[] {2, 0, 2, 0, 0}, new int[] {1, 0, 0, 0, 0});
        assertThat(count("select count(*) from audience_export")).isZero();

        JsonNode none = preview(segment, List.of()).path("counts");
        assertCounts(none, 6, 2, 4, 0);
        assertIdentifierCounts(none, new int[] {2, 0, 2, 0, 0}, new int[] {1, 0, 0, 0, 0});

        assertCounts(preview(segment, List.of("EMAIL", "MEMBER_ID")).path("counts"), 6, 2, 1, 3);

        String id = create(segment, List.of("EMAIL"), List.of());
        JsonNode e = ready(id);
        assertCounts(e.path("counts"), 6, 2, 2, 2);
        assertIdentifierCounts(e.path("counts"), new int[] {2, 0, 2, 0, 0}, new int[] {1, 0, 0, 0, 0});
        assertThat(e.path("counts").path("consent_unknown").asInt()).isEqualTo(2);
        assertThat(time(e, "snapshot_at")).isEqualTo(NOW);
        assertThat(time(e, "csv_expires_at")).isEqualTo(NOW.plusSeconds(7 * 86400));
        assertThat(time(e, "expires_at")).isEqualTo(NOW.plusSeconds(180 * 86400));
        assertThat(e.path("csv_available").asBoolean()).isTrue();
        assertThat(e.path("failure").isNull()).isTrue();
        assertThat(lines(csv(id))).hasSize(3);
        assertThat(members(id)).isEqualTo(2);
    }

    @Test
    void previewUnknownAudience_orTooManyIdentifiers_fails() throws Exception {
        assertProblem(as(admin(), "POST", "/api/v1/exports/preview",
                obj("segment_id", "01JXXXXXXXXXXXXXXXXXXXXXXX", "identifiers", List.of())),
                404, "AUDIENCE_NOT_FOUND");
        String segment = audienceOf("g" + uniq());
        List<String> six = new ArrayList<>(TYPES);
        six.add("EMAIL");
        assertProblem(as(admin(), "POST", "/api/v1/exports/preview",
                obj("segment_id", segment, "identifiers", six)), 400, "VALIDATION_FAILED");
    }

    @Test
    void previewAndSuppressedSince_respectTheAudienceQueryTimeout() throws Exception {
        String g = "g" + uniq();
        person(g, obj(), ident("MEMBER_ID", "m" + uniq()));
        String segment = audienceOf(g);
        String id = create(segment, List.of("MEMBER_ID"), List.of());
        ready(id);
        try (Held held = blockProduction()) {
            assertProblem(as(admin(), "POST", "/api/v1/exports/preview",
                    obj("segment_id", segment, "identifiers", List.of("MEMBER_ID"))),
                    503, "AUDIENCE_QUERY_TIMEOUT");
            JsonNode d = detail(id);
            assertThat(d.path("suppressed_since").isNull()).isTrue();
            assertThat(d.path("export").path("status").asString()).isEqualTo("READY");
        }
        assertThat(detail(id).path("suppressed_since").asInt(-1)).isZero();
    }

    @Test
    void sameTypeIdentifiers_takeTheLatest_thenTheSmallestValue() throws Exception {
        String g = "g" + uniq();
        String u = uniq();
        String latest = person(g, obj(), ident("EMAIL", "a-old" + u + "@x.com"), ident("EMAIL", "z-new" + u + "@x.com"));
        String tie = person(g, obj(), ident("MEMBER_ID", "B" + u), ident("MEMBER_ID", "A" + u));
        String when = "update profile_identifier set created_at = ? where profile_id = ? and id_value = ?";
        jdbc.update(when, Timestamp.from(NOW.minusSeconds(100)), latest, "a-old" + u + "@x.com");
        jdbc.update(when, Timestamp.from(NOW.minusSeconds(50)), latest, "z-new" + u + "@x.com");
        jdbc.update("update profile_identifier set created_at = ? where profile_id = ?",
                Timestamp.from(NOW.minusSeconds(10)), tie);

        String id = create(audienceOf(g), List.of("EMAIL", "MEMBER_ID"), List.of());
        ready(id);

        assertThat(lines(csv(id))).containsExactlyInAnyOrder(
                "\"Email\",\"會員編號\"", "\"z-new" + u + "@x.com\",", ",\"A" + u + "\"");
    }

    @Test
    void missingSelectedType_isLeftEmpty_andOtherTypesAreNeverSubstituted() throws Exception {
        String g = "g" + uniq();
        String u = uniq();
        person(g, obj(), ident("EMAIL", "a" + u + "@x.com"), ident("DEVICE_ID", "d" + u));
        person(g, obj(), ident("LINE_USER_ID", "line" + u));
        String id = create(audienceOf(g), List.of("DEVICE_ID", "LINE_USER_ID", "EMAIL", "PHONE"), List.of());
        assertCounts(ready(id).path("counts"), 2, 0, 0, 2);
        assertThat(lines(csv(id))).containsExactlyInAnyOrder(
                "\"Email\",\"手機\",\"LINE 使用者 ID\",\"裝置 ID\"",
                "\"a" + u + "@x.com\",,,\"d" + u + "\"",
                ",,\"line" + u + "\",");
    }

    @Test
    void consentUnknown_countsPeopleWithNoValueInAnyActiveOptOutField() throws Exception {
        String g = "g" + uniq();
        String k1 = "consent_a_" + uniq();
        String k2 = "consent_b_" + uniq();
        String f1 = ensureField(k1, "同意甲" + uniq(), "STRING", "PUBLIC");
        String f2 = ensureField(k2, "同意乙" + uniq(), "STRING", "PUBLIC");
        person(g, obj(k1, "IN"), ident("MEMBER_ID", "1" + uniq()));
        person(g, obj(k2, "maybe"), ident("MEMBER_ID", "2" + uniq()));
        person(g, obj(k1, "   "), ident("MEMBER_ID", "3" + uniq()));
        person(g, obj(), ident("MEMBER_ID", "4" + uniq()));
        // 不在名單裡的不算
        person(g, obj());
        String segment = audienceOf(g);
        assertThat(preview(segment, List.of("MEMBER_ID")).path("counts").path("consent_unknown").asInt())
                .as("沒有任何退訂欄位 = 全部").isEqualTo(4);
        List<String> rules = new ArrayList<>();
        try {
            for (String field : List.of(f1, f2)) {
                rules.add(ok(key("POST", "/api/v1/suppression-rules",
                        obj("field_id", field, "values", List.of("OUT"))), 201).path("rule_id").asString());
            }
            assertThat(preview(segment, List.of("MEMBER_ID")).path("counts").path("consent_unknown").asInt())
                    .isEqualTo(2);
            String id = create(segment, List.of("MEMBER_ID"), List.of());
            assertThat(ready(id).path("counts").path("consent_unknown").asInt()).isEqualTo(2);
        } finally {
            for (String rule : rules) key("POST", "/api/v1/suppression-rules/" + rule + "/remove", null);
        }
        assertThat(preview(segment, List.of("MEMBER_ID")).path("counts").path("consent_unknown").asInt())
                .as("移除後的退訂欄位不算").isEqualTo(4);
    }

    @Test
    void definitionAndColumnsAreFrozenAtCreation_dataAndSuppressionAtProduction() throws Exception {
        String g1 = "g1" + uniq();
        String g2 = "g2" + uniq();
        String key = "tier_" + uniq();
        String header = "等級" + uniq();
        String field = ensureField(key, header, "STRING", "PUBLIC");
        String kept = person(g1, obj(key, "old"), ident("MEMBER_ID", "kept" + g1));
        String later = person(g1, obj(key, "x"), ident("MEMBER_ID", "blocked" + g1));
        person(g2, obj(key, "y"), ident("MEMBER_ID", "other" + g1));
        String base = audienceOf(g1);
        String name = "外層" + uniq();
        String outer = audience(name, obj("tree", obj("type", "segment", "segment_id", base, "is_member", true),
                "exclusions", List.of()));
        String id = create(outer, List.of("MEMBER_ID"), List.of(field));

        // 建立後：引用的受眾改條件、外層改名與條件、欄位改名改敏感等級改型別
        ok(key("PUT", "/api/v1/audiences/" + base, obj("version", 1, "name", "內層" + uniq(), "description", null,
                "definition", groupIs(g2))), 200);
        ok(key("PUT", "/api/v1/audiences/" + outer, obj("version", 1, "name", "改名" + uniq(), "description", null,
                "definition", groupIs(g2))), 200);
        ok(key("PATCH", "/api/v1/fields/" + field, obj(
                "display_name", "新名" + uniq(), "sensitivity", "RESTRICTED", "data_type", "NUMBER")), 200);
        // 建立後的客戶資料與封鎖：照製作當下
        put(kept, obj("attributes", obj(key, "new")));
        suppress(later);

        JsonNode e = ready(id);
        assertThat(e.path("segment_name").asString()).isEqualTo(name);
        assertThat(e.path("segment_version").asInt()).isEqualTo(1);
        assertThat(e.path("columns").get(1).path("header").asString()).isEqualTo(header);
        assertThat(e.path("columns").get(1).path("sensitivity").asString()).isEqualTo("PUBLIC");
        assertThat(e.path("columns").get(1).path("data_type").asString()).isEqualTo("STRING");
        assertCounts(e.path("counts"), 2, 1, 0, 1);
        assertThat(lines(csv(id))).containsExactly(
                "\"會員編號\",\"" + header + "\"", "\"kept" + g1 + "\",\"new\"");

        // 快照做好之後資料再變，名單不變
        put(kept, obj("attributes", obj(key, "newest", GROUP_KEY, "gone")));
        assertThat(lines(csv(id))).contains("\"kept" + g1 + "\",\"new\"");
    }

    @Test
    void suppressedAfterSnapshot_isDroppedFromDownloads_andReturnsWhenLifted() throws Exception {
        String g = "g" + uniq();
        String u = uniq();
        String byProfile = person(g, obj(), ident("MEMBER_ID", "p" + u));
        person(g, obj(), ident("MEMBER_ID", "v" + u), ident("EMAIL", "v" + u + "@x.com"));
        person(g, obj(), ident("MEMBER_ID", "s" + u));
        String id = create(audienceOf(g), List.of("MEMBER_ID"), List.of());
        JsonNode before = ready(id);
        assertThat(lines(csv(id))).hasSize(4);
        assertThat(detail(id).path("suppressed_since").asInt(-1)).isZero();

        suppress(byProfile);
        // 以沒有勾選的識別碼封鎖也算
        ok(key("POST", "/api/v1/suppression-imports",
                obj("type", "EMAIL", "values", List.of("v" + u + "@x.com"))), 201);

        assertThat(lines(csv(id))).containsExactly("\"會員編號\"", "\"s" + u + "\"");
        JsonNode d = detail(id);
        assertThat(d.path("suppressed_since").asInt()).isEqualTo(2);
        assertThat(d.path("export").path("counts")).isEqualTo(before.path("counts"));

        Map<String, Object> lift = obj();
        JsonNode seen = ok(key("GET", "/api/v1/profiles/" + byProfile + "/suppression", null), 200);
        lift.putAll(obj("active_count", seen.path("active_count").asInt(), "as_of", seen.path("as_of").asString(),
                "reason", "客戶要求恢復"));
        ok(key("POST", "/api/v1/suppressions/"
                + seen.path("active").get(0).path("suppression_id").asString() + "/lift", lift), 200);

        assertThat(lines(csv(id))).containsExactlyInAnyOrder("\"會員編號\"", "\"s" + u + "\"", "\"p" + u + "\"");
        assertThat(detail(id).path("suppressed_since").asInt()).isEqualTo(1);
    }

    @Test
    void emptyList_isReady_andCsvHasOnlyTheHeader() throws Exception {
        String id = create(audienceOf("nobody" + uniq()), List.of("EMAIL", "PHONE"), List.of());
        assertCounts(ready(id).path("counts"), 0, 0, 0, 0);
        assertThat(csv(id)).isEqualTo(BOM + "\"Email\",\"手機\"\r\n");
    }
}
