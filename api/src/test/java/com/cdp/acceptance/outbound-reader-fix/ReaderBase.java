package com.cdp.acceptance.outboundreaderfix;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.jupiter.api.BeforeEach;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;

import com.cdp.acceptance.exportcoreapi.ExportBase;

/**
 * outbound-reader-fix 驗收共用：出件區帳號一律由 {@code tools/outbound/reader-create.sql} 用真的 {@code psql} 建，
 * 再用腳本顯示的密碼真的連線登入（腳本設的帳號設定在登入時才生效；直接 {@code CREATE ROLE} 的帳號沒有）。
 */
abstract class ReaderBase extends ExportBase {

    /** view 看資料庫的真實時間：測試時鐘固定在過去的話，名單一做好就到期。 */
    @BeforeEach
    void realTime() {
        clock.set(Instant.now().truncatedTo(ChronoUnit.SECONDS));
    }

    protected record Reader(String name, String password) {}

    /**
     * 腳本要在 PostgreSQL 容器裡跑。共用容器沒有公開的取得方式，用反射拿（不為這張單改共用的 support）。
     */
    private static PostgreSQLContainer sharedPostgres() throws ReflectiveOperationException {
        var field = Class.forName("com.cdp.acceptance.support.SharedContainers$PgHolder")
                .getDeclaredField("INSTANCE");
        field.setAccessible(true);
        return (PostgreSQLContainer) field.get(null);
    }

    protected Reader createReaderByScript() throws Exception {
        PostgreSQLContainer pg = sharedPostgres();
        String name = "rd_" + uniq();
        String database = URI.create(env.getProperty("spring.datasource.url").substring("jdbc:".length()))
                .getPath()
                .substring(1);
        pg.copyFileToContainer(
                MountableFile.forHostPath(repoFile("tools/outbound/reader-create.sql")), "/tmp/reader-create.sql");
        var r = pg.execInContainer(
                "psql", "-X", "-v", "ON_ERROR_STOP=1", "-v", "reader=" + name,
                "-U", pg.getUsername(), "-d", database, "-f", "/tmp/reader-create.sql");
        String out = r.getStdout() + r.getStderr();
        assertThat(r.getExitCode()).as(out).isZero();
        Matcher m = Pattern.compile("password=(\\S+)").matcher(out);
        assertThat(m.find()).as(out).isTrue();
        return new Reader(name, m.group(1));
    }

    protected Connection connect(Reader reader) throws SQLException {
        return DriverManager.getConnection(env.getProperty("spring.datasource.url"), reader.name(), reader.password());
    }

    protected static void execute(Connection c, String sql) throws SQLException {
        try (Statement st = c.createStatement()) {
            st.execute(sql);
        }
    }

    protected void share(String exportId, Reader reader) throws Exception {
        ok(as(admin(), "PUT", "/api/v1/exports/" + exportId + "/readers/" + reader.name(), null), 200);
    }

    protected static Path repoFile(String relative) throws IOException {
        Path dir = Path.of("").toAbsolutePath();
        while (dir != null && !Files.exists(dir.resolve(relative))) dir = dir.getParent();
        assertThat(dir).as(relative).isNotNull();
        return dir.resolve(relative);
    }
}
