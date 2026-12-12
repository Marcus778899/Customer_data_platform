package com.cdp.acceptance.landingprofileimport;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

/** landing-profile-import 驗收：契約 landing.md §3、§4 #1–#3、規則 rules.md「收件區」#2、#3、#5；客戶列吸收。 */
class ProfileImportAcceptanceTest extends LandingBase {

    @Test
    void newProfile_isApplied_andQueryableThroughCustomerApi() throws Exception {
        String sender = createSender();
        String email = "amy-" + uniq() + "@example.com";
        long seq =
                sendProfile(
                        sender,
                        "b1",
                        List.of(ident("EMAIL", " " + email.replace("amy", "Amy").replace("example", "Example") + " ")),
                        Map.of("name", "Amy", "tier", "gold"));

        Map<String, Object> r = awaitResult(sender, seq);
        assertThat(r.get("status")).isEqualTo("APPLIED");
        assertThat(r.get("reason")).isNull();
        String profileId = (String) r.get("profile_id");
        assertThat(profileId).matches("[0-9A-HJKMNP-TV-Z]{26}");
        assertThat(r.get("processed_at")).isNotNull();

        assertThat(searchProfileIds(email)).containsExactly(profileId);
        JsonNode p = profile(profileId);
        assertThat(p.path("attributes").path("name").asString()).isEqualTo("Amy");
        assertThat(p.path("attributes").path("tier").asString()).isEqualTo("gold");
        assertThat(p.path("identifiers")).hasSize(1);
        assertThat(p.path("identifiers").get(0).path("value").asString()).isEqualTo(email); // 正規化：去空白、小寫
    }

    @Test
    void existingProfile_isMerged_withNewIdentifier_andAttributeOverwriteAndNullDelete() throws Exception {
        String sender = createSender();
        String email = "merge-" + uniq() + "@example.com";
        String member = "m" + uniq();
        String existing =
                createCoreProfile(
                        Map.of("name", "Old", "city", "Taipei", "tier", "silver"), List.of(ident("EMAIL", email)));

        Map<String, Object> attrs = new LinkedHashMap<>();
        attrs.put("name", "New");
        attrs.put("city", null);
        attrs.put("note", "hi");
        long seq = sendProfile(sender, "b1", List.of(ident("EMAIL", email), ident("MEMBER_ID", member)), attrs);

        Map<String, Object> r = awaitResult(sender, seq);
        assertThat(r.get("status")).isEqualTo("APPLIED");
        assertThat(r.get("profile_id")).isEqualTo(existing);

        JsonNode a = profile(existing).path("attributes");
        assertThat(a.path("name").asString()).isEqualTo("New");
        assertThat(a.path("tier").asString()).isEqualTo("silver"); // 未給的鍵保留
        assertThat(a.has("city")).isFalse(); // null 刪鍵
        assertThat(a.path("note").asString()).isEqualTo("hi");
        assertThat(profile(existing).path("identifiers")).hasSize(2);
        assertThat(searchProfileIds(member)).containsExactly(existing);
    }

    @Test
    void sameBatchResent_doesNotCreateNewProfile() throws Exception {
        String sender = createSender();
        String email = "resend-" + uniq() + "@example.com";
        long first = sendProfile(sender, "crm-1", List.of(ident("EMAIL", email)), Map.of("name", "A"));
        Map<String, Object> r1 = awaitResult(sender, first);
        long second = sendProfile(sender, "crm-1", List.of(ident("EMAIL", email)), Map.of("name", "A"));
        Map<String, Object> r2 = awaitResult(sender, second);

        assertThat(r1.get("status")).isEqualTo("APPLIED");
        assertThat(r2.get("status")).isEqualTo("APPLIED"); // 內容沒變也是 APPLIED
        assertThat(r2.get("profile_id")).isEqualTo(r1.get("profile_id"));
        assertThat(searchProfileIds(email)).hasSize(1);
        assertThat(jdbc.queryForObject("select count(*) from profile where profile_id = ?", Integer.class, r1.get("profile_id")))
                .isEqualTo(1);
    }

