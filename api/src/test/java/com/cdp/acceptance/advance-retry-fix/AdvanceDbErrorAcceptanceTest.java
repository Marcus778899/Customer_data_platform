package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.test.context.TestPropertySource;

/**
 * 受眾判斷遇到資料庫錯誤（驗收條件 3、7）。注入方式：把 profile 換成同名 view，查到列時由函式丟出指定的 SQLSTATE
 * （或真的中斷自己的連線，等同資料庫重啟）。不對 bean 打樁。batch-size 只是讓這個類別有自己的資料庫。
 */
@TestPropertySource(properties = "cdp.engine.batch-size=99")
@ExtendWith(OutputCaptureExtension.class)
@Timeout(value = 90, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class AdvanceDbErrorAcceptanceTest extends AudienceJourneyBase {

    @AfterEach
    void restore() {
        heal();
        jdbc.update("update enrollment_record set status = 'FAILED', next_wake_at = null, terminated_at = now()"
                + " where status = 'WAITING'");
    }

    private void gate(String body) {
        jdbc.execute("create sequence if not exists qa_hits");
        jdbc.execute("create or replace function qa_gate() returns boolean language plpgsql volatile as $f$ begin"
                + " perform nextval('qa_hits'); " + body + " return true; end $f$");
        jdbc.execute("do $d$ begin set local lock_timeout = '10s';"
                + " if to_regclass('profile_qa_real') is null then"
                + " alter table profile rename to profile_qa_real;"
                + " create view profile as select * from profile_qa_real where qa_gate();"
                + " end if; end $d$");
    }

    private void heal() {
        jdbc.execute("do $d$ begin set local lock_timeout = '10s';"
                + " if to_regclass('profile_qa_real') is not null then"
                + " drop view profile; alter table profile_qa_real rename to profile;"
                + " end if; end $d$");
    }

    private void raise(String sqlState, String message) {
        gate("raise exception using errcode = '" + sqlState + "', message = '" + message + "';");
    }

    private long hits() {
        return jdbc.queryForObject(
                "select case when is_called then last_value else 0 end from qa_hits", Long.class);
    }

    /** 事件 → 等 1 小時 → 判斷受眾；回傳時已到期、還沒推進。 */
    private String dueAtCondition() throws Exception {
        String field = newProfileField("STRING");
        String seg = audience(audienceDef(attr(field, "EQ", "in")));
        String ev = "evt_db_" + uniq();
        DictionarySetup.enableEvent(port, ev);
        String journey = publish(def(obj(), start("src_1"), source(ev, "wait_1"),
                node("wait_1", "WaitDelayNode", obj("duration", "PT1H"), obj("next", "cond_1")),
                node("cond_1", "ConditionNode", obj("condition", segment(seg, true)),
                        obj("yes", "end_yes", "no", "end_no")),
                end("end_yes"), end("end_no")));
        String p = person(field, "in");
        send(ev, p);
        String id = onlyEnrollment(journey, p);
        assertThat(currentNode(id)).isEqualTo("wait_1");
        clock.advance(Duration.ofHours(2));
        return id;
    }

    /** 連線被中斷時這一輪可以丟例外，只要進度沒被改壞。 */
    private void round() {
        try {
            advanceLoop.runOnce();
        } catch (RuntimeException ignored) {
            // 見上
        }
    }

    @Test
    void transientErrors_neverFailTheEnrollment_howeverOftenTheyRepeat() throws Exception {
        String id = dueAtCondition();

        // 逾時、鎖、死結、資源不足、連線、資料庫重啟
        for (String state : new String[] {"57014", "55P03", "40P01", "53200", "53300", "08006", "57P01", "57P02", "57P03"}) {
            raise(state, "qa injected");
            long before = hits();
            clock.advance(Duration.ofSeconds(1));
            round();
            assertThat(hits()).as(state + " 應有重試到受眾查詢").isGreaterThan(before);
            heal();
            assertThat(status(id)).as("SQLSTATE " + state).isEqualTo("WAITING");
            assertThat(currentNode(id)).isEqualTo("wait_1");
        }

        gate("perform pg_terminate_backend(pg_backend_pid()); perform pg_sleep(5);");
        long before = hits();
        clock.advance(Duration.ofSeconds(1));
        round();
        assertThat(hits()).isGreaterThan(before);
        heal();
        assertThat(status(id)).as("連線被資料庫中斷").isEqualTo("WAITING");

        clock.advance(Duration.ofSeconds(1));
        advanceLoop.runOnce();
        assertThat(status(id)).as("恢復後自動走完").isEqualTo("COMPLETED");
        assertThat(currentNode(id)).isEqualTo("end_yes");
    }

    @ParameterizedTest
    @ValueSource(strings = {"42703", "22P02", "42501"})
    void nonTransientErrors_failTheEnrollment_andAreNotRetried(String state) throws Exception {
        String id = dueAtCondition();
        raise(state, "qa injected");

        advanceLoop.runOnce();

        assertThat(status(id)).as("SQLSTATE " + state).isEqualTo("FAILED");
        long after = hits();
        clock.advance(Duration.ofDays(1));
        advanceLoop.runOnce();
        assertThat(hits()).as("不再重試").isEqualTo(after);
        assertThat(jdbc.queryForObject(
                        "select count(*) from node_trace where enrollment_id = ? and exited_at is null",
                        Integer.class,
                        id))
                .as("軌跡要補完")
                .isZero();
    }

    @Test
    void advanceLogs_haveTheSqlState_butNotTheMessage(CapturedOutput output) throws Exception {
        String secret = "SECRET-" + uniq();
        String id = dueAtCondition();

        raise("57014", secret);
        advanceLoop.runOnce();
        heal();
        assertThat(status(id)).isEqualTo("WAITING");
        raise("22P02", secret);
        clock.advance(Duration.ofSeconds(1));
        advanceLoop.runOnce();
        heal();
        assertThat(status(id)).isEqualTo("FAILED");

        assertThat(output.getAll()).doesNotContain(secret).contains("57014").contains("22P02");
    }
}
