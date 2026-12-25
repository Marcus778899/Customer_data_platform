package com.cdp.acceptance.landingsenderguardfix;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

/** 核心帳號是超級使用者（官方映像的 {@code POSTGRES_USER}）：兩支腳本對它都失敗且不改任何東西。 */
class SuperuserCoreAccountAcceptanceTest extends SenderGuardBase {

    @Override
    protected void prepareCore(JdbcTemplate admin) {
        core = pg.getUsername();
        coreLoginPassword = pg.getPassword();
        database = pg.getDatabaseName();
    }

    @Override
    protected String maintainer() {
        return OPS;
    }

    @BeforeEach
    void coreIsSuperuser_andNotGrantedTheGroup() {
        assertThat(jdbc.queryForObject("select rolsuper from pg_roles where rolname = ?", Boolean.class, core))
                .isTrue();
        assertThat(jdbc.queryForObject(
                        "select count(*) from pg_auth_members where roleid = 'cdp_landing_sender'::regrole"
                                + " and member = (select oid from pg_roles where rolname = ?)",
                        Integer.class,
                        core))
                .isZero();
    }

    @Test
    void rotate_onCore_byAnotherSuperuser_isRefused() throws Exception {
        assertRefusedAndUntouched("sender-rotate.sql", OPS, core, coreLoginPassword);
    }

    @Test
    void rotate_onCore_byCoreItself_isRefused() throws Exception {
        assertRefusedAndUntouched("sender-rotate.sql", core, core, coreLoginPassword);
    }

    @Test
    void revoke_onCore_byAnotherSuperuser_isRefused() throws Exception {
        assertRefusedAndUntouched("sender-revoke.sql", OPS, core, coreLoginPassword);
    }

    @Test
    void revoke_onCore_byCoreItself_isRefused() throws Exception {
        assertRefusedAndUntouched("sender-revoke.sql", core, core, coreLoginPassword);
    }
}
