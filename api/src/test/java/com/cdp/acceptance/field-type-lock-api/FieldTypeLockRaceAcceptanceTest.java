package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp.Resp;

/** fields.md §4：核准或送審跟改型別同時發生時，不會兩邊都通過。 */
class FieldTypeLockRaceAcceptanceTest extends FieldTypeLockBase {

    private static final int ROUNDS = 8;

    @Test
    void approvingWhileChangingType_typeChangeNeverSlipsThrough() throws Exception {
        Actor editor = actor("EDITOR");
        Actor admin = actor("ADMIN");
        String ev = event();
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            for (int i = 0; i < ROUNDS; i++) {
                String f = field();
                String seg = audience(uses(f));
                String[] review = pending(editor, conditionJourney(ev, segment(seg, true)));
                redefine(seg, unrelated());
                String fieldId = fieldDefinition(null, f).path("field_id").asString();
                CyclicBarrier go = new CyclicBarrier(2);

                CompletableFuture<Resp> approval = CompletableFuture.supplyAsync(() -> {
                    try {
                        go.await(10, TimeUnit.SECONDS);
                        return approveRaw(admin, review[0], review[1]);
                    } catch (Exception e) {
                        throw new IllegalStateException(e);
                    }
                }, pool);
                go.await(10, TimeUnit.SECONDS);
                // 固定版本從審核紀錄搬到旅程版本的整段時間都要擋得住
                do {
                    assertProblem(patch(fieldId, obj("data_type", "NUMBER")), 409, "FIELD_IN_USE");
                } while (!approval.isDone());

                ok(approval.get(10, TimeUnit.SECONDS), 200);
                assertProblem(patch(fieldId, obj("data_type", "NUMBER")), 409, "FIELD_IN_USE");
            }
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void submittingWhileAudienceAndTypeChange_neverPinsTheOldVersionAfterTheTypeChanged() throws Exception {
        Actor editor = actor("EDITOR");
        Actor admin = actor("ADMIN");
        String ev = event();
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            for (int i = 0; i < ROUNDS; i++) {
                String f = field();
                String seg = audience(uses(f));
                Map<String, Object> journey = conditionJourney(ev, segment(seg, true));
                String id = newDraft(editor, journey);
                Map<String, Object> body = obj("revision", revision(editor, id));
                String fieldId = fieldDefinition(null, f).path("field_id").asString();
                Map<String, Object> without = unrelated();
                CyclicBarrier go = new CyclicBarrier(2);

                CompletableFuture<Resp> submission = CompletableFuture.supplyAsync(() -> {
                    try {
                        go.await(10, TimeUnit.SECONDS);
                        return as(editor, "POST", "/api/v1/journeys/" + id + "/draft/submit", body);
                    } catch (Exception e) {
                        throw new IllegalStateException(e);
                    }
                }, pool);
                go.await(10, TimeUnit.SECONDS);
                redefine(seg, without);
                Resp change = patch(fieldId, obj("data_type", "NUMBER"));

                String reviewId = ok(submission.get(10, TimeUnit.SECONDS), 201).path("review_id").asString();
                approve(admin, id, reviewId);
                int pinned = version(id, 1).path("audiences").get(0).path("version").asInt();
                if (pinned == 1) {
                    assertProblem(change, 409, "FIELD_IN_USE");
                } else {
                    assertThat(change.status()).as(change.body()).isEqualTo(200);
                }
            }
        } finally {
            pool.shutdownNow();
        }
    }
}
