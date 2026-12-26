package com.cdp.audience;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionStatus;

import tools.jackson.databind.json.JsonMapper;

class AudienceMembershipTest {

    @Test
    void missingPinFailsInsteadOfUsingLatest() {
        PlatformTransactionManager transactions = mock(PlatformTransactionManager.class);
        when(transactions.getTransaction(any())).thenReturn(mock(TransactionStatus.class));
        AudienceProperties properties = mock(AudienceProperties.class);
        when(properties.timeout()).thenReturn(Duration.ofSeconds(1));
        AudienceMembership membership = new AudienceMembership(
                mock(AudienceStore.class),
                mock(AudienceSqlCompiler.class),
                properties,
                JsonMapper.builder().build(),
                transactions);

        assertThatThrownBy(() -> membership.isPinnedMember("s1", Map.of(), "p1", Instant.EPOCH))
                .isInstanceOf(MissingAudienceVersionException.class);
    }
}
