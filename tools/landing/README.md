# 送件帳號維運（代管方）

以核心資料庫擁有者執行；各腳本的參數與效果寫在檔頭（`docs/contracts/landing.md` §5）。

| 腳本 | 動作 |
|---|---|
| `sender-create.sql` | 建立帳號 |
| `sender-revoke.sql` | 撤銷並中斷連線 |
| `sender-rotate.sql` | 換密碼 |

撤銷與換密碼只接受送件帳號：`cdp_landing_sender` 的直接成員、不帶 `ADMIN`、不是超級使用者，也不是執行者本身。

## 限定送件帳號只能加密連核心資料庫

資料庫的權限擋不住送件帳號連到同一叢集的其他資料庫，由 `pg_hba.conf` 限定。
下列各行放在其他規則**之前**（第一條符合的規則生效），`+` 代表群組 `cdp_landing_sender` 的所有成員，
所以既有與之後建立的帳號都適用：

```
# TYPE    DATABASE   USER                  ADDRESS   METHOD
hostssl   <資料庫>   +cdp_landing_sender   all       scram-sha-256
host      all        +cdp_landing_sender   all       reject
local     all        +cdp_landing_sender             reject
```

- **核心服務的資料庫帳號規則要放在這三行之前**：PostgreSQL 16 起，非超級使用者建立角色時會自動成為其成員
  （帶 `ADMIN` 選項），若群組是核心帳號建立的，`+cdp_landing_sender` 也會比對到它，沒有先放行會被擋
- 只有第一行放行，而且只收 TLS 連線（`hostssl`）；第二行擋掉未加密連線與其他資料庫
- 伺服器要開 `ssl` 並使用主機名相符的憑證，送件方以 `sslmode=verify-full` 驗證（`examples/landing/README.md`）
- 改完執行 `SELECT pg_reload_conf();`；雲端代管的 PostgreSQL 用供應商對應的連線規則設定
- reload 只影響新連線：改完 `pg_hba` 後也要中斷送件帳號的既有連線（「暫存表權限與既有帳號」步驟 1 的查詢）

## 升級（V15）前確認

**執行帳號**：執行 Flyway 的帳號須為核心資料庫擁有者（或其成員、超級使用者），否則收不回 `TEMPORARY`，
V15 中止、核心起不來。整支在一個交易內，資料不變。帳號不是擁有者時，也可以先由擁有者收回 `TEMPORARY`
（見下方做法 1）。

Flyway 帳號不是資料庫擁有者時，**不要換成另一個非超級使用者的擁有者**：收件區的表屬於原帳號，
V15 仍會失敗（`permission denied for schema landing`，一樣回滾）。可行做法擇一：

1. **帳號不變（建議）**：資料庫擁有者先執行下列指令，再重新啟動核心。

   ```sql
   REVOKE TEMPORARY ON DATABASE <資料庫> FROM PUBLIC;
   ```

2. **改用超級使用者（不得已才用）**：核心與 Flyway 共用同一組帳號（`POSTGRES_USER`），核心服務會以超級使用者
   執行。同一次啟動中 V15 之後的版本建立的表會屬於超級使用者，之後換回原帳號會沒有這些表的權限；
   從 v0.3.0 以前直接升級時，V12～V14 建的表也一樣。

**極大的 jsonb 列**：V15 會把收件區既有的 jsonb 欄位轉成文字量大小；某一列轉出來超過 PostgreSQL 單值
1 GB 上限（例：大量 `1e131071` 這類數字，只有惡意資料會發生）時，整支升級回滾，資料不會損壞。
用下列區塊找出該列（以收件區表的擁有者，即執行 Flyway 的帳號，或超級使用者執行），刪掉後再升級：

```sql
DO $$
DECLARE
    r record;
BEGIN
    FOR r IN SELECT 'profile_upsert' AS tbl, seq FROM landing.profile_upsert
             UNION ALL SELECT 'event_import', seq FROM landing.event_import
    LOOP
        BEGIN
            IF r.tbl = 'profile_upsert' THEN
                PERFORM octet_length(identifiers::text), octet_length(attributes::text),
                        octet_length(source_payload::text)
                FROM landing.profile_upsert WHERE seq = r.seq;
            ELSE
                PERFORM octet_length(identifiers::text), octet_length(properties::text),
                        octet_length(source_payload::text)
                FROM landing.event_import WHERE seq = r.seq;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            RAISE NOTICE 'landing.% seq=% : %', r.tbl, r.seq, SQLERRM;
        END;
    END LOOP;
END
$$;
```

刪除前先用 NOTICE 給的表名與 `seq` 確認是哪一列（不要選 jsonb 欄位，轉出來會再出錯）。兩張表的 `seq` 各自編號，
只執行 NOTICE 指到的那張表。

`landing.event_import` 確認：

```sql
SELECT seq, source_id, batch_id, submitted_at, status, left(external_key, 100) AS external_key
FROM landing.event_import WHERE seq = <seq>;
```

`landing.profile_upsert` 確認：

```sql
SELECT seq, source_id, batch_id, submitted_at, status
FROM landing.profile_upsert WHERE seq = <seq>;
```

`status` 是 `PENDING` 的列還沒吸收，刪掉就沒了：刪除前先記下 `source_id`（送件帳號）、`batch_id`、送件時間
（事件另記 `external_key`），通知送件方修正內容後重送。

看過上面的結果、確認是這一列後，才執行對應的刪除。

`landing.event_import` 刪除：

```sql
DELETE FROM landing.event_import WHERE seq = <seq>;
```

`landing.profile_upsert` 刪除：

```sql
DELETE FROM landing.profile_upsert WHERE seq = <seq>;
```

## 暫存表權限與既有帳號

送件帳號不能建暫存表：V15 收回 PUBLIC 在核心資料庫的 `TEMPORARY`，既有帳號升級後自動適用，不必逐一處理。
升級時做一次：

1. 中斷送件帳號的現有連線（升級前已建過暫存表的連線，斷線前仍可再建）：

   ```sql
   SELECT pg_terminate_backend(pid) FROM pg_stat_activity
   WHERE usename IN (SELECT m.rolname FROM pg_auth_members a JOIN pg_roles m ON m.oid = a.member
                     WHERE a.roleid = 'cdp_landing_sender'::regrole AND NOT a.admin_option);
   ```

2. 確認沒有帳號另外被授權（下列查詢應回 0 列；有的話執行 `REVOKE TEMPORARY ON DATABASE <資料庫> FROM <帳號>;`）：

   ```sql
   SELECT m.rolname FROM pg_auth_members a JOIN pg_roles m ON m.oid = a.member
   WHERE a.roleid = 'cdp_landing_sender'::regrole AND NOT a.admin_option
     AND has_database_privilege(m.oid, current_database(), 'TEMPORARY');
   ```

資料庫層級的權限不在單一資料庫的 `pg_dump` 備份裡：還原到新資料庫後要重新執行
`REVOKE TEMPORARY ON DATABASE <資料庫> FROM PUBLIC;`。
