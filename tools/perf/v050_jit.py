"""jit = on / off 對照與「交易內關 JIT」的驗證（docs/perf/v0.5.0.md「JIT 對照」）。由 v050_run.py 的步驟呼叫。

    run jit <on|off>-<none|40pct|build>                整庫設定要先改好並重啟 PostgreSQL 與後端
    run jit-single                                      單人判斷：計畫怎麼選到 JIT、set_config 寫法
    run jit-check                                       後端每條連線有沒有執行 set jit = off（見 check()）
    run ab <標籤>                                       第 3、6 項的熱耗時（交錯量修正前後用，不動資料）
"""
import random
import re
import time

import pg
from pg import lit

import v050_seed
from v050_lib import connect, consume, env, hot, load, log, plans, save, session, statements, timed, wait_until

READER = "agency_perf"
IDENTIFIERS = ["EMAIL", "PHONE", "MEMBER_ID", "LINE_USER_ID", "DEVICE_ID"]


def measured(c, fn, match=None):
    """One unmeasured warm-up, then 5 runs. With jit on, one more run that records what JIT did."""
    fn()
    item = hot(fn)
    if match and c.scalar("show jit") == "on":
        _, found = plans(c, fn, match, timing=True)
        item["jit"] = {"statement_ms": found[0]["ms"], "info": found[0]["jit"]} if found else None
    return item


def m3(c, admin):
    out = {}
    for name in ("s7", "leaf50"):
        for what in ("estimate", "sample"):
            path = "/api/v1/audiences/%s/%s" % (load("setup")["audiences"][name], what)
            out["%s %s" % (what, name)] = measured(c, lambda: admin.call("GET", path), r"from profile p")
            log("jit m3 %s %s %s" % (what, name, out["%s %s" % (what, name)]))
    return out


def m6(c, editor, admin, rescan, journey_definition):
    """Approve 5 new audience-entry journeys (one warm-up first), then force 5 rescans without changes."""
    half = load("setup")["audiences"]["half"]
    definition = journey_definition("perf jit", {"type": "AudienceSourceNode", "config": {"segment_id": half}})
    jit_on = c.scalar("show jit") == "on"
    spent, info, journey = [], None, None
    for i in range(7 if jit_on else 6):
        if journey:
            admin.call("POST", "/api/v1/journeys/%s/stop" % journey, {"reason": "perf"})
        journey = editor.call("POST", "/api/v1/journeys/drafts", {"name": "perf jit"})["journey_id"]
        base = "/api/v1/journeys/" + journey
        saved = editor.call("PUT", base + "/draft", {"revision": 1, "definition": definition, "layout": None})
        review = editor.call("POST", base + "/draft/submit", {"revision": saved["revision"]})

        def approve():
            return admin.call("POST", "%s/reviews/%s/approve" % (base, review["review_id"]), {})

        if i == 6:
            _, found = plans(c, approve, r"insert into audience_watch_member", timing=True)
            info = {"statement_ms": found[0]["ms"], "info": found[0]["jit"]} if found else None
        else:
            seconds = timed(approve)[0]
            if i:
                spent.append(seconds)
    spent.sort()
    out = {"approve": {"median_s": round(spent[2], 3), "max_s": round(spent[-1], 3), "jit": info}}

    diffs = []
    for _ in range(6):
        _, ms = statements(c, lambda: rescan(c, journey), r"with cur as materialized")
        diffs.append(ms[0] / 1000)
    diffs = sorted(diffs[1:])
    out["rescan diff"] = {"median_s": round(diffs[2], 3), "max_s": round(diffs[-1], 3)}
    if jit_on:
        _, found = plans(c, lambda: rescan(c, journey), r"with cur as materialized", timing=True)
        out["rescan diff"]["jit"] = {"statement_ms": found[0]["ms"], "info": found[0]["jit"]} if found else None
    admin.call("POST", "/api/v1/journeys/%s/stop" % journey, {"reason": "perf"})
    log("jit m6 %s" % out)
    return out


def m18(c, admin):
    segment_id = load("setup")["audiences"]["all"]
    out = {}
    for name, identifiers in (("1_identifier", ["EMAIL"]), ("5_identifiers", IDENTIFIERS)):
        out["preview " + name] = measured(c, lambda: admin.call(
            "POST", "/api/v1/exports/preview", {"segment_id": segment_id, "identifiers": identifiers}),
            r"profile_identifier")
        log("jit m18 %s %s" % (name, out["preview " + name]))
    return out


def m19(c, admin, build_list):
    setup_data = load("setup")
    segment_id, fields = setup_data["audiences"]["all"], setup_data["fields"]
    exports = []

    def build():
        export, _ = build_list(admin, segment_id, fields)
        if export["status"] != "READY":
            raise SystemExit("export %s: %s" % (export["status"], export["failure"]))
        exports.append(export["export_id"])

    build()
    item = hot(build)  # includes up to 0.5 s of polling per run
    if c.scalar("show jit") == "on":
        _, found = plans(c, build, r"insert into audience_export_member", min_ms=50, timing=True)
        item["jit"] = {"statement_ms": found[0]["ms"], "info": found[0]["jit"]} if found else None
    save("jit-export", {"export_id": exports[0]})
    log("jit m19 %s" % item)
    return {"build list": item}


