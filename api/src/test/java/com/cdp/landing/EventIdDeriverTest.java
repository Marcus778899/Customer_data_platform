package com.cdp.landing;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class EventIdDeriverTest {

    @Test
    void matchesContractVectors() {
        assertThat(EventIdDeriver.derive("etl_vector", "ORD-1001")).isEqualTo("473ETG24R77FPK9RRYNWSV353N");
        assertThat(EventIdDeriver.derive("etl_vector", "ord-1001")).isEqualTo("1CRBMTQ0ZR8EK81DF4J76Z5Y78");
        assertThat(EventIdDeriver.derive("etl_vector", " ORD-1001")).isEqualTo("4QJT18QYMC4HHDJ2S74D3V4JTW");
        assertThat(EventIdDeriver.derive("etl_vector", "訂單-001")).isEqualTo("4YJF90AZ50PY9TSYGM6QBVTH9Q");
        assertThat(EventIdDeriver.derive("etl_vector", "a".repeat(200))).isEqualTo("3MHZFB109HTKSJ0T25F2D6XHA5");
        assertThat(EventIdDeriver.derive("etl_vector", "x")).isEqualTo("1P2QM7KMQRP8FBY2W3CEEWDA0V");
    }

    @Test
    void differentSources_giveDifferentIds_andShapeIsUlid() {
        String a = EventIdDeriver.derive("a", "k");
        assertThat(a).matches("[0-7][0-9A-HJKMNP-TV-Z]{25}");
        assertThat(a).isNotEqualTo(EventIdDeriver.derive("b", "k"));
    }
}
