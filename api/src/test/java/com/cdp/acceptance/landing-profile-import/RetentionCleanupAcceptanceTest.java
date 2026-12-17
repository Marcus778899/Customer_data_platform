package com.cdp.acceptance.landingprofileimport;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/**
 * 契約 §6：APPLIED／DUPLICATE 超過 CDP_LANDING_RETENTION（D-096：7 天）、REJECTED／CONFLICT 超過
 * CDP_LANDING_FAILED_RETENTION（30 天）才刪；PENDING 不刪。這裡不覆寫保留期，用預設值，各列離邊界一天以上。
 */
class RetentionCleanupAcceptanceTest extends LandingBase {

    private long insertTerminalProfileRow(String sender, String status, String reason, String profileId, int daysAgo) {
        return jdbc.queryForObject(
                "insert into landing.profile_upsert (batch_id, source_id, identifiers, status, reason, profile_id, processed_at,"
                        + " submitted_at) values ('old', ?, '[]'::jsonb, ?, ?, ?, now() - make_interval(days => ?),"
                        + " now() - make_interval(days => ?)) returning seq",
                Long.class,
                sender,
                status,
                reason,
                profileId,
                daysAgo,
                daysAgo);
    }

    private long insertTerminalEventRow(String sender, String status, String reason, int daysAgo) {
        boolean ok = !"REJECTED".equals(status) && !"CONFLICT".equals(status);
        return jdbc.queryForObject(
                "insert into landing.event_import (batch_id, source_id, external_key, name, occurred_at, identifiers, status,"
                        + " reason, profile_id, event_id, processed_at, submitted_at) values ('old', ?, ?, 'e', now(), '[]'::jsonb,"
                        + " ?, ?, ?, ?, now() - make_interval(days => ?), now() - make_interval(days => ?)) returning seq",
                Long.class,
                sender,
                "k-" + uniq(),
                status,
                reason,
                ok && "APPLIED".equals(status) ? "01PROFILE0000000000000000" : null,
                ok ? "01EVENT00000000000000000" + "0" : null,
                daysAgo,
                daysAgo);
    }

    private boolean profileRowExists(long seq) {
        return jdbc.queryForObject("select count(*) from landing.profile_upsert where seq = ?", Integer.class, seq) > 0;
    }

    private boolean eventRowExists(long seq) {
        return jdbc.queryForObject("select count(*) from landing.event_import where seq = ?", Integer.class, seq) > 0;
    }

    @Test
    void expiredRows_areDeleted_byRetention_andOthersKept() throws Exception {
        String sender = createSender();
        String pid = "01PROFILE0000000000000000";
        long appliedOld = insertTerminalProfileRow(sender, "APPLIED", null, pid, 8);
        long appliedFresh = insertTerminalProfileRow(sender, "APPLIED", null, pid, 6);
        long rejectedMid = insertTerminalProfileRow(sender, "REJECTED", "VALIDATION_FAILED", null, 8); // 失敗列留 30 天
        long rejectedOld = insertTerminalProfileRow(sender, "REJECTED", "VALIDATION_FAILED", null, 31);
        long conflictMid = insertTerminalProfileRow(sender, "CONFLICT", "IDENTIFIER_CONFLICT", null, 29);
        long conflictOld = insertTerminalProfileRow(sender, "CONFLICT", "IDENTIFIER_CONFLICT", null, 31);
        long evApplied = insertTerminalEventRow(sender, "APPLIED", null, 8);
        long evDuplicate = insertTerminalEventRow(sender, "DUPLICATE", null, 8);
        long evRejectedMid = insertTerminalEventRow(sender, "REJECTED", "PROFILE_NOT_FOUND", 8);
        long evRejectedOld = insertTerminalEventRow(sender, "REJECTED", "PROFILE_NOT_FOUND", 31);

        await(
                "expired rows deleted",
                () ->
                        !profileRowExists(appliedOld)
                                        && !profileRowExists(rejectedOld)
                                        && !profileRowExists(conflictOld)
                                        && !eventRowExists(evApplied)
                                        && !eventRowExists(evDuplicate)
                                        && !eventRowExists(evRejectedOld)
                                ? Boolean.TRUE
                                : null);

        assertThat(profileRowExists(appliedFresh)).isTrue();
        assertThat(profileRowExists(rejectedMid)).isTrue();
        assertThat(profileRowExists(conflictMid)).isTrue();
        assertThat(eventRowExists(evRejectedMid)).isTrue();
    }

    @Test
    void expiredRows_disappearFromSenderViews() throws Exception {
        String sender = createSender();
        long expired = insertTerminalProfileRow(sender, "APPLIED", null, "01PROFILE0000000000000000", 9);
        try (var c = connect(sender);
                var ps = c.prepareStatement("select count(*) from landing.profile_upsert_result where seq = ?")) {
            ps.setLong(1, expired);
            await("expired deleted", () -> !profileRowExists(expired) ? Boolean.TRUE : null);
            try (var rs = ps.executeQuery()) {
                rs.next();
                assertThat(rs.getLong(1)).isZero();
            }
        }
    }
}
