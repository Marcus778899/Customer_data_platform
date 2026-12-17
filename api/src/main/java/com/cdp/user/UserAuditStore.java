package com.cdp.user;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import com.cdp.journey.UserRef;
import com.cdp.query.PageCursor;

/** app_user_audit 的 JDBC 存取：只 INSERT 與查詢；名稱 LEFT JOIN app_user，查無時以 ID 代替。 */
@Repository
public class UserAuditStore {

    private static final String SELECT =
            "select a.audit_id, a.at, a.action, a.user_id, un.display_name as user_name,"
                    + " a.actor_id, an.display_name as actor_name, a.old_value, a.new_value"
                    + " from app_user_audit a"
                    + " left join app_user un on un.user_id = a.user_id"
                    + " left join app_user an on an.user_id = a.actor_id";

    private final JdbcClient jdbc;

    public UserAuditStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** 必須在帳號變更的同一交易內呼叫。 */
    public void insert(UserAuditRecord r) {
        jdbc.sql("insert into app_user_audit (audit_id, at, action, user_id, actor_id, old_value, new_value)"
                        + " values (:id, :at, :action, :user, :actor, :old, :new)")
                .param("id", r.auditId())
                .param("at", OffsetDateTime.ofInstant(r.at(), ZoneOffset.UTC))
                .param("action", r.action().name())
                .param("user", r.userId())
                .param("actor", r.actorId())
                .param("old", r.oldValue())
                .param("new", r.newValue())
                .update();
    }

    /** 依 at、seq 由新到舊；userId／actorId 為 null 表示不篩選。 */
    public List<UserAuditEntry> list(String userId, String actorId, PageCursor after, int limit) {
        StringBuilder where = new StringBuilder(" where true");
        if (userId != null) {
            where.append(" and a.user_id = :user");
        }
        if (actorId != null) {
            where.append(" and a.actor_id = :actor");
        }
        if (after != null) {
            where.append(" and (a.at, a.seq) < (:at, (select c.seq from app_user_audit c where c.audit_id = :cursorId))");
        }
        JdbcClient.StatementSpec spec =
                jdbc.sql(SELECT + where + " order by a.at desc, a.seq desc limit :limit").param("limit", limit);
        if (userId != null) {
            spec = spec.param("user", userId);
        }
        if (actorId != null) {
            spec = spec.param("actor", actorId);
        }
        if (after != null) {
            spec = spec.param("at", OffsetDateTime.ofInstant(after.at(), ZoneOffset.UTC)).param("cursorId", after.id());
        }
        return spec.query((rs, n) -> map(rs)).list();
    }

    private static UserAuditEntry map(ResultSet rs) throws SQLException {
        String actorId = rs.getString("actor_id");
        return new UserAuditEntry(
                rs.getString("audit_id"),
                rs.getObject("at", OffsetDateTime.class).toInstant(),
                UserAuditAction.valueOf(rs.getString("action")),
                ref(rs.getString("user_id"), rs.getString("user_name")),
                actorId == null ? null : ref(actorId, rs.getString("actor_name")),
                rs.getString("old_value"),
                rs.getString("new_value"));
    }

    private static UserRef ref(String id, String name) {
        return new UserRef(id, name == null ? id : name);
    }
}
