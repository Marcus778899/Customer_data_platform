package com.cdp.landing;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.SortedSet;
import java.util.TreeSet;

import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.SimpleTransactionStatus;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.common.web.FieldError;
import com.cdp.landing.LandingStore.ProfileUpsertRow;
import com.cdp.profile.IdentifierNormalizer;
import com.cdp.profile.PhoneProperties;
import com.cdp.profile.ProfileWriteRequest;
import com.cdp.profile.ProfileWriter;

import tools.jackson.databind.json.JsonMapper;

/** 客戶列吸收的判斷邏輯；認人與寫入以替身取代（資料庫行為由驗收測試涵蓋）。 */
class ProfileUpsertProcessorTest {

    private static final Instant NOW = Instant.parse("2026-12-01T00:00:00Z");

    private final List<SortedSet<String>> ownerAnswers = new ArrayList<>();
    private final List<String> written = new ArrayList<>();
    private final List<ProfileWriteRequest> requests = new ArrayList<>();
    private final List<ApiException> writerFailures = new ArrayList<>();
    private int ownerCalls;
    private int rollbacks;

    private final ProfileResolver resolver =
            new ProfileResolver(null) {
                @Override
                public SortedSet<String> owners(List<LandingIdentifier> identifiers) {
                    int i = Math.min(ownerCalls++, ownerAnswers.size() - 1);
                    return ownerAnswers.get(i);
                }
            };

    private final ProfileWriter writer =
            new ProfileWriter(null, null, null, Clock.fixed(NOW, java.time.ZoneOffset.UTC)) {
                @Override
                public void upsert(String profileId, ProfileWriteRequest request) {
                    if (!writerFailures.isEmpty()) {
                        throw writerFailures.remove(0);
                    }
                    written.add(profileId);
                    requests.add(request);
                }
            };

    private final PlatformTransactionManager tm =
            new PlatformTransactionManager() {
                @Override
                public TransactionStatus getTransaction(TransactionDefinition definition) {
                    return new SimpleTransactionStatus();
                }

                @Override
                public void commit(TransactionStatus status) {}

                @Override
                public void rollback(TransactionStatus status) {
                    rollbacks++;
                }
            };

    private final ProfileUpsertProcessor processor =
            new ProfileUpsertProcessor(
                    new JsonMapper(),
                    new IdentifierNormalizer(new PhoneProperties("886")),
                    resolver,
                    writer,
                    () -> "NEWID",
                    tm);

    private static SortedSet<String> owners(String... ids) {
        return new TreeSet<>(List.of(ids));
    }

    private LandingOutcome run(String identifiers, String attributes) {
        return processor.process(new ProfileUpsertRow(1, "b", "etl", NOW, identifiers, attributes, 0), NOW);
    }

    @Test
    void unknownIdentifiers_createNewProfile_withNormalizedValuesAndAttributes() {
        ownerAnswers.add(owners());
        LandingOutcome o = run("[{\"type\":\"EMAIL\",\"value\":\" A@B.com \"},{\"type\":\"EMAIL\",\"value\":\"a@b.com\"}]",
                "{\"name\":\"Amy\",\"city\":null}");
        assertThat(o.status()).isEqualTo(LandingStatus.APPLIED);
        assertThat(o.profileId()).isEqualTo("NEWID");
        assertThat(written).containsExactly("NEWID");
        ProfileWriteRequest r = requests.get(0);
        assertThat(r.identifiers()).hasSize(1); // 正規化後去重
        assertThat(r.identifiers().get(0).value()).isEqualTo("a@b.com");
        assertThat(r.attributes()).containsEntry("name", "Amy").containsKey("city");
    }

    @Test
    void oneOwner_mergesIntoThatProfile_andAbsentAttributesAreNull() {
        ownerAnswers.add(owners("P1"));
        LandingOutcome o = run("[{\"type\":\"MEMBER_ID\",\"value\":\"m1\"}]", null);
        assertThat(o.profileId()).isEqualTo("P1");
        assertThat(requests.get(0).attributes()).isNull();
        // JSON null 也視為沒給
        ownerAnswers.set(0, owners("P1"));
        assertThat(run("[{\"type\":\"MEMBER_ID\",\"value\":\"m1\"}]", "null").status()).isEqualTo(LandingStatus.APPLIED);
    }

    @Test
    void twoOwners_isConflict_andWritesNothing() {
        ownerAnswers.add(owners("P1", "P2"));
        LandingOutcome o = run("[{\"type\":\"MEMBER_ID\",\"value\":\"m1\"}]", null);
        assertThat(o.status()).isEqualTo(LandingStatus.CONFLICT);
        assertThat(written).isEmpty();
        assertThat(o.errors().toString()).doesNotContain("P1").doesNotContain("P2");
    }

