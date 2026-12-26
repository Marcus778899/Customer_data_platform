package com.cdp.acceptance.landingsenderguardfix;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 核心帳號不是超級使用者、但群組角色由它建立（PostgreSQL 16 起建立者自動成為帶 {@code ADMIN} 的成員）：
 * 兩支腳本對它同樣失敗且不改任何東西。一般送件帳號的維運由這個帳號執行（加 {@code pg_signal_backend} 以中斷連線）。
 */
class CreatorCoreAccountAcceptanceTest extends SenderGuardBase {

    @Override
    protected void prepareCore(JdbcTemplate admin) {
        core = "core_owner";
        coreLoginPassword = CORE_PASSWORD;
        database = "coredb";
        admin.execute("CREATE ROLE core_owner LOGIN CREATEROLE PASSWORD '" + CORE_PASSWORD + "'");
        admin.execute("GRANT pg_signal_backend TO core_owner");
        admin.execute("CREATE DATABASE coredb OWNER core_owner");
    }

    @Override
    protected String maintainer() {
        return "core_owner";
    }

    @BeforeEach
    void coreIsAdminMemberOfTheGroup() {
        assertThat(jdbc.queryForObject("select rolsuper from pg_roles where rolname = ?", Boolean.class, core))
                .isFalse();
        assertThat(jdbc.queryForObject(
                        "select bool_or(admin_option) from pg_auth_members"
                                + " where roleid = 'cdp_landing_sender'::regrole and member = (select oid from pg_roles where rolname = ?)",
                        Boolean.class,
                        core))
                .isTrue();
    }

    @Test
    void rotate_onCreator_byAdmin_isRefused() throws Exception {
        assertRefusedAndUntouched("sender-rotate.sql", OPS, core, coreLoginPassword);
    }

    @Test
    void rotate_onCreator_byCreatorItself_isRefused() throws Exception {
        assertRefusedAndUntouched("sender-rotate.sql", core, core, coreLoginPassword);
    }

    @Test
    void revoke_onCreator_byAdmin_isRefused() throws Exception {
        assertRefusedAndUntouched("sender-revoke.sql", OPS, core, coreLoginPassword);
    }

    @Test
    void revoke_onCreator_byCreatorItself_isRefused() throws Exception {
        assertRefusedAndUntouched("sender-revoke.sql", core, core, coreLoginPassword);
    }
}
