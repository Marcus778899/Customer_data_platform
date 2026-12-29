# 出件區帳號維運（代管方）

讀取方用自己的資料庫帳號，讀核心資料庫的 `outbound.list` 與 `outbound.list_member`（介面見
`docs/contracts/export.md` §6，範例見 §7）。哪個帳號看得到哪份名單由管理員在平台上指定；這裡只管帳號本身。

| 腳本 | 動作 |
|---|---|
| `reader-create.sql` | 建立帳號（密碼只顯示一次） |
| `reader-revoke.sql` | 撤銷並中斷連線 |
| `reader-rotate.sql` | 換密碼 |

```
psql -X -v ON_ERROR_STOP=1 -v reader=<帳號> -d <資料庫> -f tools/outbound/<腳本>
```

各腳本的前提與效果寫在檔頭。撤銷與換密碼只接受出件區帳號：`cdp_outbound_reader` 的直接成員、不帶 `ADMIN`、
不是超級使用者，也不是執行者本身。

## 前提

- 群組角色 `cdp_outbound_reader` 與讀取帳號是**整個資料庫叢集共用**的。同一個叢集不要放兩套平台：會互相看到
  對方的帳號名稱（讀不到對方的名單）
- 群組角色若由維運先建好（不是 V22 建的），要授權給核心帳號，否則建立腳本會失敗：
  `GRANT cdp_outbound_reader TO <核心帳號> WITH ADMIN OPTION;`
- **密碼與伺服器 log**：建立、換密碼腳本固定用 `scram-sha-256`。另外保持 `log_min_messages` 為 `warning` 以上
  （預設即是）：設成 `notice` 或更低時，「只顯示一次」的那行密碼也會進 log；`pg_stat_statements.track = all`
  可能記下整句。這兩點依 PostgreSQL 的行為推得，沒有實測
- **三支腳本都用建立 V22 的同一個帳號**（核心資料庫擁有者）執行。由超級使用者建的讀取帳號，核心帳號改不了、刪不掉
- **撤銷要能中斷連線**：該帳號不是超級使用者時，先由超級使用者執行一次

  ```sql
  GRANT pg_signal_backend TO <核心帳號>;
  ```

  沒授權時撤銷腳本會報錯（結束碼非 0）：帳號已改為 `NOLOGIN`、新查詢讀到 0 列，但既有連線與已開的 cursor
  還在；授權後重跑
- 撤銷腳本分兩步各自提交，**不可用 `psql -1`／`--single-transaction` 跑**
- 資料庫不可對 `PUBLIC` 開放 `TEMPORARY`（V15 已收回；資料庫還原後會回來，建立腳本會擋）。由擁有者執行
  `REVOKE TEMPORARY ON DATABASE <資料庫> FROM PUBLIC;`
- **不可手動改帳號的群組成員資格**（例：改成經其他角色繼承）：清單會顯示 `MISSING` 卻仍讀得到。
  要停用一律走撤銷腳本
- 帳號刪掉（`DROP ROLE`）後同名重建、改名、資料庫搬到新主機後，名單要由管理員重新放

## 已建立的帳號：補上讀取速度設定

建立腳本會對新帳號設 `enable_nestloop = off`。在腳本加上這句**之前**建立的帳號，用核心帳號逐一補跑，
下次連線起生效：

```sql
ALTER ROLE <帳號> SET enable_nestloop = off;
```

列出現有的出件區帳號：

```sql
SELECT member::regrole FROM pg_auth_members
WHERE roleid = 'cdp_outbound_reader'::regrole AND NOT admin_option;
```

沒設的帳號在大名單、大量退訂時，cursor 與 `row_no` 分段可能要幾十秒以上（只影響快慢，不會多給或少給）。

## 名單剛做好卻讀得很慢

平台做好名單後會自己更新 `audience_export_member` 的統計；失敗時核心 log 有
`export statistics update failed`，不會重試。用平台的資料庫帳號（建表的那個）手動補：

```sql
ANALYZE audience_export_member;
```

## 只准加密連到核心資料庫

讀取方一律用 `sslmode=verify-full`（伺服器要開 `ssl`，憑證的主機名要相符）。下列各行放在 `pg_hba.conf`
其他規則**之前**（第一條符合的生效）；核心服務帳號自己的規則要再放在它們之前，原因同
`tools/landing/README.md`：

```
# TYPE    DATABASE   USER                   ADDRESS   METHOD
hostssl   <資料庫>   +cdp_outbound_reader   all       scram-sha-256
host      all        +cdp_outbound_reader   all       reject
local     all        +cdp_outbound_reader             reject
```

改完執行 `SELECT pg_reload_conf();`，並中斷出件區帳號的既有連線；代管的 PostgreSQL 用供應商對應的設定。

