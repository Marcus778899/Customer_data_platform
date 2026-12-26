package com.cdp.field;

import java.time.Clock;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.SchedulingConfigurer;
import org.springframework.scheduling.config.ScheduledTaskRegistrar;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import com.cdp.common.IdGenerator;

/**
 * 自動登記（fields.md §2、docs/design/audience.md 做法 #5）：寫入端只把鍵丟進記憶體的有界集合（不碰資料庫、不丟例外），
 * 背景迴圈批次寫進字典。寫入字典失敗就放回集合下輪再試；關機前掉的，下次同鍵資料再補。
 */
@Component
public class FieldObserver implements SchedulingConfigurer {

    static final int PENDING_CAP = 2000;
    static final int BUFFER_CAPACITY = 10_000;
    static final int MAX_NAME = 100;
    private static final Pattern NAME = Pattern.compile("[a-z][a-z0-9_]*");
    private static final Logger log = LoggerFactory.getLogger(FieldObserver.class);

    /** 事件本身以 key 空字串表示，沒有型別。 */
    private record Seen(String eventName, String key) {}

    /** ConcurrentHashMap 不收 null：事件本身用 STRING 佔位，寫出時還原成 null。 */
    private final Map<Seen, DataType> buffer = new ConcurrentHashMap<>();

    private final FieldStore store;
    private final IdGenerator ids;
    private final Clock clock;
    private final FieldProperties properties;

    public FieldObserver(FieldStore store, IdGenerator ids, Clock clock, FieldProperties properties) {
        this.store = store;
        this.ids = ids;
        this.clock = clock;
        this.properties = properties;
    }

    @Override
    public void configureTasks(ScheduledTaskRegistrar registrar) {
        registrar.addFixedDelayTask(this::flush, properties.interval());
    }

    /** 在目前交易提交後才 {@link #observe}；沒有交易就直接觀察。 */
    public void observeAfterCommit(FieldScope scope, String eventName, Map<String, Object> values) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            observe(scope, eventName, values);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                observe(scope, eventName, values);
            }
        });
    }

    /** 記下一次寫入看到的鍵；PROFILE 的 eventName 傳 null。值為 null 的鍵不記（型別看第一個非 null 的值）。 */
    public void observe(FieldScope scope, String eventName, Map<String, Object> values) {
        try {
            String event = "";
            if (scope == FieldScope.EVENT) {
                if (!validName(eventName)) {
                    return;
                }
                event = eventName;
                add(new Seen(event, ""), DataType.STRING);
            }
            if (values == null) {
                return;
            }
            for (Map.Entry<String, Object> e : values.entrySet()) {
                if (e.getValue() != null && validName(e.getKey())) {
                    add(new Seen(event, e.getKey()), DataType.infer(e.getValue()));
                }
            }
        } catch (RuntimeException e) {
            // 登記失敗不可讓寫入失敗
            log.warn("field observe failed", e);
        }
    }

    /** 把累積的鍵寫進字典，回傳處理筆數；失敗時放回集合並回 0（測試可直接呼叫）。 */
    public synchronized int flush() {
        Map<Seen, DataType> batch = new LinkedHashMap<>();
        for (Seen seen : buffer.keySet()) {
            DataType type = buffer.remove(seen);
            if (type != null) {
                batch.put(seen, type);
            }
        }
        if (batch.isEmpty()) {
            return 0;
        }
        try {
            List<FieldStore.NewObservation> observations = new ArrayList<>(batch.size());
            batch.forEach((seen, type) -> {
                boolean eventItself = seen.key().isEmpty();
                observations.add(new FieldStore.NewObservation(
                        new Observation(seen.eventName(), seen.key(), eventItself ? null : type),
                        eventItself ? null : ids.newId()));
            });
            int dropped = store.register(observations, clock.instant(), PENDING_CAP);
            if (dropped > 0) {
                log.warn("field_pending_cap_reached cap={} dropped={}", PENDING_CAP, dropped);
            }
            return batch.size();
        } catch (RuntimeException e) {
            log.warn("field registration failed, will retry: {} keys", batch.size(), e);
            batch.forEach(this::add);
            return 0;
        }
    }

    private void add(Seen seen, DataType type) {
        if (buffer.size() >= BUFFER_CAPACITY && !buffer.containsKey(seen)) {
            return;
        }
        buffer.merge(seen, type, (a, b) -> a == b ? a : DataType.STRING);
    }

    private static boolean validName(String name) {
        return name != null && name.length() <= MAX_NAME && NAME.matcher(name).matches();
    }
}
