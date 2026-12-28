package com.cdp.acceptance.exportcoreapi;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** export.md §3：建立後背景自己開始做（輪詢沿用 ENGINE_POLL_INTERVAL）。 */
@TestPropertySource(properties = "cdp.engine.poll-interval=PT0.2S")
class AutomaticProductionAcceptanceTest extends ExportBase {

    @Test
    void backgroundLoopProducesTheList() throws Exception {
        String g = "g" + uniq();
        person(g, obj(), ident("MEMBER_ID", "m" + uniq()));
        String id = create(audienceOf(g), List.of("MEMBER_ID"), List.of());
        await("export READY", () -> "READY".equals(status(id)));
    }
}
