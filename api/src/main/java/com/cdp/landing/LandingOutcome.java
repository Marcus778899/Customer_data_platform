package com.cdp.landing;

import java.util.List;

import com.cdp.common.web.FieldError;

/**
 * 吸收一列的結果，由 {@link LandingStore} 寫回該列（landing.md §3）。{@code errors} 為 null 表示該狀態不帶 errors
 * （APPLIED、DUPLICATE、PENDING）；REJECTED、CONFLICT 一律有清單（可為空）。
 */
public record LandingOutcome(
        LandingStatus status,
        LandingReason reason,
        List<FieldError> errors,
        String profileId,
        String eventId) {

    private static final String CONFLICT_MESSAGE = "識別碼分屬兩位以上客戶，未寫入";

    public static LandingOutcome applied(String profileId) {
        return new LandingOutcome(LandingStatus.APPLIED, null, null, profileId, null);
    }

    public static LandingOutcome appliedEvent(String profileId, String eventId) {
        return new LandingOutcome(LandingStatus.APPLIED, null, null, profileId, eventId);
    }

    /** 事件列：同一事件已存在；profileId 可為 null（先於認人判斷）。 */
    public static LandingOutcome duplicate(String eventId, String profileId) {
        return new LandingOutcome(LandingStatus.DUPLICATE, null, null, profileId, eventId);
    }

    public static LandingOutcome conflict() {
        return new LandingOutcome(
                LandingStatus.CONFLICT,
                LandingReason.IDENTIFIER_CONFLICT,
                List.of(new FieldError("identifiers", CONFLICT_MESSAGE)),
                null,
                null);
    }

    public static LandingOutcome rejected(List<FieldError> errors) {
        return new LandingOutcome(
                LandingStatus.REJECTED, LandingReason.VALIDATION_FAILED, List.copyOf(errors), null, null);
    }

    public static LandingOutcome profileNotFound() {
        return new LandingOutcome(
                LandingStatus.REJECTED, LandingReason.PROFILE_NOT_FOUND, List.of(), null, null);
    }

    public static LandingOutcome processingFailed() {
        return new LandingOutcome(
                LandingStatus.REJECTED, LandingReason.PROCESSING_FAILED, List.of(), null, null);
    }

    /** 事件列：繼續等客戶；不是終態，不寫回狀態。 */
    public static LandingOutcome pending() {
        return new LandingOutcome(LandingStatus.PENDING, null, null, null, null);
    }
}
