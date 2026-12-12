# 收件區查證：dbt／Airflow 欄位級寫入、代管 PostgreSQL 連線與權限
結論：
1. dbt 官方文件未寫「只有欄位 INSERT、無 SELECT」時 append 能否執行；`{{ this }}` 查目標表的寫法需讀取權限。查不到，需實測。
2. 三家代管 PostgreSQL 都支援強制 TLS；管理帳號都能建角色，但欄位級 GRANT 與 ALTER ROLE NOLOGIN 查不到官方明確說明，需實測。
3. 建議（非決策）：收件表只給 INSERT 的獨立角色，先用 dbt 與 COPY 各做一次實測再定稿。

## 一、dbt-postgres 與 Airflow（問題 2）

| 項目 | 官方文件原文或結論 | 來源 |
|---|---|---|
| 支援策略 | dbt-postgres 支援 append、merge、delete+insert、microbatch，不支援 insert_overwrite | [incremental-strategy](https://docs.getdbt.com/docs/build/incremental-strategy) |
| append | 「inserts selected records into the destination table without updating or deleting existing data」 | 同上 |
| 目標表查詢 | 「query your target table by using the `{{ this }}` variable」；`is_incremental()` 要求表已存在 | [incremental-models](https://docs.getdbt.com/docs/build/incremental-models) |
| dbt 權限範例 | 目標 schema 範例授予 insert, update, delete, truncate 與 create，未列「僅 INSERT」情境 | [postgres-permissions](https://docs.getdbt.com/reference/database-permissions/postgres-permissions) |
| 只有 INSERT 跑 append | 查不到 | 需實測 |
| 欄位級 GRANT 給 dbt | 查不到 | 需實測 |

- 影響：用 `{{ this }}` 做增量過濾（官方範例寫法）需要目標表 SELECT；純 append 且不查 `{{ this }}` 是否免 SELECT，查不到。
- 替代（建議，待實測）：收件區由 Airflow 以 `PostgresHook.copy_expert`（`COPY ... FROM STDIN`）寫入；[provider 原始碼](https://airflow.apache.org/docs/apache-airflow-providers-postgres/4.1.0/_modules/airflow/providers/postgres/hooks/postgres.html)只說明可「without superuser access」，未寫所需權限。
- PostgresOperator：官方 how-to（stable）404；原始碼顯示已棄用，建議改用 `SQLExecuteQueryOperator`（[5.4.0 原始碼](https://airflow.apache.org/docs/apache-airflow-providers-postgres/5.4.0/_modules/airflow/providers/postgres/operators/postgres.html)）。同權限下能否寫入：查不到。
- 未查到原文的一般知識（未驗證）：COPY FROM 通常需要目標表 INSERT 權限。

## 二、代管 PostgreSQL（問題 3）

| 項目 | RDS for PostgreSQL | Cloud SQL for PostgreSQL | Azure Database for PostgreSQL flexible server |
|---|---|---|---|
| 強制 TLS | 「By default, RDS for PostgreSQL uses and expects all clients to connect using SSL/TLS」；`rds.force_ssl` PG15 以上預設 1、14 以下預設 0，需自訂參數群組並重開機（[來源](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/PostgreSQL.Concepts.General.SSL.html)） | 預設 `ALLOW_UNENCRYPTED_AND_ENCRYPTED`；可選 `ENCRYPTED_ONLY`（[來源](https://docs.cloud.google.com/sql/docs/postgres/instance-settings)） | 「By default, the server enforces secured connectivity」；可設 `require_secure_transport` OFF，文件寫「Don't disable」（[來源](https://learn.microsoft.com/en-us/azure/postgresql/security/security-tls-how-to-connect)） |
| IP 白名單 | 查不到 | 「By default, the public IP address is blocked for all addresses」；Authorized networks 開放（[來源](https://docs.cloud.google.com/sql/docs/postgres/instance-settings)） | 「By default, the firewall blocks all access」；變更可達 5 分鐘（[搜尋摘要](https://learn.microsoft.com/en-us/azure/postgresql/security/security-firewall-rules)，未抓原文） |
| 連線數上限 | 查不到 | 由記憶體自動管理，未給數字；代理池預設 50、最多 5,000 client（[搜尋摘要](https://cloud.google.com/sql/docs/postgres/managed-connection-pooling)） | 依 SKU，如 B2s 為 429、D2s_v3 為 859；保留 15 連線（[來源](https://learn.microsoft.com/en-us/azure/postgresql/configure-maintain/concepts-limits)） |
| 管理帳號 CREATE ROLE | 預設帳號屬 `rds_superuser`，master user 列有 CREATE ROLE（[來源](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.MasterAccounts.html)） | `postgres` 有「CREATEROLE, CREATEDB, and LOGIN」，非 superuser（[來源](https://docs.cloud.google.com/sql/docs/postgres/users)） | 管理角色 azure_pg_admin「cannot be modified by users」（[搜尋摘要](https://learn.microsoft.com/en-us/azure/postgresql/security/security-access-control)） |
| 欄位級 GRANT | 查不到 | 查不到 | 查不到 |
| ALTER ROLE NOLOGIN | 查不到 | 寫「can change the attributes of any user using the ALTER ROLE command」，未列 NOLOGIN | 查不到 |

- Cloud SQL：`cloudsqladmin` 為系統帳號不可改；`cloudsqlsuperuser` 不能建立 superuser 屬性使用者（[來源](https://docs.cloud.google.com/sql/docs/postgres/users)）。
- RDS 文件建議不要在應用程式直接使用 master user（[來源](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.MasterAccounts.html)）。

## 對設計的影響（事實）

- 收件表「只給欄位 INSERT」：三家管理帳號都能建角色，但欄位級 GRANT 與 NOLOGIN 需在各家實例驗證。
- TLS：Cloud SQL 預設允許明文，要收緊需設 `ENCRYPTED_ONLY`；RDS PG14 以下需自訂參數群組。
- 未涵蓋：RDS 白名單與連線數、Airflow 權限需求、dbt 只有 INSERT 的實測。
- 未取得原文：Airflow PostgresOperator 頁（404）、Azure 角色頁 security-manage-roles（404）。
