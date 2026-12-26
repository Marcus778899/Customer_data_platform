package com.cdp.engine.node.builtin;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.springframework.stereotype.Component;

import com.cdp.engine.node.DataRequirements;
import com.cdp.engine.node.JourneyNode;
import com.cdp.engine.node.NodeConfig;
import com.cdp.engine.node.NodeContext;
import com.cdp.engine.node.NodeResult;
import com.cdp.engine.node.ValidationResult;
import com.cdp.journey.JourneyDefinition;

/** 進入受眾就觸發的入口（journeys.md §4.2）。誰進入由背景迴圈判斷，這裡只記下是哪個受眾、哪個版本。 */
@Component
public final class AudienceSourceNode implements JourneyNode {

    @Override
    public String type() {
        return "AudienceSourceNode";
    }

    @Override
    public DataRequirements requirements(NodeConfig config) {
        return DataRequirements.NONE;
    }

    @Override
    public NodeResult execute(NodeContext context) {
        String segmentId = context.config().get("segment_id", String.class);
        Integer version = context.audienceVersions().get(segmentId);
        if (version == null) {
            // 推進迴圈把它當節點錯誤：旅程進度轉 FAILED，不改用最新版本
            throw new IllegalStateException("no pinned version for audience " + segmentId);
        }
        return NodeResult.advance(
                "next",
                List.of(),
                "客戶進入受眾（版本 " + version + "），建立 Enrollment。",
                Map.of("segment_id", segmentId, "segment_version", version));
    }

    @Override
    public ValidationResult validate(NodeConfig config, JourneyDefinition journey) {
        List<String> errors = new ArrayList<>();
        Map<String, Object> values = config.values() == null ? Map.of() : config.values();
        if (!(values.get("segment_id") instanceof String id) || id.isBlank()) {
            errors.add("AudienceSourceNode.config.segment_id 必填");
        }
        if (values.get("mode") != null && !"ON_ENTER".equals(values.get("mode"))) {
            errors.add("AudienceSourceNode.config.mode 只支援 ON_ENTER");
        }
        if (values.get("debounce") != null && debounce(values.get("debounce")) == null) {
            errors.add("AudienceSourceNode.config.debounce 須為 1 小時到 365 天（例如 PT12H、P1D）");
        }
        if (journey.settings() != null
                && journey.settings().get("reentry") instanceof Map<?, ?> reentry
                && reentry.get("mode") instanceof String mode
                && mode.contains("DEDUP_KEY")) {
            errors.add("有 AudienceSourceNode 的旅程不能用 " + mode + " 的重入模式");
        }
        return new ValidationResult(List.copyOf(errors));
    }

    /** {@code P<n>D}／{@code PT<n>H}、1 小時到 365 天；不合回 null。 */
    public static Duration debounce(Object value) {
        // 節點不可有欄位（ArchitectureTest），樣式在這裡編譯
        Matcher m = value instanceof String s
                ? Pattern.compile("P([0-9]{1,6})D|PT([0-9]{1,6})H").matcher(s)
                : null;
        if (m == null || !m.matches()) {
            return null;
        }
        long hours = m.group(1) != null ? Long.parseLong(m.group(1)) * 24 : Long.parseLong(m.group(2));
        return hours >= 1 && hours <= 365 * 24 ? Duration.ofHours(hours) : null;
    }

    /** 已驗證過的定義用：省略 = P1D。 */
    public static Duration debounceOrDefault(Object value) {
        Duration parsed = debounce(value);
        return parsed != null ? parsed : Duration.ofDays(1);
    }
}
