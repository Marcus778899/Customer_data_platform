// 目錄是 audience-count-timeout-fix，package 沿用 journeyaudienceapi：AudienceJourneyBase 是 package-private。
package com.cdp.acceptance.journeyaudienceapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;

import org.aopalliance.intercept.MethodInterceptor;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.core.env.Environment;

import com.zaxxer.hikari.HikariDataSource;

import tools.jackson.databind.JsonNode;

/**
 * 人數的實際語句裡，每位客戶的條件只算一次、排除條件只對符合的人算（判定第 1 題、contract review 第 5 節第 3 點）。
 * 攔下平台真正送進資料庫的語句與參數，再用 {@code explain (analyze)} 重跑，數查 event 表的次數；不在測試裡另寫 SQL。
 *
 * <p>12 位客戶、4 位符合（做過 A 事件），其中 2 位做過 B 事件（排除）。條件用「做過幾次」（彙總子查詢），
 * 一位客戶算一次就查一次 event：要是 12 + 4 = 16。接縫在 context 啟動時就裝好。
 */
@Import(CountPlanAcceptanceTest.Recording.class)
class CountPlanAcceptanceTest extends AudienceJourneyBase {

    private static final int PEOPLE = 12;
    private static final int MATCHED = 4;
    private static final int EXCLUDED = 2;

    private record Setter(Method method, Object[] args) {}

    private record Statement(String sql, List<Setter> setters) {}

    private static final List<Statement> SENT = new CopyOnWriteArrayList<>();

    @TestConfiguration(proxyBeanMethods = false)
    static class Recording {
        @Bean
        static BeanPostProcessor recordStatements() {
            return new BeanPostProcessor() {
                @Override
                public Object postProcessAfterInitialization(Object bean, String beanName) {
                    if (!(bean instanceof HikariDataSource)) return bean;
                    ProxyFactory factory = new ProxyFactory(bean);
                    factory.setProxyTargetClass(true);
                    factory.addAdvice((MethodInterceptor) call -> {
                        Object result = call.proceed();
                        return result instanceof Connection c ? recording(c) : result;
                    });
                    return factory.getProxy();
                }
            };
        }

        private static Connection recording(Connection target) {
            return (Connection) Proxy.newProxyInstance(
                    Connection.class.getClassLoader(), new Class<?>[] {Connection.class}, (proxy, method, args) -> {
                        Object result = invoke(target, method, args);
                        return method.getName().equals("prepareStatement")
                                ? recording((PreparedStatement) result, (String) args[0])
                                : result;
                    });
        }

        private static PreparedStatement recording(PreparedStatement target, String sql) {
            List<Setter> setters = new ArrayList<>();
            return (PreparedStatement) Proxy.newProxyInstance(
                    PreparedStatement.class.getClassLoader(), new Class<?>[] {PreparedStatement.class},
                    (proxy, method, args) -> {
                        if (method.getDeclaringClass() == PreparedStatement.class
                                && method.getName().startsWith("set")) {
                            setters.add(new Setter(method, args.clone()));
                        } else if (method.getName().startsWith("execute")) {
                            SENT.add(new Statement(sql, List.copyOf(setters)));
                        }
                        return invoke(target, method, args);
                    });
        }

        private static Object invoke(Object target, Method method, Object[] args) throws Throwable {
            try {
                return method.invoke(target, args);
            } catch (InvocationTargetException e) {
                throw e.getCause();
            }
        }
    }

    @Autowired Environment env;

    private String matchedAudience;
    private String excludedAudience;

    @BeforeEach
    void data() throws Exception {
        jdbc.execute("truncate table profile_identifier, profile, event cascade");
        String a = "evt_pa_" + uniq();
        String b = "evt_pb_" + uniq();
        DictionarySetup.enableEvent(port, a);
        DictionarySetup.enableEvent(port, b);
        List<String> ids = new ArrayList<>();
        for (int i = 0; i < PEOPLE; i++) ids.add(person());
        for (int i = 0; i < MATCHED; i++) ingest(a, ids.get(i));
        for (int i = 0; i < EXCLUDED; i++) ingest(b, ids.get(i));
        matchedAudience = audience(audienceDef(did(a)));
        excludedAudience = audience(audienceDef(did(b)));
    }

