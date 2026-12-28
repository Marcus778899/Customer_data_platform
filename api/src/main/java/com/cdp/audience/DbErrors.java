package com.cdp.audience;

import java.sql.SQLException;
import java.util.Set;

import org.springframework.dao.DataAccessException;
import org.springframework.transaction.TransactionException;

/** 推進迴圈與進入受眾迴圈共用的資料庫錯誤判讀（docs/design/audience.md advance-retry-fix）。 */
public final class DbErrors {

    /**
     * 重試也不會好的 SQLSTATE 類別：不支援、基數、資料、完整性、函式、語法與權限、超過程式限制、PL/pgSQL raise。
     * 其他（逾時、鎖、死結、連線、資源不足、資料庫重啟、沒有 SQLSTATE）一律當暫時性：誤判成永久會讓客戶的進度結束。
     */
    private static final Set<String> PERMANENT_CLASSES =
            Set.of("0A", "21", "22", "23", "2F", "38", "39", "42", "54", "P0");

    private DbErrors() {}

    /** 暫時性的資料庫錯誤；不是資料庫錯誤回 false。交易本身失敗（取不到連線、commit／rollback 失敗）算暫時性。 */
    public static boolean isTransient(Throwable e) {
        if (e instanceof TransactionException) {
            return true;
        }
        SQLException sql = sqlCause(e);
        if (sql == null) {
            return e instanceof DataAccessException;
        }
        String state = sql.getSQLState();
        return state == null || state.length() < 2 || !PERMANENT_CLASSES.contains(state.substring(0, 2));
    }

    /** log 與紀錄只留例外類別與 SQLSTATE：訊息可能帶條件的值。 */
    public static String describe(Throwable e) {
        SQLException sql = sqlCause(e);
        String name = e.getClass().getSimpleName();
        return sql == null ? name : name + " SQLSTATE " + sql.getSQLState();
    }

    private static SQLException sqlCause(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof SQLException sql) {
                return sql;
            }
        }
        return null;
    }
}
