package com.cdp.acceptance.fieldregistryapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** 登記欄位不可拖慢或擋住寫入；登記失敗不可讓寫入失敗。會鎖表、改表名，獨立的 context（獨立資料庫）。 */
@TestPropertySource(properties = "cdp.test.context=field-isolation")
class RegistrationIsolationAcceptanceTest extends FieldBase {

    /** 先確認自動登記本身會運作，否則下面兩個案例沒有意義。 */
    private void assertRegistrationWorks() throws Exception {
        String k = "warm_" + uniq();
        putProfile(obj(k, 1));
        awaitField(null, k);
    }

    @Test
    void writesAreNotBlocked_whileDictionaryTablesAreLocked() throws Exception {
        assertRegistrationWorks();
        String name = "evt_" + uniq();
        String attr = "locked_" + uniq();
        try (Connection c = DriverManager.getConnection(
                        env.getProperty("spring.datasource.url"),
                        env.getProperty("spring.datasource.username"),
                        env.getProperty("spring.datasource.password"));
                Statement st = c.createStatement()) {
            c.setAutoCommit(false);
            st.execute("lock table field_definition, event_definition in access exclusive mode");
            try {
                CompletableFuture<Void> writes = CompletableFuture.runAsync(() -> {
                    try {
                        ingest(name, obj("amount", 1));
                        putProfile(obj(attr, "x"));
                    } catch (Exception e) {
                        throw new IllegalStateException(e);
                    }
                });
                writes.get(10, TimeUnit.SECONDS);
            } finally {
                c.rollback();
            }
        }
        awaitEvent(name);
        awaitField(null, attr);
    }

    @Test
    void writesSucceed_whenRegistrationFails_andRegistrationRecovers() throws Exception {
        assertRegistrationWorks();
        String sender = createSender();
        String email = "i" + uniq() + "@example.com";
        String name = "evt_" + uniq();
        jdbc.execute("alter table field_definition rename to field_definition_off");
        jdbc.execute("alter table event_definition rename to event_definition_off");
        try {
            landProfile(sender, email, obj("broken_" + uniq(), "x"));
            ingest(name, obj("amount", 1));
            putProfile(obj("broken2_" + uniq(), 1));
            landEvent(sender, email, name, obj("amount", 2), minutesAgo(1), false);
            await("landing rows applied", () -> {
                Integer n = jdbc.queryForObject(
                        "select (select count(*) from landing.profile_upsert where status = 'APPLIED')"
                                + " + (select count(*) from landing.event_import where status = 'APPLIED')",
                        Integer.class);
                return n == 2 ? n : null;
            });
            assertThat(jdbc.queryForObject("select count(*) from event where name = ?", Integer.class, name))
                    .isEqualTo(2);
            // 讓背景登記至少在表不存在時跑過一次（預設間隔 PT5S 以內）
            Thread.sleep(6_000);
        } finally {
            jdbc.execute("alter table field_definition_off rename to field_definition");
            jdbc.execute("alter table event_definition_off rename to event_definition");
        }
        String later = "evt_" + uniq();
        ingest(later, obj("amount", 1));
        awaitEvent(later);
    }
}
