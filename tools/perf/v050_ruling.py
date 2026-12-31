"""判定檔 audience-count-timeout.ruling.md 第 1 題「要量什麼」的 5 項。由 v050_run.py 的 ruling 步驟呼叫。

跑之前：後端用 compose.long-timeout.yaml 起（被取消的查詢不會留下計畫）、沒有任何封鎖、重啟過 PostgreSQL。
完整執行計畫原文印在 PLAN-BEGIN／PLAN-END 之間。
"""
import re
import statistics
import threading
import time
from concurrent.futures import ThreadPoolExecutor

from pg import lit

import v050_seed
from v050_lib import connect, env, load, log, request, save, session, timed

IDENTIFIERS = ["EMAIL", "PHONE", "MEMBER_ID", "LINE_USER_ID", "DEVICE_ID"]
COUNT_SQL = r"select count\(\*\) as total, count\(\*\) filter \(where t\.m\)"
PREVIEW_SQL = r"with m as materialized"


def emit(name, text):
    print("PLAN-BEGIN %s\n%s\nPLAN-END %s" % (name, text, name), flush=True)


def logged(c, fn, match):
    """Run fn with auto_explain (timing on); return (fn result, raw text of the slowest matching logged statement)."""
    for setting in ("log_analyze", "log_buffers", "log_timing"):
        c.query("alter system set auto_explain.%s = on" % setting)
    path = c.scalar("select pg_current_logfile()")
    offset = int(c.scalar("select size from pg_stat_file(%s)" % lit(path)))
    c.query("alter system set auto_explain.log_min_duration = 0")
    c.query("select pg_reload_conf()")
    time.sleep(1.0)
    try:
        value = fn()
        time.sleep(1.0)
    finally:
        c.query("alter system set auto_explain.log_min_duration = -1")
        c.query("select pg_reload_conf()")
    size = int(c.scalar("select size from pg_stat_file(%s)" % lit(path)))
    text = c.scalar("select pg_read_file(%s, %d, %d)" % (lit(path), offset, min(size - offset, 40_000_000))) or ""
    found = []
    for entry in re.split(r"\n(?=\d{4}-\d\d-\d\d )", text):
        head = re.search(r"duration: ([0-9.]+) ms +plan:", entry)
        if head and re.search(match, entry):
            found.append((float(head.group(1)), entry[head.end():]))
    if not found:
        raise SystemExit("no logged plan matches " + match)
    return value, max(found)[1]


# the ruling's conversion snippet; the only change is the typed cast inside to_jsonb($n)
def bound(body):
    """auto_explain 的一筆記錄 → 把參數填回去的語句"""
    text = re.search(r"Query Text: (.*?)\n\s*(?:Query Parameters: (.*?)\n|(?=\S.*cost=))", body, re.S)
    values = dict(re.findall(r"\$(\d+) = ('(?:[^']|'')*'|NULL)", text.group(2) or ""))

    def typed(m):
        value = values[m.group(1)]
        if value in ("'t'", "'f'"):
            return "to_jsonb(%s::boolean)" % value
        if re.fullmatch(r"'-?\d+(\.\d+)?'", value):
            return "to_jsonb(%s::numeric)" % value
        return "to_jsonb(%s::text)" % value

    sql = re.sub(r"to_jsonb\(\$(\d+)\)", typed, text.group(1))
    return re.sub(r"\$(\d+)", lambda m: values[m.group(1)], sql)


def count_once(sql):
    head = ("select count(*) as total, count(*) filter (where t.m) as matched,"
            " count(*) filter (where t.m and t.x) as excluded from (select ")
    tail = " as x from profile p) t"
    assert sql.startswith(head) and sql.endswith(tail), sql[:200]
    tree, excluded = sql[len(head):-len(tail)].split(" as m, ")
    return ("select count(*) as total, count(*) filter (where p.m) as matched, count(*) filter (where p.m and "
            + excluded + ") as excluded from (select p.profile_id, p.attributes, " + tree
            + " as m from profile p offset 0) p")


