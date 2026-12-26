package com.cdp.audience;

import java.time.Instant;
import java.util.Map;

import org.springframework.stereotype.Component;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;

import tools.jackson.databind.json.JsonMapper;

/** 單人判斷（docs/design/audience.md「介面」）：與人數、樣本用同一段 memberSql。 */
@Component
public class AudienceMembership {

    private final AudienceStore store;
    private final AudienceSqlCompiler compiler;
    private final JsonMapper json;

    public AudienceMembership(AudienceStore store, AudienceSqlCompiler compiler, JsonMapper json) {
        this.store = store;
        this.compiler = compiler;
        this.json = json;
    }

    /** version 為 null 時用 pins 指定的版本，再沒有就用最新。 */
    public boolean isMember(
            String segmentId, Integer version, Map<String, Integer> pins, String profileId, Instant now) {
        String stored = store.definition(segmentId, version != null ? version : pins.get(segmentId))
                .orElseThrow(() -> new ApiException(ErrorCode.AUDIENCE_NOT_FOUND, "找不到這個受眾。"));
        Definition definition = DefinitionParser.parse(json.readTree(stored)).definition();
        return store.matches(compiler.memberSql(definition, pins, now), profileId);
    }
}
