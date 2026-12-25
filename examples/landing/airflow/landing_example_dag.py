"""收件區範例 DAG：依序執行 sql/ 的同一批 SQL，再等批次完成。

連線用 Airflow Connection `landing_sender`（Postgres，登入帳號 = 代管方給的送件帳號），
帳密與主機只放在 Airflow 的 Connection 或 Secrets backend，不寫進這個檔案。
Connection 的 Extra 要設 sslmode=verify-full（憑證位置見 ../README.md「連線」）。
本檔不含寫死的帳密或主機；SQL 檔放在 DAG 檔旁的 ../sql/。
"""

from datetime import datetime
from pathlib import Path

from airflow import DAG
from airflow.providers.common.sql.operators.sql import SQLExecuteQueryOperator
from airflow.providers.common.sql.sensors.sql import SqlSensor

SQL_DIR = Path(__file__).resolve().parent.parent / "sql"
CONN_ID = "landing_sender"

with DAG(
    dag_id="landing_example",
    start_date=datetime(2026, 1, 1),
    schedule=None,
    catchup=False,
    template_searchpath=[str(SQL_DIR)],
    tags=["landing"],
) as dag:
    # 重跑整個 DAG = 同一批重送：客戶列 APPLIED（同一位客戶）、事件列 DUPLICATE（不重複寫入）
    profiles = SQLExecuteQueryOperator(
        task_id="write_profiles",
        conn_id=CONN_ID,
        sql="01_profile_upsert.sql",
    )
    events = SQLExecuteQueryOperator(
        task_id="write_events",
        conn_id=CONN_ID,
        sql="02_event_import.sql",
    )
    # 等批次沒有 PENDING（complete）；之後取回彙整
    wait_complete = SqlSensor(
        task_id="wait_batch_complete",
        conn_id=CONN_ID,
        sql="SELECT bool_and(complete) FROM landing.batch_summary WHERE batch_id = 'sql-example'",
        poke_interval=10,
        timeout=600,
        mode="reschedule",
    )

    # 批次完成後取回彙整（rejected、conflict 不為 0 時，到 *_result 查 reason、errors）
    summary = SQLExecuteQueryOperator(
        task_id="check_batch",
        conn_id=CONN_ID,
        sql="03_check_batch.sql",
    )

    profiles >> events >> wait_complete >> summary