    @Test
    void invalidIdentifiers_areRejectedWithFieldPaths_withoutLeakingValues() {
        assertField("{\"type\":\"EMAIL\"}", "identifiers");
        assertField("not json", "identifiers");
        assertField("[]", "identifiers");
        assertField(null, "identifiers");
        List<String> many = new ArrayList<>();
        for (int i = 0; i < 21; i++) {
            many.add("{\"type\":\"MEMBER_ID\",\"value\":\"m" + i + "\"}");
        }
        assertField("[" + String.join(",", many) + "]", "identifiers");
        assertField("[\"x\"]", "identifiers[0].type");
        assertField("[{\"type\":\"FAX\",\"value\":\"1\"}]", "identifiers[0].type");
        assertField("[{\"type\":5,\"value\":\"1\"}]", "identifiers[0].type");
        assertField("[{\"type\":\"EMAIL\",\"value\":\"ok@x.com\"},{\"type\":\"EMAIL\",\"value\":\"secret-bad\"}]", "identifiers[1].value");
        assertField("[{\"type\":\"EMAIL\",\"value\":7}]", "identifiers[0].value");
        LandingOutcome o = run("[{\"type\":\"EMAIL\",\"value\":\"secret-bad\"}]", null);
        assertThat(o.errors().toString()).doesNotContain("secret-bad");
        assertThat(written).isEmpty();
    }

    private void assertField(String identifiers, String field) {
        LandingOutcome o = run(identifiers, null);
        assertThat(o.status()).as(identifiers).isEqualTo(LandingStatus.REJECTED);
        assertThat(o.reason()).isEqualTo(LandingReason.VALIDATION_FAILED);
        assertThat(o.errors()).extracting(FieldError::field).contains(field);
    }

    @Test
    void attributesMustBeObject() {
        LandingOutcome o = run("[{\"type\":\"MEMBER_ID\",\"value\":\"m1\"}]", "[1]");
        assertThat(o.status()).isEqualTo(LandingStatus.REJECTED);
        assertThat(o.errors()).extracting(FieldError::field).containsExactly("attributes");
    }

    @Test
    void writerValidationFailure_isRejectedWithItsFieldErrors() {
        ownerAnswers.add(owners());
        writerFailures.add(new ApiException(ErrorCode.VALIDATION_FAILED, "x", List.of(new FieldError("attributes.Name", "bad"))));
        LandingOutcome o = run("[{\"type\":\"MEMBER_ID\",\"value\":\"m1\"}]", "{\"Name\":\"x\"}");
        assertThat(o.status()).isEqualTo(LandingStatus.REJECTED);
        assertThat(o.errors()).extracting(FieldError::field).containsExactly("attributes.Name");
        assertThat(rollbacks).isPositive(); // 寫入包在 savepoint，失敗時回滾
    }

    @Test
    void writerValidationFailureWithoutDetails_getsFallbackError() {
        ownerAnswers.add(owners());
        writerFailures.add(new ApiException(ErrorCode.VALIDATION_FAILED, "x"));
        LandingOutcome o = run("[{\"type\":\"MEMBER_ID\",\"value\":\"m1\"}]", null);
        assertThat(o.errors()).hasSize(1);
    }

    @Test
    void identifierConflictAtWrite_reResolvesOnce_thenSucceedsOrConflicts() {
        // 第一次沒人擁有，寫入時撞到他人同時建立；重新認人後有一位擁有者 → 寫入成功
        ownerAnswers.add(owners());
        ownerAnswers.add(owners("P9"));
        writerFailures.add(new ApiException(ErrorCode.IDENTIFIER_CONFLICT, "x"));
        LandingOutcome o = run("[{\"type\":\"MEMBER_ID\",\"value\":\"m1\"}]", null);
        assertThat(o.profileId()).isEqualTo("P9");
        assertThat(ownerCalls).isEqualTo(2);

        // 重認後仍衝突 → CONFLICT
        ownerAnswers.clear();
        ownerCalls = 0;
        ownerAnswers.add(owners("P1"));
        writerFailures.add(new ApiException(ErrorCode.IDENTIFIER_CONFLICT, "x"));
        writerFailures.add(new ApiException(ErrorCode.IDENTIFIER_CONFLICT, "x"));
        assertThat(run("[{\"type\":\"MEMBER_ID\",\"value\":\"m1\"}]", null).status()).isEqualTo(LandingStatus.CONFLICT);
        assertThat(ownerCalls).isEqualTo(2);
    }

    @Test
    void identifierConflictAtWrite_thatBecomesTwoOwners_isConflict() {
        ownerAnswers.add(owners("P1"));
        ownerAnswers.add(owners("P1", "P2"));
        writerFailures.add(new ApiException(ErrorCode.IDENTIFIER_CONFLICT, "x"));
        assertThat(run("[{\"type\":\"MEMBER_ID\",\"value\":\"m1\"}]", null).status()).isEqualTo(LandingStatus.CONFLICT);
    }

    @Test
    void otherApiException_propagates() {
        ownerAnswers.add(owners());
        writerFailures.add(new ApiException(ErrorCode.INTERNAL_ERROR, "x"));
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> run("[{\"type\":\"MEMBER_ID\",\"value\":\"m1\"}]", null))
                .isInstanceOf(ApiException.class);
    }

    @Test
    void attributesKeepNullValues_forShallowMergeDelete() {
        ownerAnswers.add(owners("P1"));
        run("[{\"type\":\"MEMBER_ID\",\"value\":\"m1\"}]", "{\"a\":null,\"b\":1}");
        Map<String, Object> a = requests.get(0).attributes();
        assertThat(a).containsEntry("b", 1).containsKey("a");
        assertThat(a.get("a")).isNull();
    }
}
