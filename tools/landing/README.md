# 送件帳號維運（代管方）

以核心資料庫擁有者執行；各腳本的參數與效果寫在檔頭（`docs/contracts/landing.md` §5）。

| 腳本 | 動作 |
|---|---|
| `sender-create.sql` | 建立帳號 |
| `sender-revoke.sql` | 撤銷並中斷連線 |
| `sender-rotate.sql` | 換密碼 |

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
