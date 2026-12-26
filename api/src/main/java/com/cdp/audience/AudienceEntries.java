package com.cdp.audience;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.engine.node.builtin.AudienceSourceNode;
import com.cdp.journey.DraftAudienceCounts;
import com.cdp.journey.JourneyDefinition;
import com.cdp.journey.JourneyDefinitionStore;
import com.cdp.journey.JourneyNodeDefinition;

/**
 * 旅程發佈、停止時對受眾入口的影響（journeys.md §4.2 第 1、5、6 條、§4.3）。寫入方法一律在呼叫端已鎖住旅程列的交易裡執行。
 */
@Service
public class AudienceEntries {

    static final String STOPPED_NOTE = "旅程已停止，等待的客戶不會進入。";
    static final String CHANGED_NOTE = "新版本改了這個入口的受眾，等待的客戶不會進入。";
    static final String REMOVED_NOTE = "新版本拿掉了這個入口，等待的客戶不會進入。";

    private final AudienceWatchStore watches;
    private final AudienceStore audiences;
    private final AudienceMembership membership;
    private final AudienceVersions versions;
    private final JourneyDefinitionStore definitions;
    private final AudienceEntryProperties properties;
    private final Clock clock;

    public AudienceEntries(
            AudienceWatchStore watches,
            AudienceStore audiences,
            AudienceMembership membership,
            AudienceVersions versions,
            JourneyDefinitionStore definitions,
            AudienceEntryProperties properties,
            Clock clock) {
        this.watches = watches;
        this.audiences = audiences;
        this.membership = membership;
        this.versions = versions;
        this.definitions = definitions;
        this.properties = properties;
        this.clock = clock;
    }

    /**
     * 新版本建立後同一交易呼叫：受眾與固定版本都沒變的入口延續；新的或改過的記下目前成員重新起算；拿掉的停止重算。
     *
     * @throws ApiException AUDIENCE_QUERY_TIMEOUT：呼叫端整個交易回滾，版本不建立
     * @throws MissingAudienceVersionException 缺固定版本：不改用最新
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void published(String journeyId, int version) {
        JourneyDefinition definition = definitions.find(journeyId, version).orElseThrow();
        Instant now = now();
        Map<String, AudienceWatchStore.Watch> existing = new LinkedHashMap<>();
        watches.lockWatches(journeyId).forEach(w -> existing.put(w.nodeId(), w));
        for (JourneyNodeDefinition node : definition.nodes()) {
            if (!"AudienceSourceNode".equals(node.type())) {
                continue;
            }
            String segmentId = (String) node.config().get("segment_id");
            Duration debounce = AudienceSourceNode.debounceOrDefault(node.config().get("debounce"));
            Map<String, Integer> pins = versions.closure(segmentId, definition.audienceVersions());
            AudienceWatchStore.Watch old = existing.remove(node.id());
            if (old != null && old.active() && old.segmentId().equals(segmentId) && old.audienceVersions().equals(pins)) {
                watches.continueWatch(journeyId, node.id(), version, debounce.toSeconds());
                continue;
            }
            if (old != null) {
                cancelHold(journeyId, node.id(), CHANGED_NOTE, now);
            }
            watches.restartWatch(
                    new AudienceWatchStore.Watch(
                            journeyId, node.id(), version, segmentId, pins, debounce.toSeconds(), true),
                    now.plus(properties.interval()));
            recordBaseline(journeyId, node.id(), segmentId, pins, now, debounce);
        }
        for (AudienceWatchStore.Watch removed : existing.values()) {
            if (removed.active()) {
                cancelHold(journeyId, removed.nodeId(), REMOVED_NOTE, now);
                watches.deactivate(journeyId, removed.nodeId());
            }
        }
    }

    /** 停止旅程：暫停取消、不再重算、尚未建立的不再建立。 */
    @Transactional(propagation = Propagation.MANDATORY)
    public void stopped(String journeyId) {
        Instant now = now();
        for (AudienceWatchStore.Watch watch : watches.lockWatches(journeyId)) {
            cancelHold(journeyId, watch.nodeId(), STOPPED_NOTE, now);
            watches.deactivate(journeyId, watch.nodeId());
        }
    }

    /**
     * 發佈這份草稿會取消的暫停（journeys.md §4.3）。
     *
     * @param submitted 送審中固定的版本；沒有送審中為 null（用最新版本）
     */
    public List<DraftAudienceCounts.CancelledHold> cancelledHolds(
            String journeyId, Map<String, Object> draft, Map<String, Integer> submitted) {
        Map<String, Integer> open = watches.openHoldCounts(journeyId);
        List<DraftAudienceCounts.CancelledHold> out = new ArrayList<>();
        open.forEach((nodeId, waiting) -> {
            if (!keeps(journeyId, nodeId, draft, submitted)) {
                out.add(new DraftAudienceCounts.CancelledHold(nodeId, waiting));
            }
        });
        return out;
    }

    private boolean keeps(
            String journeyId, String nodeId, Map<String, Object> draft, Map<String, Integer> submitted) {
        AudienceWatchStore.Watch watch = watches.findWatch(journeyId, nodeId).orElse(null);
        if (watch == null || !(draft.get("nodes") instanceof List<?> nodes)) {
            return false;
        }
        for (Object o : nodes) {
            if (o instanceof Map<?, ?> node
                    && nodeId.equals(node.get("id"))
                    && "AudienceSourceNode".equals(node.get("type"))
                    && node.get("config") instanceof Map<?, ?> config
                    && watch.segmentId().equals(config.get("segment_id"))) {
                Map<String, Integer> pins = submitted != null ? submitted : versions.pin(List.of(watch.segmentId()));
                // 受眾已刪除時 pins 沒有它：一定跟固定版本不同
                return pins.containsKey(watch.segmentId())
                        && watch.audienceVersions().equals(versions.closure(watch.segmentId(), pins));
            }
        }
        return false;
    }

    private void cancelHold(String journeyId, String nodeId, String note, Instant now) {
        watches.lockOpenHold(journeyId, nodeId).ifPresent(holdId -> watches.closeHold(
                holdId, EntryHoldStatus.CANCELLED, watches.countHeld(journeyId, nodeId), null, now, note));
    }

    /** 用重算的逾時（不佔試算的名額）；查完還原，逾時則整個交易回滾。 */
    private void recordBaseline(
            String journeyId,
            String nodeId,
            String segmentId,
            Map<String, Integer> pins,
            Instant now,
            Duration debounce) {
        String previous = audiences.statementTimeout();
        audiences.limitStatementTime(properties.timeout());
        try {
            watches.recordBaseline(
                    journeyId, nodeId, membership.pinnedMembers(segmentId, pins, now), now.plus(debounce));
        } catch (DataAccessException e) {
            if (AudienceQueries.canceled(e)) {
                throw new ApiException(ErrorCode.AUDIENCE_QUERY_TIMEOUT, "受眾人數計算時間過長，請稍後再試或簡化條件。");
            }
            throw e;
        }
        audiences.restoreStatementTimeout(previous);
    }

    /** PostgreSQL 只存到微秒。 */
    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