def m26(c, admin):
    export_id = load("jit-export")["export_id"]
    c.query("set password_encryption = 'scram-sha-256'")
    c.query("alter role %s password %s" % (READER, lit(env("PERF_USER_PASSWORD"))))
    admin.call("PUT", "/api/v1/exports/%s/readers/%s" % (export_id, READER))
    reader = connect(READER, env("PERF_USER_PASSWORD"))
    select = "select identifiers, attributes from outbound.list_member where list_id = " + lit(export_id)
    consume(reader, select)
    item = hot(lambda: consume(reader, select))
    item["rows"] = consume(reader, select)
    item["jit_setting_of_reader"] = reader.scalar("show jit")
    if item["jit_setting_of_reader"] == "on":
        lines = [r[0] for r in reader.rows("explain (analyze) " + select)]
        start = next((i for i, line in enumerate(lines) if line.strip() == "JIT:"), None)
        item["jit"] = [line.strip() for line in lines[start + 1:]] if start is not None else None
    reader.close()
    log("jit m26 %s" % item)
    return {"read whole list": item}


def compare(c, label, rescan, journey_definition, build_list):
    setting, level = label.split("-")
    if c.scalar("show jit") != setting:
        raise SystemExit("jit is %s: alter database, restart PostgreSQL and the backend first" % c.scalar("show jit"))
    editor, admin = session("editor"), session("admin")
    out = {}
    if level == "none":
        out.update(m3(c, admin))
        out.update(m6(c, editor, admin, rescan, journey_definition))
        out.update(m18(c, admin))
        out.update(m19(c, admin, build_list))
    elif level == "build":
        out.update(m19(c, admin, build_list))
    else:
        out.update(m18(c, admin))
    out.update(m26(c, admin))
    save("jit-" + label, out)


# ------------------------------------------------------------------ single-person check

def capture(c, send_probes, event_journey):
    """The statement the backend really runs for the audience at the limits, with its parameters."""
    journey = event_journey("probe_j", load("setup")["audiences"]["limit"])
    path = c.scalar("select pg_current_logfile()")
    offset = int(c.scalar("select size from pg_stat_file(%s)" % lit(path)))
    statements(c, lambda: send_probes(c, "probe_j", [v050_seed.profile_id(1)]), "x^")
    text = c.scalar("select pg_read_file(%s, %d, 20000000)" % (lit(path), offset))
    found = re.search(r"execute [^:]*: (select exists \(select p\.profile_id[^\n]*)\n[^\n]*DETAIL:  "
                      r"[Pp]arameters: ([^\n]*)", text)
    session("admin").call("POST", "/api/v1/journeys/%s/stop" % journey, {"reason": "perf"})
    params = [value for _, value in re.findall(r"\$(\d+) = (NULL|'(?:[^']|'')*')", found.group(2))]
    return found.group(1), params


def prepared(sql, params):
    c = connect()
    c.query("prepare q as " + sql)
    # the profile id is the last parameter
    return c, lambda profile: "execute q(%s)" % ",".join(params[:-1] + [lit(profile)])


def explain(c, statement):
    lines = [r[0] for r in c.rows("explain (analyze) " + statement)]
    text = "\n".join(lines)
    number = lambda pattern: float(re.search(pattern, text).group(1))
    return {"cost": number(r"cost=[0-9.]+\.\.([0-9.]+)"), "generic": "$1" in text,
            "planning_ms": number(r"Planning Time: ([0-9.]+)"), "execution_ms": number(r"Execution Time: ([0-9.]+)"),
            "jit": "JIT:" in text,
            "jit_info": [line.strip() for line in lines[lines.index("JIT:") + 1:]][:4] if "JIT:" in lines else None}


def how_jit_gets_chosen(sql, params, profiles):
    out = {}
    for mode in ("auto", "force_custom_plan", "force_generic_plan"):
        c, execute = prepared(sql, params)
        c.query("set plan_cache_mode = " + mode)
        out[mode] = {group: [explain(c, execute(p)) for p in ids[:8]] for group, ids in profiles.items()}
        c.close()
    return out


def as_backend(c, execute, profile, jit_off):
    """AudienceMembership.isPinnedMember inside the dispatch transaction, plus the proposed jit lines.
    Returns (ms of the query, settings seen by the next statement of the same transaction)."""
    c.query("begin")
    c.query("savepoint sp")
    before = c.scalar("select current_setting('statement_timeout')")
    jit_before = c.scalar("select current_setting('jit')")
    c.query("select set_config('statement_timeout', '10000', true)")
    if jit_off:
        c.query("select set_config('jit', 'off', true)")
    spent = timed(lambda: c.query(execute(profile)))[0] * 1000
    c.query("select set_config('statement_timeout', %s, true)" % lit(before))
    if jit_off:
        c.query("select set_config('jit', %s, true)" % lit(jit_before))
    c.query("release savepoint sp")
    after = c.rows("select current_setting('jit'), current_setting('statement_timeout')")[0]
    c.query("commit")
    return spent, after