def preview_counts_only(sql):
    out, a = re.subn(r"select distinct on \(i\.profile_id, i\.id_type\).*?i\.id_value collate \"C\"\)",
                     "select i.profile_id, i.id_type, count(*) as n from a join profile_identifier i"
                     " on i.profile_id = a.profile_id group by i.profile_id, i.id_type)", sql, flags=re.S)
    out, b = re.subn(r"select profile_id, jsonb_object_agg\(id_type, id_value\) as identifiers from ids",
                     "select profile_id from ids", out)
    out, d = re.subn(r"select k\.profile_id, k\.identifiers, coalesce\(\(select jsonb_object_agg\(c\.key.*?"
                     r"'\{\}'::jsonb\) as attributes,", "select k.profile_id,", out, flags=re.S)
    assert (a, b, d) == (1, 1, 1), (a, b, d)
    return out


def api(admin, method, path, body=None):
    status, js, spent = admin.raw(method, path, body)
    return {"status": status, "s": round(spent, 2), "json": js}


def four_calls(admin, method, path, body=None):
    runs = [api(admin, method, path, body) for _ in range(4)]
    return {"status": [r["status"] for r in runs], "first_s": runs[0]["s"], "next_s": [r["s"] for r in runs[1:]]}, \
        runs[-1]["json"]


def explain_once(db, sql):
    lines = [r[0] for r in db.rows("explain (analyze, buffers) " + sql)]
    text = "\n".join(lines)
    return float(re.search(r"Execution Time: ([0-9.]+)", text).group(1)) / 1000, text


def old_against_new(db, name, old, new):
    times, plans = {"old": [], "new": []}, {}
    for _ in range(3):
        for which, sql in (("old", old), ("new", new)):
            seconds, plans[which] = explain_once(db, sql)
            times[which].append(round(seconds, 2))
    results = {"old": db.rows(old), "new": db.rows(new)}
    for which in ("old", "new"):
        emit("item4 %s %s" % (name, which), {"old": old, "new": new}[which] + "\n\n" + plans[which])
    item = {"old_s": times["old"], "new_s": times["new"], "same_result": results["old"] == results["new"],
            "result": [str(v)[:400] for v in results["new"][0]],
            "median_faster_pct": round(100 * (1 - statistics.median(times["new"]) / statistics.median(times["old"])), 1),
            "temp_used": {w: "temp read" in plans[w] or "Disk:" in plans[w] for w in plans}}
    log("ruling item4 %s %s" % (name, item))
    return item


