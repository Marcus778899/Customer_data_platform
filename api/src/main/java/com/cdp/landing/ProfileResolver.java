package com.cdp.landing;

import java.util.List;
import java.util.SortedSet;
import java.util.TreeSet;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** 依已正規化的識別碼認出擁有者（唯讀查詢；客戶資料的寫入只在 ProfileWriter）。 */
@Component
public class ProfileResolver {

    private final JdbcClient jdbc;

    public ProfileResolver(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** 回傳這些識別碼分屬的 profile_id（去重、排序）：0 位 = 都不屬於任何人；2 位以上 = 分屬多人。 */
    public SortedSet<String> owners(List<LandingIdentifier> identifiers) {
        SortedSet<String> out = new TreeSet<>();
        for (LandingIdentifier identifier : identifiers) {
            jdbc.sql(
                            "select profile_id from profile_identifier"
                                    + " where id_type = :type and id_value = :value")
                    .param("type", identifier.type().name())
                    .param("value", identifier.value())
                    .query(String.class)
                    .optional()
                    .ifPresent(out::add);
        }
        return out;
    }
}
