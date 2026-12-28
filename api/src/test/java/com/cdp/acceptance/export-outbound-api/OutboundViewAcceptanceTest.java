package com.cdp.acceptance.exportoutboundapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

/** export.md §6：帳號只讀得到放給它的名單、view 的欄位與內容、拿不到其他權限、三處封鎖判斷一致。 */
class OutboundViewAcceptanceTest extends OutboundBase {

    @Test
    void eachReader_seesOnlyTheListsSharedToIt() throws Exception {
        String u = uniq();
        String first = listOf("a1" + u, "a2" + u);
        String second = listOf("b1" + u);
        String both = listOf("c1" + u);
        String notShared = listOf("d1" + u);
        String a = createReader();
        String b = createReader();
        String none = createReader();
        share(first, a);
        share(second, b);
        share(both, a);
        share(both, b);

        try (Connection ca = connect(a); Connection cb = connect(b); Connection cn = connect(none)) {
            assertThat(lists(ca)).containsExactlyInAnyOrder(first, both);
            assertThat(lists(cb)).containsExactlyInAnyOrder(second, both);
            assertThat(lists(cn)).isEmpty();
            assertThat(members(ca, first)).containsExactlyInAnyOrder("a1" + u, "a2" + u);
            assertThat(members(ca, second)).isEmpty();
            assertThat(members(ca, notShared)).isEmpty();
            assertThat(members(cb, first)).isEmpty();
            assertThat(rows(ca, "select distinct list_id from outbound.list_member"))
                    .extracting(r -> r.get("list_id"))
                    .containsExactlyInAnyOrder(first, both);
            assertThat(rows(cn, "select * from outbound.list_member")).isEmpty();

            // SET ROLE 改不了「我是誰」
            execute(ca, "set role cdp_outbound_reader");
            assertThat(lists(ca)).containsExactlyInAnyOrder(first, both);
            assertSqlFails(ca, "set role " + b);
        }
    }