## 讀取工具的設定

- 兩個 view 只接受 `READ COMMITTED` 交易（PostgreSQL 預設）。`REPEATABLE READ`、`SERIALIZABLE` 一律報錯
  `0A000`；工具有交易層級設定的（例：DuckDB 的 PostgreSQL 擴充）要改成 `READ COMMITTED`。確認層級設對了要用
  `SELECT count(*) FROM outbound.list;`（不可能回列的查詢不會報錯，見契約 §6）
- `postgres_fdw` 固定用 `REPEATABLE READ` 以上、改不掉，**不能直接接**：用一般連線查詢後再匯入
- 到期、收回只影響之後開始的查詢；已開的 cursor 照開始時的資料讀完（例外見契約 §6）。所以 cursor 宣告後要
  馬上取第一批
- 帳號預設 `statement_timeout` 與 `idle_in_transaction_session_timeout` 各 5 分鐘

## 讀取名單

用哪種讀法、怎樣算讀完整，以 `docs/contracts/export.md` §6「怎麼讀才完整」為準，一列都沒讀到時也一樣；
這裡只放可以照抄的寫法，把 `<list_id>` 換成名單代碼。

開始讀之前先記下 `shared_at`：

```sql
SELECT shared_at FROM outbound.list WHERE list_id = '<list_id>';
```

讀法 1，一個查詢讀完整份：

```sql
SELECT row_no, identifiers, attributes FROM outbound.list_member WHERE list_id = '<list_id>';
```

讀法 2，伺服器端 cursor（同一個交易內）：

```sql
BEGIN;
DECLARE c CURSOR FOR
    SELECT row_no, identifiers, attributes FROM outbound.list_member WHERE list_id = '<list_id>';
FETCH 5000 FROM c;   -- 重複到沒有列
COMMIT;
```

讀法 3，`row_no` 區間（`row_no` 可能跳號，先取上限再走完）：

```sql
SELECT max(row_no) FROM outbound.list_member WHERE list_id = '<list_id>';
SELECT row_no, identifiers, attributes FROM outbound.list_member
WHERE list_id = '<list_id>' AND row_no > 0 AND row_no <= 5000;   -- 下一段 5000～10000，直到超過上限
```

讀完後再查一次，跟開始前記下的比（哪些情況要比、結果怎麼判斷見契約 §6）：

```sql
SELECT shared_at FROM outbound.list WHERE list_id = '<list_id>';
```

## 監看

- 出件區帳號長時間不結束的交易會讓資料庫清不掉已刪的列，必要時中斷。下列查詢要用超級使用者或有
  `pg_read_all_stats` 的帳號跑：核心帳號看不到別人的 `xact_start`，會什麼都查不到（依 PostgreSQL 規則推得，
  沒有實測）。結果也可能列出超級使用者與核心帳號，中斷前先看清楚帳號名稱：

  ```sql
  SELECT pid, usename, xact_start, state FROM pg_stat_activity
  WHERE pg_has_role(usename, 'cdp_outbound_reader', 'MEMBER') AND xact_start < now() - interval '1 hour';
  ```

- 誰在什麼時候讀了哪些列，view 不會記；需要時開資料庫稽核
- 資料庫備份裡的名單快照不受平台的到期刪除控制，備份保留期要一起定

## 收回 PostgreSQL 預設給所有帳號的功能（選用）

任何能登入資料庫的帳號（含出件區與送件帳號）預設都能取 advisory lock、建 large object，可能擋住平台的寫入
與名單製作。由超級使用者在核心資料庫執行下列區塊；核心帳號自己要用 advisory lock，所以要授權回去。

**一定要用超級使用者跑**：其他帳號跑不會報錯，只出 `WARNING: no privileges could be revoked`，看到它代表
沒生效。

```sql
DO $$
DECLARE
    f record;
BEGIN
    FOR f IN SELECT oid::regprocedure AS signature FROM pg_proc
             WHERE pronamespace = 'pg_catalog'::regnamespace
               AND (proname ~ '^pg_(try_)?advisory_.*lock' OR proname IN ('lo_creat', 'lo_create', 'lo_from_bytea'))
    LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f.signature);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO <核心帳號>', f.signature);
    END LOOP;
END
$$;
```

副作用：這個區塊也會收回 `pg_advisory_unlock_all`。部分驅動（例：asyncpg）歸還連線時會呼叫它，讀取工具
可能因此報 `permission denied`（依權限規則推得，沒有用該驅動實測）。遇到時由超級使用者把這一個授權回群組
（它只能放掉自己連線的鎖）：

```sql
GRANT EXECUTE ON FUNCTION pg_catalog.pg_advisory_unlock_all() TO cdp_outbound_reader;
```