    @Test
    void identifiersOfTwoCustomers_isConflict_andNothingIsWritten() throws Exception {
        String sender = createSender();
        String e1 = "c1-" + uniq() + "@example.com";
        String e2 = "c2-" + uniq() + "@example.com";
        String p1 = createCoreProfile(Map.of("name", "One"), List.of(ident("EMAIL", e1)));
        String p2 = createCoreProfile(Map.of("name", "Two"), List.of(ident("EMAIL", e2)));
        String fresh = "fresh-" + uniq() + "@example.com";

        long seq =
                sendProfile(
                        sender,
                        "b1",
                        List.of(ident("EMAIL", e1), ident("EMAIL", e2), ident("EMAIL", fresh)),
                        Map.of("zzz", "x", "name", "Hijack"));
        Map<String, Object> r = awaitResult(sender, seq);

        assertThat(r.get("status")).isEqualTo("CONFLICT");
        assertThat(r.get("reason")).isEqualTo("IDENTIFIER_CONFLICT");
        assertThat(r.get("profile_id")).isNull();
        String errors = String.valueOf(r.get("errors"));
        assertThat(errors).doesNotContain(p1).doesNotContain(p2).doesNotContain(e1).doesNotContain(e2);

        for (String p : List.of(p1, p2)) {
            JsonNode a = profile(p).path("attributes");
            assertThat(a.has("zzz")).isFalse();
            assertThat(a.path("name").asString()).isIn("One", "Two");
        }
        assertThat(searchProfileIds(fresh)).isEmpty(); // 新識別碼沒有被補上，也沒有建新客戶
    }

    @Test
    void invalidRows_areRejected_withReasonAndFieldPath_andWriteNothing() throws Exception {
        String sender = createSender();
        String good = "valid-" + uniq() + "@example.com";

        long badEmail = sendProfile(sender, "b1", List.of(ident("EMAIL", good), ident("EMAIL", "not-an-email")), null);
        long badKey = sendProfile(sender, "b1", List.of(ident("EMAIL", "k-" + uniq() + "@example.com")), Map.of("Name", "x"));
        long empty = sendProfile(sender, "b1", List.of(), null);
        List<Object> tooMany = new java.util.ArrayList<>();
        for (int i = 0; i < 21; i++) tooMany.add(ident("MEMBER_ID", "m" + i + uniq()));
        long many = sendProfile(sender, "b1", tooMany, null);
        long notArray;
        try (Connection c = connect(sender);
                Statement st = c.createStatement()) {
            st.execute("INSERT INTO landing.profile_upsert (batch_id, identifiers) VALUES ('b1', '{\"type\":\"EMAIL\"}'::jsonb)");
        }
        notArray = jdbc.queryForObject("select max(seq) from landing.profile_upsert where source_id = ?", Long.class, sender);
        long ok = sendProfile(sender, "b1", List.of(ident("EMAIL", "ok-" + uniq() + "@example.com")), null);

        Map<String, Object> r1 = awaitResult(sender, badEmail);
        assertThat(r1.get("status")).isEqualTo("REJECTED");
        assertThat(r1.get("reason")).isEqualTo("VALIDATION_FAILED");
        assertThat(r1.get("profile_id")).isNull();
        JsonNode errs = JSON.readTree((String) r1.get("errors"));
        assertThat(errs.isArray()).isTrue();
        assertThat(errs.toString()).contains("identifiers[1].value").doesNotContain("not-an-email");
        assertThat(errs.get(0).has("message")).isTrue();
        assertThat(searchProfileIds(good)).isEmpty(); // 一個識別碼錯，整列不寫入

        Map<String, Object> r2 = awaitResult(sender, badKey);
        assertThat(r2.get("status")).isEqualTo("REJECTED");
        assertThat(r2.get("reason")).isEqualTo("VALIDATION_FAILED");
        assertThat(String.valueOf(r2.get("errors"))).contains("attributes.Name");

        for (long s : new long[] {empty, many, notArray}) {
            Map<String, Object> r = awaitResult(sender, s);
            assertThat(r.get("status")).as("seq " + s).isEqualTo("REJECTED");
            assertThat(r.get("reason")).isEqualTo("VALIDATION_FAILED");
            assertThat(String.valueOf(r.get("errors"))).contains("identifiers");
        }

        // 同批其他列照常
        assertThat(awaitResult(sender, ok).get("status")).isEqualTo("APPLIED");
        try (Connection c = connect(sender);
                Statement st = c.createStatement();
                ResultSet rs =
                        st.executeQuery(
                                "select total, pending, applied, rejected, conflict, complete from landing.batch_summary"
                                        + " where kind = 'PROFILE' and batch_id = 'b1'")) {
            assertThat(rs.next()).isTrue();
            assertThat(rs.getLong("total")).isEqualTo(6);
            assertThat(rs.getLong("pending")).isZero();
            assertThat(rs.getLong("applied")).isEqualTo(1);
            assertThat(rs.getLong("rejected")).isEqualTo(5);
            assertThat(rs.getLong("conflict")).isZero();
            assertThat(rs.getBoolean("complete")).isTrue();
        }
    }

