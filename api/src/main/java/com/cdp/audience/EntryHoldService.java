package com.cdp.audience;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.common.web.FieldError;
import com.cdp.query.PageCursor;

import tools.jackson.databind.JsonNode;

/** journeys.md §4.3：暫停清單、放行、略過。角色由 SecurityConfig 把關（只有 ADMIN）。 */
@Service
public class EntryHoldService {

    private static final int DEFAULT_LIMIT = 20;
    private static final int MAX_LIMIT = 100;
    private static final int MAX_NOTE = 200;

    private final AudienceWatchStore watches;
    private final Clock clock;

    public EntryHoldService(AudienceWatchStore watches, Clock clock) {
        this.watches = watches;
        this.clock = clock;
    }

    public EntryHoldPage list(String status, String journeyId, String cursor, Integer limit) {
        Set<EntryHoldStatus> statuses = parseStatuses(status);
        if (journeyId != null && journeyId.indexOf((char) 0) >= 0) {
            throw invalid("journey_id", "不可含 NUL 字元");
        }
        int size = DEFAULT_LIMIT;
        if (limit != null) {
            if (limit < 1 || limit > MAX_LIMIT) {
                throw invalid("limit", "須介於 1 到 100");
            }
            size = limit;
        }
        PageCursor after = cursor == null ? null : PageCursor.decode(cursor);
        List<EntryHold> rows = watches.listHolds(statuses, journeyId, after, size + 1);
        String next = null;
        if (rows.size() > size) {
            rows = new ArrayList<>(rows.subList(0, size));
            EntryHold last = rows.get(size - 1);
            next = new PageCursor(last.heldAt(), last.holdId()).encode();
        }
        return new EntryHoldPage(rows, next, watches.countOpenHolds());
    }

    public EntryHold get(String holdId) {
        if (holdId.indexOf((char) 0) >= 0) {
            throw notFound();
        }
        return watches.findHold(holdId).orElseThrow(EntryHoldService::notFound);
    }

    @Transactional
    public EntryHold release(String holdId, JsonNode body, String userId) {
        return resolve(holdId, body, userId, EntryHoldStatus.RELEASED);
    }

    @Transactional
    public EntryHold skip(String holdId, JsonNode body, String userId) {
        return resolve(holdId, body, userId, EntryHoldStatus.SKIPPED);
    }

    /** 先鎖入口再讀暫停：與重算、停止、核准排隊，看到的人數就是要處理的人。 */
    private EntryHold resolve(String holdId, JsonNode body, String userId, EntryHoldStatus action) {
        long seen = waitingCount(body);
        String note = note(body);
        EntryHold hold = get(holdId);
        AudienceWatchStore.Watch watch =
                watches.lockWatch(hold.journeyId(), hold.nodeId()).orElseThrow(EntryHoldService::notFound);
        // 上鎖後重讀：別人可能剛處理完
        String open = watches.lockOpenHold(hold.journeyId(), hold.nodeId()).orElse(null);
        if (!holdId.equals(open)) {
            throw new ApiException(ErrorCode.ENTRY_HOLD_CLOSED, "這筆暫停已經處理過，請重新載入。");
        }
        int waiting = watches.countHeld(hold.journeyId(), hold.nodeId());
        if (waiting > seen) {
            throw new ApiException(ErrorCode.ENTRY_HOLD_CHANGED, "等待的人數增加了，請重新載入後再決定。");
        }
        Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
        Instant suppressUntil = now.plusSeconds(watch.debounceSeconds());
        if (action == EntryHoldStatus.RELEASED) {
            watches.releaseHeld(hold.journeyId(), hold.nodeId(), now, suppressUntil);
        } else {
            watches.skipHeld(hold.journeyId(), hold.nodeId(), suppressUntil);
        }
        watches.closeHold(holdId, action, waiting, userId, now, note);
        return get(holdId);
    }

    private static long waitingCount(JsonNode body) {
        JsonNode value = body == null ? null : body.get("waiting_count");
        if (value == null || !value.isIntegralNumber() || !value.canConvertToLong() || value.asLong() < 0) {
            throw invalid("waiting_count", "必填，須為 0 以上的整數");
        }
        return value.asLong();
    }

    private static String note(JsonNode body) {
        JsonNode value = body.get("note");
        if (value == null || value.isNull()) {
            return null;
        }
        if (!value.isString()) {
            throw invalid("note", "須為字串");
        }
        String note = value.asString();
        if (note.length() > MAX_NOTE) {
            throw invalid("note", "不可超過 " + MAX_NOTE + " 字");
        }
        if (note.indexOf((char) 0) >= 0) {
            throw invalid("note", "不可含 NUL 字元");
        }
        return note.isBlank() ? null : note;
    }

    private static Set<EntryHoldStatus> parseStatuses(String status) {
        if (status == null || status.isBlank()) {
            return EnumSet.of(EntryHoldStatus.OPEN);
        }
        Set<EntryHoldStatus> out = EnumSet.noneOf(EntryHoldStatus.class);
        for (String part : status.split(",", -1)) {
            try {
                out.add(EntryHoldStatus.valueOf(part.strip()));
            } catch (IllegalArgumentException e) {
                throw invalid("status", "不是有效的暫停狀態");
            }
        }
        return out;
    }

    private static ApiException notFound() {
        return new ApiException(ErrorCode.ENTRY_HOLD_NOT_FOUND, "找不到這筆暫停紀錄。");
    }

    private static ApiException invalid(String field, String message) {
        return new ApiException(
                ErrorCode.VALIDATION_FAILED, "請求參數不正確。", List.of(new FieldError(field, message)));
    }
}
