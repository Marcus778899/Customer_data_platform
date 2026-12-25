package com.cdp.acceptance.landingsenderguardfix;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.jupiter.api.Test;

/** {@code tools/landing/README.md} 的三項補充說明與內部交叉引用。只讀檔案；以 {@code ##} 章節為單位比對，不限定標題與措辭。 */
class SenderGuardGuideAcceptanceTest {

    private static List<String> sections() throws IOException {
        String readme = Files.readString(
                SenderGuardBase.repoFile("tools/landing/README.md"), StandardCharsets.UTF_8);
        return List.of(readme.split("(?m)^(?=##)"));
    }

    @Test
    void guide_statesWhichAccountMayRunFlyway() throws Exception {
        assertThat(sections()).anySatisfy(s -> assertThat(s)
                .contains("Flyway", "V15", "擁有者", "成員", "超級使用者")
                .containsAnyOf("中止", "失敗"));
    }

    @Test
    void guide_explainsHugeJsonbRowsRollingBackTheUpgrade() throws Exception {
        assertThat(sections()).anySatisfy(s -> assertThat(s)
                .contains("jsonb", "升級")
                .containsAnyOf("回滾", "rollback"));
    }

    @Test
    void guide_tellsToTerminateSenderConnectionsAfterReloadingPgHba() throws Exception {
        assertThat(sections()).anySatisfy(s -> assertThat(s)
                .contains("pg_hba", "pg_reload_conf")
                .containsAnyOf("中斷", "斷線", "pg_terminate_backend"));
    }

    /** 「步驟 N」要指得到：同段寫了章節標題就看那一節，寫「下一節」「上一節」看相鄰節，否則看本節；該節要有第 N 項。 */
    @Test
    void guide_stepReferencesPointToASectionThatHasThatStep() throws Exception {
        List<String> sections = sections();
        List<String> titles = sections.stream()
                .map(s -> s.lines().findFirst().orElse("").replaceFirst("^#+", "").strip())
                .toList();
        List<String> broken = new ArrayList<>();
        for (int i = 0; i < sections.size(); i++) {
            // 一段 = 一個清單項目或一個自然段；折行接回去再比對
            for (String raw : sections.get(i).split("\\R\\s*\\R|\\R(?=\\s*(?:[-*]|\\d+\\.)\\s)")) {
                String block = raw.replaceAll("\\R\\s*", "");
                Matcher ref = Pattern.compile("步驟\\s*(\\d+)").matcher(block);
                while (ref.find()) {
                    List<Integer> targets = new ArrayList<>();
                    for (int t = 0; t < sections.size(); t++) {
                        if (t != i && block.contains(titles.get(t))) targets.add(t);
                    }
                    if (targets.isEmpty()) {
                        targets.add(block.contains("下一節") ? i + 1 : block.contains("上一節") ? i - 1 : i);
                    }
                    Pattern item = Pattern.compile("(?m)^\\s*" + ref.group(1) + "\\.\\s");
                    boolean found = targets.stream()
                            .anyMatch(t -> t >= 0
                                    && t < sections.size()
                                    && item.matcher(sections.get(t)).find());
                    if (!found) broken.add(block);
                }
            }
        }
        assertThat(broken).as("指不到的「步驟 N」").isEmpty();
    }
}
