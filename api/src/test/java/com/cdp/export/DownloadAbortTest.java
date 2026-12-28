package com.cdp.export;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import jakarta.servlet.http.HttpSession;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.web.servlet.function.RouterFunction;
import org.springframework.web.servlet.function.RouterFunctions;
import org.springframework.web.servlet.function.ServerResponse;

import com.cdp.common.web.ApiExceptionHandler;
import com.cdp.common.web.DownloadAbortedException;
import com.cdp.common.web.PlatformProperties;
import com.cdp.security.AuthProperties;
import com.cdp.security.SecurityConfig;
import com.cdp.security.SessionAuthenticationFilter;
import com.cdp.user.AppUser;
import com.cdp.user.UserRole;
import com.cdp.user.UserService;

/** 真的起伺服器（不需資料庫）：送出後出錯要中斷連線、不接任何內容；送出前出錯回一般的錯誤。 */
@Timeout(60)
@ExtendWith(OutputCaptureExtension.class)
class DownloadAbortTest {

    private static final ExportService SERVICE = mock(ExportService.class);
    private static ConfigurableApplicationContext context;

    @TestConfiguration(proxyBeanMethods = false)
    @EnableAutoConfiguration(excludeName = {
        "org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration",
        "org.springframework.boot.flyway.autoconfigure.FlywayAutoConfiguration",
        "org.springframework.boot.amqp.autoconfigure.RabbitAutoConfiguration",
        "org.springframework.boot.security.autoconfigure.UserDetailsServiceAutoConfiguration"
    })
    @EnableConfigurationProperties(AuthProperties.class)
    @Import(SecurityConfig.class)
    static class App {
        @Bean
        UserService userService() {
            UserService users = mock(UserService.class);
            AppUser admin = mock(AppUser.class);
            when(admin.userId()).thenReturn("U1");
            when(admin.role()).thenReturn(UserRole.ADMIN);
            when(users.findActiveById("U1")).thenReturn(Optional.of(admin));
            return users;
        }

        /** 代替真的登入：同一個放行路徑，只把使用者放進 session。 */
        @Bean
        RouterFunction<ServerResponse> login() {
            return RouterFunctions.route()
                    .POST("/api/v1/auth/login", request -> {
                        HttpSession session = request.servletRequest().getSession(true);
                        session.setAttribute(SessionAuthenticationFilter.USER_ID_ATTRIBUTE, "U1");
                        session.setAttribute(SessionAuthenticationFilter.EPOCH_ATTRIBUTE, 0);
                        return ServerResponse.ok().build();
                    })
                    .build();
        }
        @Bean
        ExportController exportController() {
            return new ExportController(SERVICE, new PlatformProperties("Asia/Taipei"));
        }

        @Bean
        ApiExceptionHandler apiExceptionHandler() {
            return new ApiExceptionHandler();
        }
    }

    @BeforeAll
    static void start() {
        context = new SpringApplicationBuilder(App.class).run(
                        "--server.port=0",
                        "--spring.config.location=optional:none",
                        "--cdp.security.ingest-api-key=unit-test-ingest-key-000000000000",
                        "--cdp.security.admin-api-key=unit-test-admin-key-0000000000000");
    }

    @AfterAll
    static void stop() {
        context.close();
    }

    private static void writes(String id, int bytes) throws IOException {
        ExportStore.Record record = new ExportStore.Record(
                id, "S1", "受眾", 1, Map.of(), List.of(), ExportStatus.READY, null, 1, null, null, null,
                Instant.EPOCH, null, null, null);
        when(SERVICE.startDownload(eq(id), any())).thenReturn(record);
        doAnswer(call -> {
                    OutputStream out = call.getArgument(1);
                    out.write("x".repeat(bytes).getBytes(StandardCharsets.UTF_8));
                    throw new DownloadAbortedException(id, "test");
                })
                .when(SERVICE)
                .writeCsv(eq(record), any());
    }

    private static HttpResponse<InputStream> get(String id) throws Exception {
        int port = Integer.parseInt(context.getEnvironment().getProperty("local.server.port"));
        HttpClient client = HttpClient.newHttpClient();
        String base = "http://localhost:" + port + "/api/v1";
        String cookie = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/auth/login"))
                                .POST(HttpRequest.BodyPublishers.noBody())
                                .build(),
                        HttpResponse.BodyHandlers.discarding())
                .headers()
                .firstValue("Set-Cookie")
                .orElseThrow()
                .split(";")[0];
        return client.send(
                        HttpRequest.newBuilder(URI.create(base + "/exports/" + id + "/csv"))
                                .header("Cookie", cookie)
                                .build(),
                        HttpResponse.BodyHandlers.ofInputStream());
    }

    @Test
    void afterCommit_theConnectionBreaks_andNothingIsAppended(CapturedOutput output) throws Exception {
        writes("BIG", 100_000);
        HttpResponse<InputStream> r = get("BIG");
        assertThat(r.statusCode()).isEqualTo(200);
        ByteArrayOutputStream received = new ByteArrayOutputStream();
        try (InputStream in = r.body()) {
            assertThatThrownBy(() -> in.transferTo(received)).isInstanceOf(IOException.class);
        }
        assertThat(received.toString(StandardCharsets.UTF_8)).matches("x*");
        assertThat(output.getAll()).doesNotContain("未預期的錯誤");
    }

    @Test
    void beforeCommit_aNormalErrorReplacesTheBuffer() throws Exception {
        writes("SMALL", 100);
        HttpResponse<InputStream> r = get("SMALL");
        assertThat(r.statusCode()).isEqualTo(500);
        assertThat(r.headers().firstValue("Content-Type").orElse("")).startsWith("application/problem+json");
        assertThat(r.headers().firstValue("Content-Disposition")).isEmpty();
        try (InputStream in = r.body()) {
            assertThat(new String(in.readAllBytes(), StandardCharsets.UTF_8))
                    .contains("INTERNAL_ERROR")
                    .doesNotContain("xxxx");
        }
    }
}
