package com.cdp.acceptance.suppressioncoreapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;

import com.cdp.acceptance.security.AuthHttp.Resp;

import tools.jackson.databind.JsonNode;

/** fields.md §4：是退訂欄位時不能改型別。 */
class FieldTypeGuardAcceptanceTest extends SuppressionBase {

    private static final String ONLY_OPT_OUT = "這個欄位是退訂欄位，不能改型別；請先移除退訂欄位的指定。";

    private Resp changeType(JsonNode f) throws Exception {
        return key("PATCH", "/api/v1/fields/" + fid(f), obj("data_type", "NUMBER"));
    }

    private String blocked(JsonNode f) throws Exception {
        Resp r = changeType(f);
        assertProblem(r, 409, "FIELD_IN_USE");
        return r.json().path("detail").asString();
    }

    @Test
    void optOutFieldAloneBlocksTheTypeChange_butNotOtherEdits() throws Exception {
        JsonNode f = field("STRING");
        String r = rule(f, "yes");

        assertThat(blocked(f)).isEqualTo(ONLY_OPT_OUT);
        ok(key("PATCH", "/api/v1/fields/" + fid(f), obj("description", "改說明")), 200);

        ok(removeRaw(r), 200);
        assertThat(ok(changeType(f), 200).path("data_type").asString()).isEqualTo("NUMBER");
    }

    @Test
    void optOutSentenceComesAlone_thenAudienceReasonReturnsAfterRemoval() throws Exception {
        JsonNode f = field("STRING");
        String name = "退訂受眾" + uniq();
        ok(
                key("POST", "/api/v1/audiences", obj(
                        "name", name,
                        "description", null,
                        "definition", obj(
                                "tree", obj("type", "attribute", "field", fkey(f), "operator", "EQ", "value", "a"),
                                "exclusions", List.of()))),
                201);
        String r = rule(f, "yes");
        assertThat(blocked(f)).isEqualTo(ONLY_OPT_OUT);

        ok(removeRaw(r), 200);
        assertThat(blocked(f)).isEqualTo("受眾正在使用這個欄位，不能改型別：" + name);
    }
}