    private static Map<String, Object> did(String event) {
        return obj("type", "behavior", "event", event, "occurrence", "COUNT", "operator", "GTE", "value", 1);
    }

    /** 唯一一句人數語句實際查 event 表的次數。 */
    private long eventLookupsOfTheCountStatement() throws Exception {
        List<Statement> counting = SENT.stream()
                .filter(s -> {
                    String sql = s.sql().toLowerCase(Locale.ROOT);
                    return sql.contains("count(*) filter (where") && sql.contains("from profile p")
                            && !sql.contains("profile_identifier");
                })
                .toList();
        assertThat(counting).as("人數語句").hasSize(1);
        try (Connection c = DriverManager.getConnection(
                        env.getProperty("spring.datasource.url"),
                        env.getProperty("spring.datasource.username"),
                        env.getProperty("spring.datasource.password"));
                PreparedStatement ps =
                        c.prepareStatement("explain (analyze, format json) " + counting.get(0).sql())) {
            for (Setter setter : counting.get(0).setters()) {
                setter.method().invoke(ps, setter.args());
            }
            try (ResultSet rs = ps.executeQuery()) {
                rs.next();
                return loops(JSON.readTree(rs.getString(1)));
            }
        }
    }

    private static long loops(JsonNode node) {
        long total = "event".equals(node.path("Relation Name").asString(""))
                ? node.path("Actual Loops").asLong()
                : 0;
        for (JsonNode child : node) total += loops(child);
        return total;
    }

    @Test
    void estimateWithExclusion_evaluatesEachConditionOnce() throws Exception {
        SENT.clear();
        JsonNode e = ok(key("POST", "/api/v1/audiences/estimate", obj("definition",
                audienceDef(segment(matchedAudience, true), excludedAudience))), 200);

        assertThat(e.path("total").asInt()).isEqualTo(PEOPLE);
        assertThat(e.path("matched").asInt()).isEqualTo(MATCHED);
        assertThat(e.path("excluded").asInt()).isEqualTo(EXCLUDED);
        assertThat(eventLookupsOfTheCountStatement())
                .as("條件每人一次（%s），排除只對符合的人（%s）", PEOPLE, MATCHED)
                .isEqualTo(PEOPLE + MATCHED);
    }

    private JsonNode draftCounts(String segmentId) throws Exception {
        Actor editor = actor("EDITOR");
        String id = newDraft(editor, def(obj(), start("asrc_1"),
                EntryEngineBase.entry("asrc_1", segmentId, "wait_1"), EntryEngineBase.waitNode(), end("end_1")));
        SENT.clear();
        return ok(as(editor, "GET", "/api/v1/journeys/" + id + "/draft/audience-counts", null), 200).path("items");
    }

    @Test
    void submitCounts_withoutExclusion_evaluatesTheConditionOnce() throws Exception {
        JsonNode items = draftCounts(matchedAudience);

        assertThat(items.get(0).path("count").asInt()).isEqualTo(MATCHED);
        assertThat(eventLookupsOfTheCountStatement()).isEqualTo(PEOPLE);
    }

    @Test
    void submitCounts_withExclusion_evaluatesEachConditionOnce() throws Exception {
        JsonNode items = draftCounts(
                audience(audienceDef(segment(matchedAudience, true), excludedAudience)));

        assertThat(items.get(0).path("count").asInt()).isEqualTo(MATCHED - EXCLUDED);
        assertThat(eventLookupsOfTheCountStatement()).isEqualTo(PEOPLE + MATCHED);
    }
}
