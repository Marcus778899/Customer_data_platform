package com.cdp.acceptance.useraudit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessException;

/** user-audit-api 驗收：spec 07 §12「V13」DDL 在真實 PostgreSQL 上的行為（含 CHECK 的 NULL 分支）。 */
class SchemaV13AcceptanceTest extends AuditBase {

    private static final String INSERT =
            "insert into app_user_audit (audit_id, at, action, user_id, actor_id, old_value, new_value)"
                    + " values (?, ?, ?, ?, ?, ?, ?)";

    private int insert(String action, String actor, String oldV, String newV) {
        String id = ("01" + java.util.UUID.randomUUID().toString().replace("-", "").toUpperCase()).substring(0, 26);
        return jdbc.update(INSERT, id, Timestamp.from(Instant.now()), action, "someuser", actor, oldV, newV);
    }

    private void rejected(String action, String oldV, String newV) {
        assertThatThrownBy(() -> insert(action, null, oldV, newV))
                .as("%s %s -> %s 應被 CHECK 擋下", action, oldV, newV)
                .isInstanceOf(DataAccessException.class);
    }

    @Test
    void migration_v13_applied_and_indexes_exist() {
        String ok = jdbc.queryForObject(
                "select success::text from flyway_schema_history where version = '13'", String.class);
        assertThat(ok).isEqualTo("true");
        List<String> idx =
                jdbc.queryForList("select indexname from pg_indexes where tablename = 'app_user_audit'", String.class);
        assertThat(idx).contains("app_user_audit_pkey", "ix_app_user_audit_recent", "ix_app_user_audit_user");
    }

    @Test
    void no_foreign_keys_and_deleting_users_keeps_audit_rows() throws Exception {
        Integer fks = jdbc.queryForObject(
                "select count(*) from information_schema.table_constraints"
                        + " where table_name = 'app_user_audit' and constraint_type = 'FOREIGN KEY'",
                Integer.class);
        assertThat(fks).isZero();
        // 指向不存在帳號的紀錄也能寫（actor_id 可 null）
        assertThat(insert("USER_CREATED", null, null, "VIEWER")).isEqualTo(1);
    }

    @Test
    void valid_rows_are_accepted() {
        assertThat(insert("USER_CREATED", "x", null, "ADMIN")).isEqualTo(1);
        assertThat(insert("ROLE_CHANGED", null, "VIEWER", "EDITOR")).isEqualTo(1);
        assertThat(insert("STATUS_CHANGED", "x", "ACTIVE", "DISABLED")).isEqualTo(1);
        assertThat(insert("STATUS_CHANGED", "x", "DISABLED", "ACTIVE")).isEqualTo(1);
        assertThat(insert("PASSWORD_RESET", "x", null, null)).isEqualTo(1);
    }

    @Test
    void check_rejects_unknown_action_and_inconsistent_values() {
        rejected("BOGUS", null, null);
        // USER_CREATED：前值 null、後值為角色
        rejected("USER_CREATED", "VIEWER", "EDITOR");
        rejected("USER_CREATED", null, null); // NULL 分支
        rejected("USER_CREATED", null, "SUPERUSER");
        rejected("USER_CREATED", null, "ACTIVE");
        // ROLE_CHANGED：皆為角色且不同
        rejected("ROLE_CHANGED", "VIEWER", "VIEWER");
        rejected("ROLE_CHANGED", null, "EDITOR"); // NULL 分支
        rejected("ROLE_CHANGED", "VIEWER", null); // NULL 分支
        rejected("ROLE_CHANGED", null, null); // NULL 分支
        rejected("ROLE_CHANGED", "VIEWER", "ACTIVE");
        rejected("ROLE_CHANGED", "SUPERUSER", "EDITOR");
        // STATUS_CHANGED：皆為狀態且不同
        rejected("STATUS_CHANGED", "ACTIVE", "ACTIVE");
        rejected("STATUS_CHANGED", null, "ACTIVE"); // NULL 分支
        rejected("STATUS_CHANGED", "ACTIVE", null); // NULL 分支
        rejected("STATUS_CHANGED", null, null); // NULL 分支
        rejected("STATUS_CHANGED", "ACTIVE", "ADMIN");
        rejected("STATUS_CHANGED", "FOO", "DISABLED");
        // PASSWORD_RESET：皆 null
        rejected("PASSWORD_RESET", "x", null);
        rejected("PASSWORD_RESET", null, "x");
    }

    @Test
    void required_columns_are_not_null() {
        assertThatThrownBy(() -> jdbc.update(
                        INSERT, "01AAAAAAAAAAAAAAAAAAAAAAAA", Timestamp.from(Instant.now()), "USER_CREATED", null, null, null,
                        "VIEWER"))
                .isInstanceOf(DataAccessException.class);
        assertThatThrownBy(() -> jdbc.update(
                        INSERT, "01AAAAAAAAAAAAAAAAAAAAAAAB", null, "USER_CREATED", "u", null, null, "VIEWER"))
                .isInstanceOf(DataAccessException.class);
    }

    @Test
    void audit_id_is_primary_key_and_seq_is_generated() {
        String id = "01BBBBBBBBBBBBBBBBBBBBBBBB";
        jdbc.update(INSERT, id, Timestamp.from(Instant.now()), "PASSWORD_RESET", "u", null, null, null);
        assertThatThrownBy(() ->
                        jdbc.update(INSERT, id, Timestamp.from(Instant.now()), "PASSWORD_RESET", "u", null, null, null))
                .isInstanceOf(DataAccessException.class);
        assertThatThrownBy(() -> jdbc.update("update app_user_audit set seq = 1 where audit_id = ?", id))
                .as("GENERATED ALWAYS")
                .isInstanceOf(DataAccessException.class);
        Long seq = jdbc.queryForObject("select seq from app_user_audit where audit_id = ?", Long.class, id);
        assertThat(seq).isPositive();
    }
}