def timings(sql, params, profiles, jit_off, warm_with_jit=False):
    c, execute = prepared(sql, params)
    out = {}
    if warm_with_jit:  # the cached (generic) plan is built while jit is on, then run with jit off
        for p in profiles["normal"][:10]:
            as_backend(c, execute, p, False)
    for group, ids in profiles.items():
        results = [as_backend(c, execute, p, jit_off) for p in ids]
        ms = sorted(r[0] for r in results)
        out[group] = {"n": len(ms), "median_ms": round(ms[len(ms) // 2], 2),
                      "p95_ms": round(ms[int(0.95 * len(ms)) if len(ms) > 20 else -1], 2),
                      "max_ms": round(ms[-1], 2), "over_1s": sum(m > 1000 for m in ms),
                      "settings_after": sorted({"%s/%s" % tuple(r[1]) for r in results})}
    out["generic_plans"] = c.rows("select generic_plans, custom_plans from pg_prepared_statements")[0]
    c.close()
    return out


def restore_checks():
    c = connect()
    show = "select current_setting('jit'), current_setting('statement_timeout')"
    out = {"before": c.rows(show)[0]}
    c.query("begin")
    c.query("savepoint sp")
    c.query("select set_config('jit', 'off', true)")
    c.query("release savepoint sp")
    out["released_without_restoring"] = c.rows(show)[0]
    c.query("rollback")
    c.query("begin")
    c.query("savepoint sp")
    c.query("select set_config('statement_timeout', '100', true)")
    c.query("select set_config('jit', 'off', true)")
    try:
        c.query("select pg_sleep(1)")
        out["timeout"] = "did not fire"
    except pg.PgError as e:
        out["timeout"] = str(e)
    c.query("rollback to savepoint sp")
    out["after_rollback_to_savepoint"] = c.rows(show)[0]
    c.query("commit")
    c.close()
    return out


def single(c, send_probes, event_journey):
    if c.scalar("show jit") != "on":
        raise SystemExit("run with jit = on (the database default)")
    sql, params = capture(c, send_probes, event_journey)
    picked = random.Random(5).sample(range(load("seed")["expected"]["copies"] * 300), 200)
    profiles = {"normal": [v050_seed.profile_id(n) for n in picked],
                "heavy": [v050_seed.heavy_id(i) for i in range(v050_seed.HEAVY_CUSTOMERS)]}
    out = {"parameters": len(params), "plans": how_jit_gets_chosen(sql, params, profiles)}
    save("jit-plans", out["plans"])
    result = {"jit_on": timings(sql, params, profiles, False),
              "set_config_off": timings(sql, params, profiles, True),
              "plan_cached_with_jit_then_set_config_off": timings(sql, params, profiles, True, True),
              "restore": restore_checks()}
    save("jit-single", result)


# ------------------------------------------------------------------ the fix (#492): every backend connection has jit off

def check(c):
    """PostgreSQL cannot show another session's settings, so compare the backend's sessions with the log: run with
    log_min_duration_statement = 0 set BEFORE the backend starts, so each connection's init statement is logged."""
    database_default = c.scalar("show jit")
    admin = session("admin")
    for _ in range(20):
        admin.call("GET", "/api/v1/audiences")
    backends = [r[0] for r in c.rows("select pid from pg_stat_activity where datname = current_database()"
                                     " and application_name = 'PostgreSQL JDBC Driver'")]
    path = c.scalar("select pg_current_logfile()")
    size = int(c.scalar("select size from pg_stat_file(%s)" % lit(path)))
    start = max(0, size - 200_000_000)
    text = c.scalar("select pg_read_file(%s, %d, %d)" % (lit(path), start, size - start))
    c.query("alter system reset log_min_duration_statement")
    c.query("select pg_reload_conf()")
    jit_lines = re.findall(r"\[(\d+)\] LOG: .*?(?:statement|execute [^:]*): ((?:set|reset) jit\b[^\n]*)", text, re.I)
    off = {pid for pid, statement in jit_lines if statement.strip().lower() == "set jit = off"}
    out = {"database_default": database_default, "backend_connections": len(backends),
           "connections_that_ran_set_jit_off": len(set(backends) & off),
           "other_jit_statements": sorted({s for _, s in jit_lines if s.strip().lower() != "set jit = off"})}
    out["pass"] = bool(backends) and set(backends) <= off and not out["other_jit_statements"]
    save("jit-check", out)


def ab(c, label, rescan, journey_definition):
    """Items 3 and 6 only, repeatable on the same data; the backend's jit setting is whatever it was started with."""
    editor, admin = session("editor"), session("admin")
    out = m3(c, admin)
    out.update(m6(c, editor, admin, rescan, journey_definition))
    for item in out.values():
        item.pop("jit", None)
    save("ab-" + label, out)
