"""在 v0.4.0 的 schema（V14）上灌 v0.5.0 量測用的假資料。

客戶與訂單直接用 tools/demo-seed/customers.py 的 300 位假客戶複製 K 份，所以受眾人數 = answers() × K
（另加一位事件特別多的客戶）。訂單以外的事件是瀏覽紀錄，補到指定總數。
"""
import importlib.util
import json
from datetime import timedelta
from pathlib import Path

from pg import lit

from v050_lib import log, timed

SIZES = {
    # copies of the 300 customers, total events (heavy customers included), events of each heavy customer,
    # rows per landing table
    "S": {"copies": 334, "events": 1_000_000, "heavy_events": 10_000, "landing": 100_000},
    "L": {"copies": 3334, "events": 10_000_000, "heavy_events": 100_000, "landing": 1_000_000},
}
HEAVY_CUSTOMERS = 10
EXTRA_ATTRIBUTES = 42  # 6 from demo-seed + 2 opt-out flags + 42 = 50 per customer


def profile_id(n):
    return "01PERF%020d" % n


def heavy_id(i):
    return "01PERF9%019d" % i


def demo_seed():
    path = Path(__file__).resolve().parent.parent / "demo-seed" / "customers.py"
    spec = importlib.util.spec_from_file_location("demo_customers", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def expected(size):
    """Counts the audiences must return."""
    demo = demo_seed()
    copies = SIZES[size]["copies"]
    a = demo.answers(demo.generate())
    total = a["total"] * copies + HEAVY_CUSTOMERS
    return {
        "copies": copies,
        "total": total,
        # the heavy customers spent enough, bought recently and have no complaint
        "spent": a["spent"] * copies + HEAVY_CUSTOMERS,
        "spent_lapsed": a["spent_lapsed"] * copies,
        "target": a["target"] * copies,
        "complaint": a["complaint"] * copies,
        "order_events": sum(len(c["orders"]) for c in demo.generate()) * copies
        + HEAVY_CUSTOMERS * SIZES[size]["heavy_events"],
    }


def seed(c, size):
    demo = demo_seed()
    cfg = SIZES[size]
    copies, events = cfg["copies"], cfg["events"]
    if c.scalar("select max(version::numeric) from flyway_schema_history where success") != "14":
        raise SystemExit("the database is not at V14")
    if c.scalar("select count(*) from profile") != "0":
        raise SystemExit("already seeded; remove the volumes first (down -v)")
    customers = demo.generate()
    want = expected(size)
    steps = {}

    def step(name, sql):
        spent, _ = timed(lambda: c.query(sql))
        steps[name] = round(spent, 1)
        log("seed %s %.1fs" % (name, spent))

    tpl, orders = [], []
    for t, cust in enumerate(customers):
        attrs = dict(cust["attributes"])
        for i in range(1, EXTRA_ATTRIBUTES + 1):
            attrs["a%02d" % i] = "v%02d-%03d" % (i, t)
        tpl.append("(%d,%s::jsonb)" % (t, lit(json.dumps(attrs, ensure_ascii=False))))
        for i, (age, amount) in enumerate(cust["orders"], 1):
            orders.append("(%d,%d,%d,%d)" % (t, i, age // timedelta(seconds=1), amount))
    step("templates",
         "create table perf_tpl(t int primary key, attrs jsonb);"
         "insert into perf_tpl values %s;"
         "create table perf_tpl_order(t int, i int, age_s bigint, amount int);"
         "insert into perf_tpl_order values %s" % (",".join(tpl), ",".join(orders)))

    n_max = copies * len(customers)
    step("profiles",
         "insert into profile(profile_id, attributes, created_at, updated_at)"
         " select '01PERF' || lpad(n::text, 20, '0'),"
         # the two flags are disjoint from each other and from the uploaded suppressions (v050_run.suppress)
         " t.attrs || jsonb_build_object('name', '客戶' || n, 'marketing_opt_out', n %% 10 = 3,"
         " 'opt_out_small', n %% 100 in (2, 7, 12)),"
         " now() - interval '400 days', now() - make_interval(secs => n %% 2592000)"
         " from generate_series(0, %d) n join perf_tpl t on t.t = n %% 300;"
         "insert into profile select '01PERF9' || lpad(i::text, 19, '0'), jsonb_build_object('name', '重度客戶' || i,"
         " 'has_open_complaint', false, 'marketing_opt_out', false, 'opt_out_small', false, 'registered_at',"
         " '2020-01-01', 'city', '台北市', 'member_tier', 'GOLD'), now() - interval '400 days', now()"
         " from generate_series(0, %d) i" % (n_max - 1, HEAVY_CUSTOMERS - 1))
    step("identifiers",
         "insert into profile_identifier(id_type, id_value, profile_id, created_at)"
         " select v.t, v.val, p.profile_id, p.created_at from profile p"
         " cross join lateral (select right(p.profile_id, 9) as n) x"
         " cross join lateral (values ('EMAIL', 'c' || x.n || '@perf.example.com'),"
         " ('PHONE', '+886' || x.n), ('MEMBER_ID', 'PERF-' || x.n), ('LINE_USER_ID', 'Uperf' || x.n),"
         " ('DEVICE_ID', 'dev-' || x.n)) v(t, val) where p.profile_id < '01PERF9'")

    columns = ("insert into event(event_id, source_type, source_id, name, occurred_at, received_at, identity,"
               " properties, dispatched_at, dispatch_outcome)")
    step("order_events",
         columns + " select 'PO' || k || '-' || o.t || '-' || o.i, 'EXTERNAL_SYSTEM', 'perf', 'order_completed',"
         " at, at, jsonb_build_object('profile_id', '01PERF' || lpad((k * 300 + o.t)::text, 20, '0')),"
         " jsonb_build_object('order_id', 'O' || k || '-' || o.t || '-' || o.i, 'amount', o.amount),"
         " at, 'DISPATCHED' from generate_series(0, %d) k cross join perf_tpl_order o"
         " cross join lateral (select now() - make_interval(secs => o.age_s) as at) x" % (copies - 1))
    step("heavy_events",
         columns + " select 'PH' || i || '-' || g, 'EXTERNAL_SYSTEM', 'perf', 'order_completed', at, at,"
         " jsonb_build_object('profile_id', '01PERF9' || lpad(i::text, 19, '0')),"
         " jsonb_build_object('order_id', 'H' || i || '-' || g, 'amount', 10), at, 'DISPATCHED'"
         " from generate_series(0, %d) i cross join generate_series(1, %d) g"
         " cross join lateral (select now() - make_interval(secs => 86400 + g * 200) as at) x"
         % (HEAVY_CUSTOMERS - 1, cfg["heavy_events"]))
    filler = events - want["order_events"]
    step("page_view_events",
         columns + " select 'PV' || g, 'CUSTOMER_BEHAVIOR', 'perf', 'page_view', at, at,"
         " jsonb_build_object('profile_id', '01PERF' || lpad((g %% %d)::text, 20, '0')),"
         " jsonb_build_object('page', '/p/' || (g %% 500), 'session_id', md5(g::text), 'referrer', 'direct',"
         " 'duration_ms', g %% 60000), at, 'DISPATCHED' from generate_series(1, %d) g"
         " cross join lateral (select now() - make_interval(secs => (g::bigint * 7919) %% 31000000) as at) x"
         % (n_max, filler))
    step("landing",
         "insert into landing.profile_upsert(batch_id, source_id, identifiers, attributes, status, profile_id,"
         " processed_at) select 'perf-' || (g / 10000), 'perf_sender',"
         " jsonb_build_array(jsonb_build_object('type', 'MEMBER_ID', 'value', 'PERF-' || g)),"
         " '{\"city\":\"perf\"}', 'APPLIED', '01PERF' || lpad(g::text, 20, '0'), now()"
         " from generate_series(1, %(n)d) g;"
         "insert into landing.event_import(batch_id, source_id, external_key, name, occurred_at, identifiers,"
         " properties, status, profile_id, event_id, processed_at) select 'perf-' || (g / 10000), 'perf_sender',"
         " 'k' || g, 'page_view', now(),"
         " jsonb_build_array(jsonb_build_object('type', 'MEMBER_ID', 'value', 'PERF-' || g)),"
         " '{\"page\":\"/p\"}', 'APPLIED', '01PERF' || lpad(g::text, 20, '0'), 'PV' || g, now()"
         " from generate_series(1, %(n)d) g" % {"n": cfg["landing"]})
    step("drop_templates", "drop table perf_tpl, perf_tpl_order")
    step("vacuum_analyze", "vacuum analyze")

    counts = {t: int(c.scalar("select count(*) from " + t)) for t in
              ("profile", "profile_identifier", "event", "landing.profile_upsert", "landing.event_import")}
    if counts["event"] != events or counts["profile"] != want["total"]:
        raise SystemExit("unexpected counts %s" % counts)
    return {"size": size, "counts": counts, "seconds": steps, "database": database_size(c), "expected": want}


def database_size(c):
    r = c.rows("select pg_size_pretty(pg_database_size(current_database())),"
               " pg_database_size(current_database()), (select pg_size_pretty(sum(size)) from pg_ls_waldir())")[0]
    return {"size": r[0], "bytes": int(r[1]), "wal": r[2]}
