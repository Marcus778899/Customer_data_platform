package com.cdp.acceptance.suppressionsendapi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.Statement;
import java.time.Duration;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;

import com.cdp.delivery.RabbitTopology;

/**
 * 驗收條件 4：查封鎖遇到資料庫錯誤。暫時性錯誤用測試自己持有的 suppression 表鎖製造：應用程式的連線一律
 * lock_timeout 1 秒，查詢等不到鎖就得到 55P03。
 */
@TestPropertySource(properties = {
    "spring.datasource.hikari.connection-init-sql=set lock_timeout = '1s'",
    "cdp.delivery.requeue-delay=PT0.5S"
})
class LookupErrorAcceptanceTest extends SendBase {

    @Autowired RabbitTemplate rabbit;

    @AfterEach
    void cleanUp() {
        jdbc.execute("do $d$ begin if to_regclass('suppression_qa_real') is not null then"
                + " alter table suppression_qa_real rename to suppression; end if; end $d$");
        jdbc.update("update effect_outbox set status = 'PUBLISHED' where status = 'PENDING'");
        jdbc.update("update enrollment_record set status = 'FAILED', next_wake_at = null, terminated_at = now()"
                + " where status = 'WAITING'");
    }

    /** 持有 suppression 表的獨占鎖，直到 close()。 */
    private AutoCloseable lockSuppression() throws Exception {
        Connection c = jdbc.getDataSource().getConnection();
        c.setAutoCommit(false);
        try (Statement st = c.createStatement()) {
            st.execute("set local lock_timeout = '10s'");
            st.execute("set local idle_in_transaction_session_timeout = '40s'");
            st.execute("lock table suppression in access exclusive mode");
        } catch (Exception e) {
            c.rollback();
            c.setAutoCommit(true);
            c.close();
            throw e;
        }
        return () -> {
            try {
                c.rollback();
                c.setAutoCommit(true);
            } finally {
                c.close();
            }
        };
    }

    private void assertStayedAtWait(String enrollmentId) {
        assertThat(status(enrollmentId)).isEqualTo("WAITING");
        assertThat(currentNode(enrollmentId)).isEqualTo("wait_1");
        assertThat(outboxStatuses(enrollmentId)).as("查不到封鎖狀態時不可排入").isEmpty();
        assertThat(tasks(enrollmentId)).as("也不可當成已封鎖而記略過").isEmpty();
    }

    @Test
    void transientErrorAtNode_staysAndRetries() throws Exception {
        String ev = "evt_err_" + uniq();
        create(delayedSend(ev, OMIT));
        String blocked = customer();
        String free = customer();
        String blockedId = enter(ev, blocked);
        String freeId = enter(ev, free);
        suppress(blocked);
        clock.advance(Duration.ofHours(2));

        try (AutoCloseable lock = lockSuppression()) {
            advanceLoop.runOnce();
            clock.advance(Duration.ofSeconds(1));
            advanceLoop.runOnce();
            assertStayedAtWait(blockedId);
            assertStayedAtWait(freeId);
        }
        clock.advance(Duration.ofSeconds(1));
        advanceLoop.runOnce();

        assertThat(status(blockedId)).isEqualTo("COMPLETED");
        assertThat(tasks(blockedId)).extracting(t -> t.get("status")).containsExactly("SKIPPED");
        assertThat(status(freeId)).isEqualTo("COMPLETED");
        assertThat(outboxStatuses(freeId)).containsExactly("PENDING");
    }

    @Test
    void transientErrorDuringEventDispatch_isRetried() throws Exception {
        String ev = "evt_errd_" + uniq();
        create(def(obj(), start(), src(ev, "send_1"), send("send_1", OMIT, obj("sent", "end_1")), end("end_1")));
        String p = customer();
        suppress(p);
        ingest(ev, p);

        try (AutoCloseable lock = lockSuppression()) {
            dispatcher.runOnce();
            advanceLoop.runOnce();
            assertThat(jdbc.queryForList(
                            "select status from enrollment_record where profile_id = ?", String.class, p))
                    .doesNotContain("FAILED", "COMPLETED");
            assertThat(jdbc.queryForObject(
                            "select (select count(*) from effect_outbox o join enrollment_record e"
                                    + " on e.enrollment_id = o.enrollment_id where e.profile_id = ?)"
                                    + " + (select count(*) from delivery_task t join enrollment_record e"
                                    + " on e.enrollment_id = t.enrollment_id where e.profile_id = ?)",
                            Integer.class,
                            p,
                            p))
                    .isZero();
        }
        clock.advance(Duration.ofSeconds(1));
        dispatcher.runOnce();
        advanceLoop.runOnce();

        String id = enrollmentOf(p);
        assertThat(status(id)).isEqualTo("COMPLETED");
        assertThat(outboxStatuses(id)).isEmpty();
        assertThat(tasks(id)).extracting(t -> t.get("status")).containsExactly("SKIPPED");
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void transientErrorBeforeSend_requeuesUntilTheLookupWorks(boolean suppressed) throws Exception {
        String ev = "evt_errs_" + uniq();
        create(delayedSend(ev, OMIT));
        String p = customer();
        String id = enqueue(ev, p);
        if (suppressed) suppress(p);

        try (AutoCloseable lock = lockSuppression()) {
            relay.runOnce();
            await().atMost(WAIT).pollInterval(Duration.ofMillis(50)).until(() -> jdbc.queryForObject(
                    "select count(*) from pg_locks where relation = 'suppression'::regclass and not granted"
                            + " and database = (select oid from pg_database where datname = current_database())",
                    Integer.class) > 0);
            // 超過 lock_timeout 與重排間隔，至少失敗過一次
            Thread.sleep(2500);
            assertThat(sentCount(id)).as("查不到封鎖狀態時不送").isZero();
            assertThat(tasks(id)).extracting(t -> t.get("status")).doesNotContain("SENT", "SKIPPED", "FAILED");
        }

        awaitTask(id, suppressed ? "SKIPPED" : "SENT");
        assertThat(sentCount(id)).isEqualTo(suppressed ? 0 : 1);
    }

    /** 非暫時性錯誤（表不存在）：照既有的節點失敗處理，不可當成沒封鎖。 */
    @Test
    void permanentErrorAtNode_failsWithoutSending() throws Exception {
        String ev = "evt_errp_" + uniq();
        create(delayedSend(ev, OMIT));
        String p = customer();
        String id = enter(ev, p);
        jdbc.execute("alter table suppression rename to suppression_qa_real");

        advance(Duration.ofHours(2));

        assertThat(status(id)).isEqualTo("FAILED");
        assertThat(outboxStatuses(id)).isEmpty();
    }

    /** 非暫時性錯誤：照既有的佇列失敗處理（DLQ），不送。 */
    @Test
    void permanentErrorBeforeSend_deadLettersWithoutSending() throws Exception {
        String ev = "evt_errq_" + uniq();
        create(delayedSend(ev, OMIT));
        String p = customer();
        String id = enqueue(ev, p);
        String idempotencyKey = outboxKey(id);
        jdbc.execute("alter table suppression rename to suppression_qa_real");

        relay.runOnce();

        await().atMost(WAIT).until(() -> {
            Message m = rabbit.receive(RabbitTopology.SEND_MESSAGE_DLQ, 200);
            return m != null && idempotencyKey.equals(new String(m.getBody(), StandardCharsets.UTF_8));
        });
        assertThat(sentCount(id)).isZero();
        assertThat(tasks(id)).extracting(t -> t.get("status")).doesNotContain("SENT");
    }
}
