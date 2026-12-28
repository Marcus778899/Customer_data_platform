package com.cdp.engine.runtime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.sql.SQLException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.delivery.LoopProperties;
import com.cdp.engine.StateStore;
import com.cdp.engine.model.EnrollmentState;
import com.cdp.engine.model.EnrollmentStatus;
import com.cdp.engine.model.WakeCondition;
import com.cdp.ingest.DispatchProperties;

@ExtendWith(OutputCaptureExtension.class)
class AdvanceLoopTest {

    private static final Instant T0 = Instant.parse("2026-12-28T00:00:00Z");

    private Instant now = T0;
    private final Clock clock = new Clock() {
        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    };

    /** 到期中的列：id → wakeAt；推進成功就移除。 */
    private final Map<String, Instant> waiting = new LinkedHashMap<>();

    private final Set<String> broken = new HashSet<>();
    private final List<String> attempted = new ArrayList<>();
    private final StateStore store = mock(StateStore.class);
    private final EnrollmentAdvancer advancer = mock(EnrollmentAdvancer.class);

    private AdvanceLoop loop(int batch, Duration maxDrain) {
        when(store.lockDue(any(), anyInt())).thenAnswer(i -> due(Set.of()));
        when(store.lockDueExcluding(any(), anyInt(), anyCollection())).thenAnswer(i -> {
            Collection<StateStore.WaitKey> excluded = i.getArgument(2);
            return due(new HashSet<>(excluded));
        });
        when(store.lockDueWait(any(), any())).thenAnswer(i -> {
            StateStore.WaitKey key = i.getArgument(0);
            return key.wakeAt().equals(waiting.get(key.enrollmentId()))
                    ? Optional.of(state(key.enrollmentId(), key.wakeAt()))
                    : Optional.empty();
        });
        when(advancer.advance(any(), any())).thenAnswer(i -> {
            EnrollmentState s = i.getArgument(0);
            attempted.add(s.enrollmentId());
            if (broken.contains(s.enrollmentId())) {
                throw new QueryTimeoutException("secret-value", new SQLException("secret-value", "57014"));
            }
            waiting.remove(s.enrollmentId());
            return s;
        });
        return new AdvanceLoop(
                store,
                advancer,
                new EngineProperties(Duration.ofSeconds(1), batch),
                new DispatchProperties(3, Duration.ofMinutes(1), Duration.ofMinutes(4)),
                new LoopProperties(maxDrain),
                new TransactionTemplate(mock(PlatformTransactionManager.class)),
                clock);
    }

    private AdvanceLoop loop() {
        return loop(100, Duration.ofSeconds(10));
    }

    private List<EnrollmentState> due(Set<StateStore.WaitKey> excluded) {
        return waiting.entrySet().stream()
                .filter(e -> !excluded.contains(new StateStore.WaitKey(e.getKey(), e.getValue())))
                .limit(1)
                .map(e -> state(e.getKey(), e.getValue()))
                .toList();
    }

    private static EnrollmentState state(String id, Instant wakeAt) {
        return new EnrollmentState(
                id, "j1", 1, "p1", EnrollmentStatus.WAITING, "n1", new WakeCondition.Timer(wakeAt), null, null,
                Map.of(), List.of(), T0, T0, null, null);
    }

    private void add(boolean fails, String... ids) {
        for (String id : ids) {
            waiting.put(id, T0);
            if (fails) {
                broken.add(id);
            }
        }
    }

    @Test
    void failedOnes_backOff_andRetryComesLast_stoppingAtTheFirstFailure() {
        AdvanceLoop loop = loop(2, Duration.ofSeconds(10));
        add(true, "bad1", "bad2");
        add(false, "ok1");

        assertThat(loop.runOnce()).isEqualTo(2);
        assertThat(attempted).containsExactly("bad1", "bad2"); // 本輪剛失敗的不再試
        attempted.clear();
        loop.runOnce();
        assertThat(attempted).containsExactly("ok1"); // 退避中

        now = T0.plus(Duration.ofMinutes(1));
        add(false, "ok2");
        attempted.clear();
        loop.runOnce();
        assertThat(attempted).containsExactly("ok2", "bad1");

        broken.clear();
        now = T0.plus(Duration.ofHours(1));
        attempted.clear();
        loop.runOnce();
        assertThat(attempted).containsExactlyInAnyOrder("bad1", "bad2");
        assertThat(waiting).isEmpty();
    }

    @Test
    void aNewWait_isNotHeldByTheOldBackoff() {
        AdvanceLoop loop = loop();
        add(true, "a");
        loop.runOnce();

        broken.clear();
        waiting.put("a", T0.minusSeconds(1)); // 事件喚醒後換了一次等待
        assertThat(loop.runOnce()).isEqualTo(1);
        assertThat(waiting).isEmpty();
    }

    @Test
    void leftTheWait_isForgotten_butALockedOneIsKept() {
        AdvanceLoop loop = loop();
        add(true, "a");
        loop.runOnce();
        attempted.clear();
        StateStore.WaitKey key = new StateStore.WaitKey("a", T0);

        waiting.remove("a");
        when(store.isWaiting(key)).thenReturn(true); // 鎖不到但還在等：留著
        now = T0.plus(Duration.ofHours(1));
        loop.runOnce();
        loop.runOnce();
        when(store.isWaiting(key)).thenReturn(false); // 已離開：丟掉
        loop.runOnce();
        loop.runOnce();

        assertThat(attempted).isEmpty();
        verify(store, times(3)).isWaiting(key);
    }

    @Test
    void keepsFailing_isLoggedOnceAtMaxAttempts_withoutTheMessage(CapturedOutput output) {
        AdvanceLoop loop = loop();
        add(true, "a");

        for (int i = 0; i < 6; i++) {
            loop.runOnce();
            now = now.plus(Duration.ofMinutes(4));
        }

        assertThat(attempted).hasSize(6);
        assertThat(output.getAll().split("advance keeps failing enrollment_id=a attempts=3", -1)).hasSize(2);
        assertThat(output.getAll()).contains("SQLSTATE 57014").doesNotContain("secret-value");
    }

    @Test
    void overTheTimeLimit_stillDoesOneFreshAndOneRetry() {
        AdvanceLoop loop = loop(100, Duration.ofNanos(1));
        add(true, "bad");
        loop.tick();
        add(false, "ok1", "ok2");
        broken.clear();
        now = T0.plus(Duration.ofMinutes(1));
        attempted.clear();

        loop.tick();

        assertThat(attempted).containsExactly("ok1", "bad");
    }

    @Test
    void tickSurvivesADatabaseError_andLogsNoMessage(CapturedOutput output) {
        AdvanceLoop loop = loop();
        when(store.lockDue(any(), anyInt()))
                .thenThrow(new QueryTimeoutException("secret-value", new SQLException("secret-value", "08006")));

        loop.tick();

        assertThat(output.getAll())
                .contains("advance loop failed error=QueryTimeoutException SQLSTATE 08006")
                .doesNotContain("secret-value");
    }
}
