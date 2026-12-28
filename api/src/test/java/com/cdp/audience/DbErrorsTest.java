package com.cdp.audience;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.SQLException;
import java.sql.SQLTransientConnectionException;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.jdbc.CannotGetJdbcConnectionException;
import org.springframework.transaction.CannotCreateTransactionException;

class DbErrorsTest {

    private static RuntimeException db(String state) {
        return new QueryTimeoutException("m", new SQLException("m", state));
    }

    @ParameterizedTest
    @ValueSource(strings = {"57014", "55P03", "40P01", "40001", "53200", "53300", "08006", "57P01", "57P02", "57P03", "XX000"})
    void transientStates(String state) {
        assertThat(DbErrors.isTransient(db(state))).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"42703", "22P02", "42501", "23514", "P0001", "0A000", "54001"})
    void permanentStates(String state) {
        assertThat(DbErrors.isTransient(db(state))).isFalse();
    }

    @Test
    void connectionErrorsWithoutSqlState_areTransient() {
        assertThat(DbErrors.isTransient(new CannotGetJdbcConnectionException(
                        "m", new SQLTransientConnectionException("pool timeout"))))
                .isTrue();
        assertThat(DbErrors.isTransient(new CannotCreateTransactionException("m"))).isTrue();
        assertThat(DbErrors.isTransient(new DataAccessResourceFailureException("m"))).isTrue();
    }

    @Test
    void nonDatabaseErrors_areNotTransient() {
        assertThat(DbErrors.isTransient(new IllegalStateException("x"))).isFalse();
    }

    @Test
    void describe_keepsClassAndSqlStateOnly() {
        assertThat(DbErrors.describe(db("22P02"))).isEqualTo("QueryTimeoutException SQLSTATE 22P02");
        assertThat(DbErrors.describe(new IllegalStateException("secret"))).isEqualTo("IllegalStateException");
    }
}
