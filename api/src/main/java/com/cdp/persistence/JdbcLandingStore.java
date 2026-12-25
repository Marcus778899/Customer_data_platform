package com.cdp.persistence;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import com.cdp.landing.LandingOutcome;
import com.cdp.landing.LandingStore;

import tools.jackson.databind.json.JsonMapper;

/** 收件區（schema landing，V12）的存取。取件鎖與狀態回寫都在呼叫端的交易內；SQL 全部參數化。 */
@Repository
public class JdbcLandingStore implements LandingStore {

    private static final String PENDING_DUE =
            " where status = 'PENDING' and (next_attempt_at is null or next_attempt_at <= :now)";

    private final JdbcClient jdbc;
    private final JsonMapper json;

    public JdbcLandingStore(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    @Override
    public Optional<ProfileUpsertRow> lockNextProfileRow(Instant now) {
        return jdbc.sql(
                        "select seq, batch_id, source_id, submitted_at, identifiers::text as identifiers,"
                                + " attributes::text as attributes, attempts from landing.profile_upsert"
                                + PENDING_DUE
                                + " order by seq limit 1 for update skip locked")
                .param("now", ts(now))
                .query(JdbcLandingStore::profileRow)
                .optional();
    }

    @Override
    public Optional<EventImportRow> lockNextEventRow(Instant now) {
        return jdbc.sql(
                        "select seq, batch_id, source_id, submitted_at, external_key, name, occurred_at,"
                                + " identifiers::text as identifiers, properties::text as properties,"
                                + " backfill, attempts from landing.event_import"
                                + PENDING_DUE
                                + " order by backfill, seq limit 1 for update skip locked")
                .param("now", ts(now))
                .query(JdbcLandingStore::eventRow)
                .optional();
    }

    @Override
    public void completeProfile(long seq, LandingOutcome outcome, Instant now) {
        jdbc.sql(
                        "update landing.profile_upsert set status = :status, reason = :reason,"
                                + " errors = cast(:errors as jsonb), profile_id = :profileId,"
                                + " next_attempt_at = null, processed_at = :now"
                                + " where seq = :seq and status = 'PENDING'")
                .param("status", outcome.status().name())
                .param("reason", reason(outcome))
                .param("errors", errors(outcome))
                .param("profileId", outcome.profileId())
                .param("now", ts(now))
                .param("seq", seq)
                .update();
    }

    @Override
    public void completeEvent(long seq, LandingOutcome outcome, Instant now) {
        jdbc.sql(
                        "update landing.event_import set status = :status, reason = :reason,"
                                + " errors = cast(:errors as jsonb), profile_id = :profileId,"
                                + " event_id = :eventId, next_attempt_at = null, processed_at = :now"
                                + " where seq = :seq and status = 'PENDING'")
                .param("status", outcome.status().name())
                .param("reason", reason(outcome))
                .param("errors", errors(outcome))
                .param("profileId", outcome.profileId())
                .param("eventId", outcome.eventId())
                .param("now", ts(now))
                .param("seq", seq)
                .update();
    }

    @Override
    public void deferEvent(long seq, Instant next) {
        jdbc.sql(
                        "update landing.event_import set attempts = attempts + 1, failures = 0,"
                                + " next_attempt_at = :next where seq = :seq and status = 'PENDING'")
                .param("next", ts(next))
                .param("seq", seq)
                .update();
    }

    @Override
    public int recordProfileFailure(long seq, Instant next) {
        return failure("landing.profile_upsert", "attempts", seq, next);
    }

    @Override
    public int recordEventFailure(long seq, Instant next) {
        return failure("landing.event_import", "failures", seq, next);
    }

    /** {@code returned}（程式內常數）是回傳並用來和上限比的欄位：客戶列 attempts、事件列 failures。 */
    private int failure(String table, String returned, long seq, Instant next) {
        return jdbc.sql(
                        "update "
                                + table
                                + " set attempts = attempts + 1,"
                                + ("failures".equals(returned) ? " failures = failures + 1," : "")
                                + " next_attempt_at = :next"
                                + " where seq = :seq and status = 'PENDING' returning "
                                + returned)
                .param("next", ts(next))
                .param("seq", seq)
                .query(Integer.class)
                .single();
    }

    @Override
    public int deleteExpired(Instant doneBefore, Instant failedBefore, int limit) {
        return expire("landing.profile_upsert", doneBefore, failedBefore, limit)
                + expire("landing.event_import", doneBefore, failedBefore, limit);
    }

    private int expire(String table, Instant doneBefore, Instant failedBefore, int limit) {
        return jdbc.sql(
                        "delete from "
                                + table
                                + " where seq in (select seq from "
                                + table
                                + " where status <> 'PENDING' and processed_at <"
                                + " case when status in ('APPLIED', 'DUPLICATE') then :done else :failed end"
                                + " order by processed_at limit :limit)")
                .param("done", ts(doneBefore))
                .param("failed", ts(failedBefore))
                .param("limit", limit)
                .update();
    }

    private static String reason(LandingOutcome outcome) {
        return outcome.reason() == null ? null : outcome.reason().name();
    }

    private String errors(LandingOutcome outcome) {
        return outcome.errors() == null ? null : json.writeValueAsString(outcome.errors());
    }

    private static ProfileUpsertRow profileRow(ResultSet rs, int n) throws SQLException {
        return new ProfileUpsertRow(
                rs.getLong("seq"),
                rs.getString("batch_id"),
                rs.getString("source_id"),
                instant(rs, "submitted_at"),
                rs.getString("identifiers"),
                rs.getString("attributes"),
                rs.getInt("attempts"));
    }

    private static EventImportRow eventRow(ResultSet rs, int n) throws SQLException {
        return new EventImportRow(
                rs.getLong("seq"),
                rs.getString("batch_id"),
                rs.getString("source_id"),
                instant(rs, "submitted_at"),
                rs.getString("external_key"),
                rs.getString("name"),
                instant(rs, "occurred_at"),
                rs.getString("identifiers"),
                rs.getString("properties"),
                rs.getBoolean("backfill"),
                rs.getInt("attempts"));
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }

    private static OffsetDateTime ts(Instant instant) {
        return instant == null ? null : OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }
}
