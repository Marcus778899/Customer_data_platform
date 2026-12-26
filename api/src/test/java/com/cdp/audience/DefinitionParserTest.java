package com.cdp.audience;

import static com.cdp.audience.AudienceFixtures.attr;
import static com.cdp.audience.AudienceFixtures.parse;
import static com.cdp.audience.AudienceFixtures.segment;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.Collections;

import org.junit.jupiter.api.Test;

import com.cdp.common.web.FieldError;

class DefinitionParserTest {

    private static final String LEAF = attr("city", "IS_NULL", null);

    private static String and(String... children) {
        return "{'op':'AND','children':[" + String.join(",", children) + "]}";
    }

    private static void assertError(String definition, String path) {
        DefinitionParser.Parsed parsed = parse(definition);
        assertThat(parsed.definition()).isNull();
        assertThat(parsed.errors()).extracting(FieldError::field).contains(path);
    }

    private static String tree(String tree) {
        return "{'tree':" + tree + "}";
    }

    @Test
    void nullPropertiesAreDroppedAndExclusionsDefaultToEmpty() {
        DefinitionParser.Parsed parsed = parse(
                tree("{'type':'behavior','event':'e','occurrence':'ANY','time_window':null,'value':null}"));
        assertThat(parsed.errors()).isEmpty();
        assertThat(parsed.canonical().get("tree").has("time_window")).isFalse();
        assertThat(parsed.canonical().get("exclusions").isEmpty()).isTrue();
    }

    @Test
    void countsOwnLeavesReferencesAndEvents() {
        Definition d = parse("{'tree':" + and(
                        LEAF, segment("A", true), segment("A", false),
                        "{'type':'behavior','event':'buy','occurrence':'ANY','event_filter':"
                                + attr("properties.x", "IS_NULL", null) + "}")
                        + ",'exclusions':[{'type':'segment','segment_id':'B'}]}")
                .definition();
        assertThat(d.ownLeaves()).isEqualTo(3);
        assertThat(d.references()).containsExactly("A", "A", "B");
        assertThat(d.events()).containsExactly("buy");
    }

    @Test
    void structureErrors() {
        assertError("{}", "definition.tree");
        assertError("{'tree':" + LEAF + ",'extra':1}", "definition");
        assertError(tree(and()), "definition.tree.children");
        assertError(tree("{'op':'NOT','children':[" + LEAF + "," + LEAF + "]}"), "definition.tree.children");
        assertError(tree("{'op':'XOR','children':[" + LEAF + "]}"), "definition.tree.op");
        assertError(tree("{'type':'nope'}"), "definition.tree.type");
        assertError(tree("{'type':'segment','segment_id':'A'}"), "definition.tree.is_member");
        assertError("{'tree':" + LEAF + ",'exclusions':[" + segment("A", true) + "]}", "definition.exclusions[0]");
        assertError("{'tree':" + LEAF + ",'exclusions':{}}", "definition.exclusions");
        assertError(tree("{'type':'behavior','event':'e','occurrence':'ANY','time_window':{'kind':'NO'}}"),
                "definition.tree.time_window");
        assertError(tree("{'type':'behavior','event':'e','occurrence':'ANY','event_filter':"
                + segment("A", true) + "}"), "definition.tree.event_filter.type");
        assertThat(DefinitionParser.parse(null).errors()).isNotEmpty();
    }

    @Test
    void limits() {
        String deep = LEAF;
        for (int i = 0; i < 5; i++) {
            deep = and(deep);
        }
        assertThat(parse(tree(deep)).errors()).isEmpty();
        assertThat(parse(tree(and(deep))).errors()).isNotEmpty();
        // event_filter 的群組層數接著外層往下數
        String filtered = "{'type':'behavior','event':'e','occurrence':'ANY','event_filter':"
                + and(and(and(attr("properties.x", "IS_NULL", null)))) + "}";
        assertThat(parse(tree(and(and(filtered)))).errors()).isEmpty();
        assertThat(parse(tree(and(and(and(filtered))))).errors()).isNotEmpty();

        assertThat(parse(tree(and(Collections.nCopies(50, LEAF).toArray(String[]::new)))).errors()).isEmpty();
        assertError(tree(and(Collections.nCopies(51, LEAF).toArray(String[]::new))), "definition");
        assertError("{'tree':" + LEAF + ",'exclusions':["
                        + String.join(",", Collections.nCopies(21, "{'type':'segment','segment_id':'A'}")) + "]}",
                "definition.exclusions");
    }
}