    @Test
    void views_exposeExactlyTheContractColumns_withRawTypedValues() throws Exception {
        String u = uniq();
        String textKey = "ob_text_" + u;
        String numberKey = "ob_num_" + u;
        String boolKey = "ob_bool_" + u;
        String emptyKey = "ob_none_" + u;
        List<String> fieldIds = List.of(
                ensureField(textKey, "出件文字" + u, "STRING", "PUBLIC"),
                ensureField(numberKey, "出件數字" + u, "NUMBER", "PII"),
                ensureField(boolKey, "出件布林" + u, "BOOLEAN", "PUBLIC"),
                ensureField(emptyKey, "出件缺值" + u, "STRING", "PUBLIC"));
        String group = "g" + uniq();
        person(group, obj(textKey, "=1+1", numberKey, 42.5, boolKey, false),
                ident("MEMBER_ID", "m1" + u), ident("PHONE", "0912-345-678"), ident("EMAIL", "not-selected" + u + "@x.com"));
        person(group, obj(textKey, ""), ident("MEMBER_ID", "m2" + u));
        String name = "出件受眾" + u;
        String segment = audience(name, groupIs(group));
        String id = create(segment, List.of("PHONE", "MEMBER_ID"), fieldIds);
        ready(id);
        String reader = createReader();
        JsonNode shared = share(id, reader);

        try (Connection c = connect(reader)) {
            assertThat(columnTypes(c, "outbound.list")).containsExactlyInAnyOrderEntriesOf(Map.of(
                    "list_id", "text", "name", "text", "taken_at", "timestamptz", "shared_at", "timestamptz",
                    "expires_at", "timestamptz", "columns", "jsonb"));
            assertThat(columnTypes(c, "outbound.list_member")).containsExactlyInAnyOrderEntriesOf(Map.of(
                    "list_id", "text", "row_no", "int4", "identifiers", "jsonb", "attributes", "jsonb"));

            var list = rows(c, "select list_id, name, columns,"
                    + " extract(epoch from taken_at)::numeric(20,0) as taken,"
                    + " extract(epoch from shared_at)::numeric(20,0) as shared,"
                    + " extract(epoch from expires_at)::numeric(20,0) as expires from outbound.list");
            assertThat(list).hasSize(1);
            assertThat(list.get(0).get("list_id")).isEqualTo(id);
            assertThat(list.get(0).get("name")).isEqualTo(name);
            assertThat(list.get(0).get("taken"))
                    .isEqualTo(Long.toString(time(shared, "snapshot_at").getEpochSecond()));
            assertThat(list.get(0).get("shared"))
                    .isEqualTo(Long.toString(time(shared.path("readers").get(0), "shared_at").getEpochSecond()));
            assertThat(list.get(0).get("expires"))
                    .isEqualTo(Long.toString(time(shared, "expires_at").getEpochSecond()));

            JsonNode columns = JSON.readTree(list.get(0).get("columns"));
            assertThat(columns.size()).isEqualTo(6);
            List<String> keys = new ArrayList<>();
            for (JsonNode column : columns) {
                assertThat(column.propertyNames()).contains("kind", "key", "header")
                        .isSubsetOf("kind", "key", "header", "data_type");
                keys.add(column.path("key").asString());
            }
            assertThat(keys).containsExactly("PHONE", "MEMBER_ID", textKey, numberKey, boolKey, emptyKey);
            assertThat(columns.get(2).path("kind").asString()).isEqualTo("ATTRIBUTE");
            assertThat(columns.get(2).path("header").asString()).isEqualTo("出件文字" + u);
            assertThat(columns.get(3).path("data_type").asString()).isEqualTo("NUMBER");

            var members = rows(c, "select row_no, identifiers, attributes from outbound.list_member");
            assertThat(members).hasSize(2);
            assertThat(members).extracting(r -> r.get("row_no")).doesNotHaveDuplicates();
            Map<String, JsonNode> byMember = new LinkedHashMap<>();
            for (var row : members) {
                byMember.put(JSON.readTree(row.get("identifiers")).path("MEMBER_ID").asString(),
                        JSON.readTree("{\"i\":" + row.get("identifiers") + ",\"a\":" + row.get("attributes") + "}"));
            }
            JsonNode one = byMember.get("m1" + u);
            assertThat(one.path("i").propertyNames()).containsExactlyInAnyOrder("MEMBER_ID", "PHONE");
            assertThat(one.path("i").path("PHONE").asString()).isEqualTo("+886912345678");
            assertThat(one.path("a").propertyNames()).containsExactlyInAnyOrder(textKey, numberKey, boolKey);
            assertThat(one.path("a").path(textKey).asString()).as("出件區不加 '").isEqualTo("=1+1");
            assertThat(one.path("a").path(numberKey).isNumber()).isTrue();
            assertThat(one.path("a").path(numberKey).asDouble()).isEqualTo(42.5);
            assertThat(one.path("a").path(boolKey).isBoolean()).isTrue();
            JsonNode two = byMember.get("m2" + u);
            assertThat(two.path("i").propertyNames()).containsExactly("MEMBER_ID");
            assertThat(two.path("a").propertyNames()).containsExactly(textKey);
            assertThat(two.path("a").path(textKey).asString()).isEmpty();
        }
    }

    private static Map<String, String> columnTypes(Connection c, String view) throws SQLException {
        try (Statement st = c.createStatement();
                ResultSet rs = st.executeQuery("select * from " + view + " limit 0")) {
            Map<String, String> out = new LinkedHashMap<>();
            var meta = rs.getMetaData();
            for (int i = 1; i <= meta.getColumnCount(); i++) {
                out.put(meta.getColumnName(i), meta.getColumnTypeName(i));
            }
            return out;
        }
    }