    @Test
    void sameCustomerTwiceInOneBatch_laterRowOverwritesEarlier() throws Exception {
        String sender = createSender();
        String email = "order-" + uniq() + "@example.com";
        long s1 = sendProfile(sender, "b1", List.of(ident("EMAIL", email)), Map.of("tier", "silver", "city", "A"));
        long s2 = sendProfile(sender, "b1", List.of(ident("EMAIL", email)), Map.of("tier", "gold"));
        Map<String, Object> r1 = awaitResult(sender, s1);
        Map<String, Object> r2 = awaitResult(sender, s2);
        assertThat(r2.get("profile_id")).isEqualTo(r1.get("profile_id"));
        JsonNode a = profile((String) r1.get("profile_id")).path("attributes");
        assertThat(a.path("tier").asString()).isEqualTo("gold");
        assertThat(a.path("city").asString()).isEqualTo("A");
    }

    @Test
    void unexpectedFailure_retriesUntilLimit_thenProcessingFailed() throws Exception {
        String sender = createSender();
        String email = "boom-" + uniq() + "@example.com";
        String fn = "boom_" + uniq();
        jdbc.execute(
                "CREATE FUNCTION " + fn + "() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN"
                        + " IF NEW.attributes::text LIKE '%landing_boom%' THEN RAISE EXCEPTION 'boom'; END IF;"
                        + " RETURN NEW; END $f$");
        jdbc.execute(
                "CREATE TRIGGER " + fn + " BEFORE INSERT OR UPDATE ON profile FOR EACH ROW EXECUTE FUNCTION " + fn + "()");
        try {
            long seq = sendProfile(sender, "b1", List.of(ident("EMAIL", email)), Map.of("landing_boom", "1"));
            Map<String, Object> r = awaitResult(sender, seq);
            assertThat(r.get("status")).isEqualTo("REJECTED");
            assertThat(r.get("reason")).isEqualTo("PROCESSING_FAILED");
            assertThat(r.get("attempts")).isEqualTo(3); // cdp.landing.max-attempts=3
            assertThat(JSON.readTree((String) r.get("errors"))).isEmpty();
            assertThat(r.get("profile_id")).isNull();
            assertThat(searchProfileIds(email)).isEmpty(); // 每次嘗試的交易都回滾
        } finally {
            jdbc.execute("DROP TRIGGER " + fn + " ON profile");
            jdbc.execute("DROP FUNCTION " + fn + "()");
        }
    }
}