def together(admin_sessions, c, call):
    """4 identical calls at once while writing 20 customers per second (as m13 does)."""
    headers = {"Authorization": "Bearer " + env("CDP_INGEST_API_KEY")}
    writes, done = [], threading.Event()
    run = int(time.time()) % 100000

    def write(i):
        n = 10 ** 12 + run * 100000 + i
        start = time.monotonic()
        status = request("PUT", "/api/v1/profiles/" + v050_seed.profile_id(n),
                         {"identifiers": [{"type": "MEMBER_ID", "value": "R-%d-%d" % (run, i)}],
                          "attributes": {"name": "寫入測試"}}, headers, timeout=60)[0]
        writes.append((start, time.monotonic(), status))

    def writer(pool):
        i, due = 0, time.monotonic()
        while not done.is_set():
            pool.submit(write, i)
            i += 1
            due += 0.05
            time.sleep(max(0.0, due - time.monotonic()))

    with ThreadPoolExecutor(64) as pool:
        thread = threading.Thread(target=writer, args=(pool,))
        thread.start()
        try:
            time.sleep(5)
            began = time.monotonic()
            with ThreadPoolExecutor(4) as callers:
                results = list(callers.map(call, admin_sessions))
            ended = time.monotonic()
        finally:
            done.set()
            thread.join()
    during = [(e - s) * 1000 for s, e, _ in writes if e >= began and s <= ended]
    codes = {}
    for _, _, code in writes:
        codes[str(code)] = codes.get(str(code), 0) + 1
    ms = sorted(during)
    return {"status": [r[0] for r in results], "s": [round(r[2], 2) for r in results],
            "writes_during": len(ms), "write_median_ms": round(ms[len(ms) // 2], 1),
            "write_max_ms": round(ms[-1], 1), "write_status_all": codes}


def run(c, journey_definition):
    editor, admin = session("editor"), session("admin")
    audiences = load("setup")["audiences"]
    if c.scalar("select count(*) from suppression") != "0":
        raise SystemExit("there are suppressions already: items 3 to 5 need none")
    out = {}
    statements = {}

    # 1: statement and full plan of the three calls whose seconds are already known
    for name, audience, what in (("estimate s7", "s7", "estimate"), ("estimate leaf50", "leaf50", "estimate"),
                                 ("sample leaf50", "leaf50", "sample")):
        path = "/api/v1/audiences/%s/%s" % (audiences[audience], what)
        result, body = logged(c, lambda: api(admin, "GET", path), r"from profile p")
        statements[name] = body
        emit("item1 " + name, body)
        out["item1 " + name] = {"status": result["status"], "s_with_auto_explain": result["s"]}
        log("ruling item1 %s %s" % (name, out["item1 " + name]))

    # 2: people count before submitting a journey
    journey = editor.call("POST", "/api/v1/journeys/drafts", {"name": "perf ruling"})["journey_id"]
    base = "/api/v1/journeys/" + journey
    definition = journey_definition("perf ruling", {"type": "AudienceSourceNode",
                                                    "config": {"segment_id": audiences["half"]}})
    editor.call("PUT", base + "/draft", {"revision": 1, "definition": definition, "layout": None})
    path = base + "/draft/audience-counts"
    item, js = four_calls(admin, "GET", path)
    item["count"] = js["items"][0]["count"] if item["status"][-1] == 200 else None
    _, body = logged(c, lambda: api(admin, "GET", path), COUNT_SQL)
    statements["audience-counts"] = body
    emit("item2 audience-counts", body)
    out["item2 audience-counts"] = item
    log("ruling item2 %s" % item)

    # 3: export preview without any suppression
    for n, identifiers in ((1, ["EMAIL"]), (5, IDENTIFIERS)):
        payload = {"segment_id": audiences["all"], "identifiers": identifiers}
        item, js = four_calls(admin, "POST", "/api/v1/exports/preview", payload)
        item["counts"] = {k: js["counts"][k] for k in ("members", "suppressed", "no_identifier", "exported")} \
            if item["status"][-1] == 200 else None
        _, body = logged(c, lambda: api(admin, "POST", "/api/v1/exports/preview", payload), PREVIEW_SQL)
        statements["preview %d" % n] = body
        emit("item3 preview %d identifiers" % n, body)
        out["item3 preview %d" % n] = item
        log("ruling item3 preview %d %s" % (n, item))

    # 4: present statement against converted statement, straight on the database
    db = connect()
    db.query("set jit = off")
    for name, key, convert in (("estimate s7", "estimate s7", count_once),
                               ("audience-counts", "audience-counts", count_once),
                               ("preview 5", "preview 5", preview_counts_only)):
        old = bound(statements[key])
        out["item4 " + name] = old_against_new(db, name, old, convert(old))
    db.close()

    # 5: four at once
    four = [session("admin") for _ in range(4)]
    path = "/api/v1/audiences/%s/estimate" % audiences["leaf50"]
    out["item5 four estimates"] = together(four, c, lambda s: s.raw("GET", path))
    log("ruling item5 estimates %s" % out["item5 four estimates"])
    payload = {"segment_id": audiences["all"], "identifiers": IDENTIFIERS}
    out["item5 four previews"] = together(four, c, lambda s: s.raw("POST", "/api/v1/exports/preview", payload))
    log("ruling item5 previews %s" % out["item5 four previews"])
    save("ruling", out)