    @Test
    void reader_hasNoOtherPrivileges() throws Exception {
        String id = listOf("p" + uniq());
        String reader = createReader();
        share(id, reader);
        List<String> tables = jdbc.queryForList(
                "select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace"
                        + " where n.nspname in ('public', 'landing') and c.relkind in ('r', 'v', 'm', 'p')",
                String.class);
        assertThat(tables).contains("public.profile", "public.audience_export_member",
                "public.audience_export_reader", "public.suppression", "landing.profile_upsert");

        // 所有非系統 schema 裡，只有兩個 view 能 SELECT，沒有任何寫入權限
        assertThat(jdbc.queryForList(
                        "select n.nspname || '.' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace"
                                + " where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg_t%'"
                                + " and c.relkind in ('r', 'v', 'm', 'p', 'f')"
                                + " and has_schema_privilege(?, n.oid, 'USAGE')"
                                + " and (has_table_privilege(?, c.oid, 'SELECT') or has_any_column_privilege(?, c.oid, 'SELECT'))",
                        String.class, reader, reader, reader))
                .containsExactlyInAnyOrder("outbound.list", "outbound.list_member");
        assertThat(count("select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace"
                        + " where n.nspname in ('public', 'landing', 'outbound') and c.relkind in ('r', 'v', 'm', 'p')"
                        + " and has_table_privilege(?, c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')",
                        reader))
                .isZero();
        assertThat(jdbc.queryForObject(
                        "select has_database_privilege(?, current_database(), 'CREATE, TEMPORARY')"
                                + " or has_schema_privilege(?, 'public', 'CREATE')"
                                + " or has_schema_privilege(?, 'outbound', 'CREATE')"
                                + " or has_schema_privilege(?, 'landing', 'USAGE')"
                                + " or pg_has_role(?, 'cdp_landing_sender', 'MEMBER')",
                        Boolean.class, reader, reader, reader, reader, reader))
                .isFalse();

        try (Connection c = connect(reader)) {
            assertThat(lists(c)).containsExactly(id);
            for (String table : tables) {
                LandingSql.assertDenied(c, "select 1 from " + table);
            }
            // 帳號自己的唯讀預設可以關掉，擋得住的是授權
            execute(c, "set default_transaction_read_only = off");
            for (String view : List.of("outbound.list", "outbound.list_member")) {
                assertSqlFails(c, "insert into " + view + " (list_id) values ('x')");
                assertSqlFails(c, "update " + view + " set list_id = 'x'");
                assertSqlFails(c, "delete from " + view);
            }
            assertSqlFails(c, "create table public.qa_x (i int)");
            assertSqlFails(c, "create table outbound.qa_x (i int)");
            assertSqlFails(c, "create temp table qa_x (i int)");
            assertSqlFails(c, "create schema qa_x");
            assertThat(lists(c)).containsExactly(id);
        }
    }

    private static final class LandingSql {
        static void assertDenied(Connection c, String sql) {
            try (Statement st = c.createStatement()) {
                st.execute(sql);
                throw new AssertionError("expected permission denied: " + sql);
            } catch (SQLException e) {
                assertThat(e.getMessage()).as(sql).containsIgnoringCase("permission denied");
            }
        }
    }

    /**
     * 封鎖判斷有三份：view、CSV 分頁（suppressedAmong）、預覽與 suppressed_since（suppressedProfileIds）。
     * 同一組資料三邊結果要相同：客戶 ID、勾選與沒勾選的識別碼、已解除。
     */
    @Test
    void view_csv_andCounts_agreeOnWhoIsSuppressed() throws Exception {
        String u = uniq();
        String group = "g" + uniq();
        String byProfile = person(group, obj(), ident("MEMBER_ID", "profile" + u));
        person(group, obj(), ident("MEMBER_ID", "email" + u), ident("EMAIL", "e" + u + "@x.com"));
        person(group, obj(), ident("MEMBER_ID", "member" + u));
        String lifted = person(group, obj(), ident("MEMBER_ID", "lifted" + u));
        person(group, obj(), ident("MEMBER_ID", "free" + u));
        String segment = audienceOf(group);
        String id = create(segment, List.of("MEMBER_ID"), List.of());
        ready(id);
        String reader = createReader();
        share(id, reader);

        try (Connection c = connect(reader)) {
            assertThat(members(c, id)).hasSize(5);

            suppressProfile(byProfile);
            suppressValues("EMAIL", "e" + u + "@x.com");
            suppressValues("MEMBER_ID", "member" + u);
            suppressProfile(lifted);
            assertThat(members(c, id)).containsExactly("free" + u);
            lift(lifted);

            List<String> expected = List.of("lifted" + u, "free" + u);
            assertThat(members(c, id)).containsExactlyInAnyOrderElementsOf(expected);
            assertThat(lines(csv(id)).stream().skip(1).map(l -> l.replace("\"", "")).toList())
                    .containsExactlyInAnyOrderElementsOf(expected);
            assertThat(detail(id).path("suppressed_since").asInt()).isEqualTo(3);
            assertThat(preview(segment, List.of("MEMBER_ID")).path("counts").path("suppressed").asInt())
                    .isEqualTo(3);
            // 名單還在，只是不輸出
            assertThat(lists(c)).containsExactly(id);
        }
    }
}
