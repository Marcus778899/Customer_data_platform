"""v0.5.0 效能量測（docs/perf/v0.5.0.md）。在 tools/perf/compose.yaml 的 run 服務裡跑：

    docker compose ... --profile run run --rm run <步驟> [參數]

步驟照報告開頭的順序；每一步把結果印成 RESULT 行，並存在 results volume。項目編號同量測清單（m3 = 第 3 項）。
"""
import random
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pg
from pg import lit

import v050_jit
import v050_ruling
import v050_seed
from v050_lib import (USERS, Paced, admin_key, connect, consume, env, hot, hot_responses, load, log, percentiles, plans,
                      request, save, session, statements, status_counts, status_of, summarize, timed, wait_until)

READER = "agency_perf"
IDENTIFIERS = ["EMAIL", "PHONE", "MEMBER_ID", "LINE_USER_ID", "DEVICE_ID"]
ATTRIBUTES = (["name", "member_tier", "birthday", "city", "registered_at", "has_open_complaint",
               "marketing_opt_out", "opt_out_small"]
              + ["a%02d" % i for i in range(1, v050_seed.EXTRA_ATTRIBUTES + 1)])
CITIES = ["台北市", "新北市", "桃園市"]
MEMBER_CHECK = r"select exists \(select p\.profile_id"
SUPPRESSION_CHECK = r"select exists\(select 1 from \(select s\.target_value"


def one(c, sql):
    return int(c.scalar(sql))


def normal_customers():
    return load("seed")["expected"]["copies"] * 300


# ------------------------------------------------------------------ seed and upgrade

def wait_v14(c):
    def at_v14():
        try:
            return c.scalar("select max(version::numeric) from flyway_schema_history where success") == "14"
        except pg.PgError:
            return False

    wait_until(at_v14, 600, 2, "flyway to reach V14")
    log("database is at V14")


def temp_bytes(c):
    return one(c, "select temp_bytes from pg_stat_database where datname = current_database()")


def seed(c, size):
    out = v050_seed.seed(c, size)
    save("seed", dict(out, seeded_at=time.time(), temp_bytes=temp_bytes(c)))


def wait_api(limit_s):
    def answering():
        try:
            return request("GET", "/api/v1/settings", timeout=5)[0]
        except OSError:
            return None

    wait_until(answering, limit_s, 2, "the backend to answer")


def upgrade(c):
    wait_api(4 * 3600)
    rows = c.rows("select version, execution_time, success from flyway_schema_history"
                  " where version::numeric > 14 order by installed_rank")
    versions = {"V" + v: {"ms": int(ms), "ok": ok == "t"} for v, ms, ok in rows}
    save("upgrade", {"versions": versions,
                     "total_migration_s": round(sum(v["ms"] for v in versions.values()) / 1000, 2),
                     "database": v050_seed.database_size(c),
                     # temp files written since seed ended = what the migrations (mostly V16) spilled to disk
                     "temp_bytes_during_upgrade": temp_bytes(c) - load("seed")["temp_bytes"],
                     "backfilled": {"field_definition": one(c, "select count(*) from field_definition"),
                                    "event_definition": one(c, "select count(*) from event_definition")}})


# ------------------------------------------------------------------ setup: accounts, dictionary, audiences

def attribute(field, operator, value=None):
    leaf = {"type": "attribute", "field": field, "operator": operator}
    if value is not None:
        leaf["value"] = value
    return leaf


def behavior(occurrence, **more):
    return dict({"type": "behavior", "event": "order_completed", "occurrence": occurrence}, **more)


def segment(segment_id):
    return {"type": "segment", "segment_id": segment_id, "is_member": True}


def tree(node, *exclusions):
    return {"tree": node, "exclusions": [{"type": "segment", "segment_id": e} for e in exclusions]}


def leaves(count, start):
    """Leaves that are all false for every customer, so an OR has to evaluate each one (worst case)."""
    year = {"kind": "RELATIVE", "last": "P365D"}
    return [attribute("a%02d" % (1 + i % v050_seed.EXTRA_ATTRIBUTES), "STARTS_WITH", "zz%d" % i) if i % 2 == 0
            else behavior("COUNT", operator="GT", value=1_000_000_000 + i, time_window=year)
            for i in range(start, start + count)]


def definitions(complaint_id):
    s7 = tree({"op": "AND", "children": [
        behavior("AGGREGATE", aggregation={"function": "SUM", "field": "properties.amount"}, operator="GTE",
                 value=50000, time_window={"kind": "RELATIVE", "last": "P365D"}),
        behavior("LAST_OCCURRED", operator="MORE_THAN_AGO", value="P90D")]}, complaint_id)
    groups = [{"op": "AND", "children": [
        attribute("a%02d" % (i + 1), "STARTS_WITH", "v"),
        attribute("city", "IN", CITIES),
        attribute("member_tier", "EQ", ["NORMAL", "SILVER", "GOLD", "PLATINUM"][i % 4]),
        behavior("COUNT", operator="GTE", value=1 + i % 3, time_window={"kind": "RELATIVE", "last": "P365D"}),
        behavior("LAST_OCCURRED", operator="MORE_THAN_AGO", value="P%dD" % (10 + i * 10))]} for i in range(10)]
    return {"s7": s7,
            "leaf50": tree({"op": "OR", "children": groups}),
            "all": tree(attribute("registered_at", "IS_NOT_NULL")),
            # the audience-entry audience must query orders too, an attribute-only one is far too cheap
            "half": tree({"op": "AND", "children": [
                attribute("city", "IN", CITIES),
                behavior("AGGREGATE", aggregation={"function": "SUM", "field": "properties.amount"}, operator="GTE",
                         value=1, time_window={"kind": "RELATIVE", "last": "P365D"}),
                behavior("LAST_OCCURRED", operator="WITHIN_LAST", value="P365D")]})}


def setup(c):
    for email, role in USERS.values():
        status, js, _, _ = request(
            "POST", "/api/v1/users",
            {"email": email, "display_name": "Perf " + role, "role": role, "password": env("PERF_USER_PASSWORD")},
            {"Authorization": "Bearer " + env("CDP_ADMIN_API_KEY")})
        if status not in (201, 200, 409):
            raise SystemExit("create user: HTTP %d %s" % (status, js))

    admin_key("PATCH", "/api/v1/event-definitions/order_completed", {"status": "ACTIVE", "display_name": "完成訂單"})
    fields = admin_key("GET", "/api/v1/fields?status=ACTIVE,PENDING,DISABLED")["items"]
    by_key = {(f["scope"], f.get("event_name") or "", f["key"]): f["field_id"] for f in fields}
    types = {"has_open_complaint": "BOOLEAN", "marketing_opt_out": "BOOLEAN", "opt_out_small": "BOOLEAN",
             "birthday": "DATE", "registered_at": "DATE"}
    ids = {}
    wanted = [("PROFILE", "", key, types.get(key, "STRING")) for key in ATTRIBUTES]
    wanted.append(("EVENT", "order_completed", "amount", "NUMBER"))
    for scope, event, key, data_type in wanted:
        field_id = by_key.get((scope, event, key))
        if field_id is None:
            raise SystemExit("field %s.%s was not backfilled by V16" % (event or "profile", key))
        admin_key("PATCH", "/api/v1/fields/" + field_id,
                  {"status": "ACTIVE", "display_name": "欄位 " + key, "data_type": data_type,
                   "sensitivity": "INTERNAL"})
        if scope == "PROFILE":
            ids[key] = field_id

    admin = session("admin")

    def create(name, definition):
        return admin.call("POST", "/api/v1/audiences", {"name": name, "definition": definition})["segment_id"]

    complaint = create("perf 客訴中", tree(attribute("has_open_complaint", "EQ", True)))
    audiences = {"complaint": complaint}
    for key, definition in definitions(complaint).items():
        audiences[key] = create("perf " + key, definition)
    # the limit: 50 leaves, a chain of 5 references, 195 leaves when expanded
    inner = create("perf ref5", tree({"op": "OR", "children": leaves(30, 0)}))
    for level in (4, 3, 2, 1):
        inner = create("perf ref%d" % level,
                       tree({"op": "OR", "children": leaves(29, 100 * level) + [segment(inner)]}))
    audiences["limit"] = create("perf limit", tree({"op": "OR", "children": leaves(49, 1000) + [segment(inner)]}))
    save("setup", {"audiences": audiences, "fields": ids})


# ------------------------------------------------------------------ m3: estimate and sample

def m3(c):
    admin = session("admin")
    audiences = load("setup")["audiences"]
    want = load("seed")["expected"]
    age_h = (time.time() - load("seed")["seeded_at"]) / 3600
    out = {"hours_since_seed": round(age_h, 2)}
    if age_h > 23:
        log("WARNING: seeded %.1f h ago; the 'exactly 90 days' group has moved, do not compare with answers()" % age_h)
    expected = {"count": want["target"], "matched": want["spent_lapsed"],
                "excluded": want["spent_lapsed"] - want["target"], "total": want["total"]}

    def counts(response):
        status, js, _ = response
        return {k: js[k] for k in ("count", "matched", "excluded", "total")} if status == 200 else None

    for name in ("s7", "leaf50"):
        base = "/api/v1/audiences/" + audiences[name]
        item = {}
        for what in ("estimate", "sample"):
            def call():
                return admin.raw("GET", "%s/%s" % (base, what))

            first = call()
            timing, runs = hot_responses(call)
            runs = [first] + runs
            item[what] = {"first_s": round(first[2], 3), "status": first[0], "hot": timing,
                          "all_200": all(r[0] == 200 for r in runs)}
            if not item[what]["all_200"]:
                log("WARNING: m3 %s %s: not every call was 200: %s" % (name, what, [r[0] for r in runs]))
            _, found = plans(c, call, r"from profile p")
            item[what]["plan"] = found
            if what == "estimate":
                results = [counts(r) for r in runs]
                answered = [r for r in results if r is not None]
                if answered:
                    item["result"] = answered[0]
                item["same_result_every_run"] = len(answered) == len(runs) and all(r == answered[0] for r in answered)
                if name == "s7":
                    item["expected"] = expected
                    # every run, not just the first: a 503 or a different number in any of them is false
                    item["matches_answers"] = all(r == expected for r in results) if age_h <= 23 else None
        out[name] = item

    sessions = [session("admin") for _ in range(5)]
    with ThreadPoolExecutor(5) as pool:
        results = list(pool.map(
            lambda s: s.raw("GET", "/api/v1/audiences/%s/estimate" % audiences["s7"]), sessions))
    out["five_at_once"] = [{"status": r[0], "s": round(r[2], 3)} for r in results]
    save("m3", out)


# ------------------------------------------------------------------ journeys and probe events

def journey_definition(name, source, *middle):
    """start -> source -> (optional send node) -> end."""
    nodes = [{"id": "start", "type": "StartNode", "config": {}, "outputs": {"next": "src"}},
             dict(source, id="src", outputs={"next": "send" if middle else "end"})]
    nodes += [dict(m, id="send", outputs={"sent": "end", "skipped": "end"}) for m in middle]
    nodes.append({"id": "end", "type": "EndNode", "config": {}, "outputs": {}})
    return {"name": name, "settings": {}, "entry_node": "start", "nodes": nodes}


def event_journey(event_name, audience=None, send=False):
    config = {"event_name": event_name}
    if audience:
        config["profile_filter"] = segment(audience)
    middle = [{"type": "SendMessageNode", "config": {"template_id": "tpl_perf", "channel_id": "ch_perf"}}] if send else []
    definition = journey_definition("perf " + event_name, {"type": "EventSourceNode", "config": config}, *middle)
    return admin_key("POST", "/api/v1/journeys", definition)["journey_id"]


def send_probes(c, event_name, profiles):
    """One event per profile, left for the backend to dispatch; returns the event id prefix once all are done."""
    tag = "P%d" % time.time_ns()
    values = ",".join(
        "(%s,'EXTERNAL_SYSTEM','perf',%s,now(),now(),jsonb_build_object('profile_id',%s),'{}'::jsonb)"
        % (lit("%s-%04d" % (tag, i)), lit(event_name), lit(p)) for i, p in enumerate(profiles))
    c.query("insert into event(event_id, source_type, source_id, name, occurred_at, received_at, identity,"
            " properties) values " + values)
    pending = "select count(*) from event where event_id like %s and dispatched_at is null" % lit(tag + "-%")
    wait_until(lambda: one(c, pending) == 0, 1800, 0.5, "%s events to be dispatched" % event_name)
    return tag


def event_health(c, names):
    r = c.rows("select count(*), count(*) filter (where dispatch_attempts > 0),"
               " count(*) filter (where dispatch_outcome = 'EXHAUSTED') from event where name in (%s)"
               % ",".join(lit(n) for n in names))[0]
    return {"events": int(r[0]), "with_failed_attempts": int(r[1]), "exhausted": int(r[2])}


def stop(admin, journey):
    admin.call("POST", "/api/v1/journeys/%s/stop" % journey, {"reason": "perf done"})


# ------------------------------------------------------------------ m6: audience entry (approve once, rescan)

def rescan(c, journey):
    watch = "audience_watch where journey_id = " + lit(journey)
    c.query("update audience_watch set next_scan_at = now() where journey_id = " + lit(journey))
    start = time.monotonic()
    wait_until(lambda: c.scalar("select next_scan_at > now() + interval '1 minute' from " + watch) == "t",
               1200, 0.2, "the rescan")
    spent = time.monotonic() - start
    failure = c.rows("select scan_failures, last_scan_error from " + watch)[0]
    return {"s_including_up_to_1s_wakeup": round(spent, 2), "scan_failures": int(failure[0]),
            "last_scan_error": failure[1]}


def m6(c):
    editor, admin = session("editor"), session("admin")
    half = load("setup")["audiences"]["half"]
    definition = journey_definition("perf m6", {"type": "AudienceSourceNode", "config": {"segment_id": half}})
    journey = editor.call("POST", "/api/v1/journeys/drafts", {"name": "perf m6"})["journey_id"]
    base = "/api/v1/journeys/" + journey
    saved = editor.call("PUT", base + "/draft", {"revision": 1, "definition": definition, "layout": None})
    status, js, _ = admin.raw("GET", "/api/v1/audiences/%s/estimate" % half)  # may time out (503) at L
    out = {"audience_members": js["count"] if status == 200 else None}
    status, js, spent = admin.raw("GET", base + "/draft/audience-counts")
    out["audience_counts"] = {"status": status, "s": round(spent, 3),
                              "count": js["items"][0]["count"] if status == 200 else None}
    review = editor.call("POST", base + "/draft/submit", {"revision": saved["revision"]})

    (status, js, spent), found = plans(
        c, lambda: admin.raw("POST", "%s/reviews/%s/approve" % (base, review["review_id"]), {}),
        r"insert into audience_watch_member")
    members = one(c, "select count(*) from audience_watch_member where journey_id = " + lit(journey))
    out["approve"] = {"status": status, "s": round(spent, 3), "recorded_members": members, "plan": found}
    if status != 200:
        save("m6", out)
        return

    enrolled = "select count(*) from enrollment_record where journey_id = " + lit(journey)
    result, ms = statements(c, lambda: rescan(c, journey), r"with cur as materialized")
    out["rescan_no_change"] = dict(result, diff_statement_ms=ms)
    _, found = plans(c, lambda: rescan(c, journey), r"with cur as materialized")
    out["rescan_no_change"]["diff_plan"] = found
    out["rescan_no_change"]["enrolled"] = one(c, enrolled)

    # newcomers need an order in the last 365 days, or changing the city does not bring them in
    newcomers = [r[0] for r in c.rows(
        "select profile_id from profile p where attributes ->> 'city' = '高雄市' and profile_id < '01PERF9'"
        " and exists (select 1 from event e where e.identity ->> 'profile_id' = p.profile_id"
        " and e.name = 'order_completed' and e.occurred_at > now() - interval '364 days')"
        " order by profile_id limit 900")]
    if len(newcomers) != 900:
        raise SystemExit("only %d newcomers available" % len(newcomers))
    in_list = ",".join(lit(p) for p in newcomers)
    c.query("update profile set attributes = jsonb_set(attributes, '{city}', '\"台北市\"') where profile_id in (%s)"
            % in_list)
    result, ms = statements(c, lambda: rescan(c, journey), r"with cur as materialized")
    scanned = time.monotonic()
    wait_until(lambda: one(c, enrolled) >= len(newcomers), 900, 0.5, "new enrollments")
    time.sleep(3)
    out["rescan_900_new"] = dict(
        result, diff_statement_ms=ms, newcomers=len(newcomers),
        enrolled_after_scan_s=round(time.monotonic() - scanned - 3, 2), enrolled=one(c, enrolled),
        newcomers_enrolled=one(c, enrolled + " and profile_id in (%s)" % in_list))
    # the journey stays active: round 3 of m5 runs while it rescans
    out["journey_id"] = journey
    save("m6", out)


def stop_probes(c):
    """After an interrupted m5: stop its journeys so that it can be run again."""
    admin = session("admin")
    ids = [r[0] for r in c.rows("select distinct journey_id from journey_definition where status = 'ACTIVE'"
                                " and (nodes::text like %s or nodes::text like %s)"
                                % (lit('%"probe_a"%'), lit('%"probe_b"%')))]
    for journey in ids:
        stop(admin, journey)
    save("stop-probes", {"stopped": len(ids)})


def stop_m6(c):
    """Stop the audience-entry journeys m6 left active (they keep rescanning every few minutes and take resources
    from the later measurements). Not before m5: its third round needs that rescan, and m5 b stops it itself."""
    admin = session("admin")
    active = ("select distinct journey_id from journey_definition where status = 'ACTIVE'"
              " and journey_id in (select journey_id from audience_watch)")
    ids = [r[0] for r in c.rows(active)]
    for journey in ids:
        stop(admin, journey)
    save("stop-m6", {"stopped": len(ids), "still_active": len(c.rows(active))})


# ------------------------------------------------------------------ m5: single-person check during event dispatch

TIMED_OUT_MS = 10_000.0  # CDP_AUDIENCE_QUERY_TIMEOUT: a cancelled statement leaves no duration line


def probe_round(c, event_name, profiles):
    """One round for one group of customers. Every failed dispatch attempt counts as a 10 s sample."""
    tags = []
    _, ms = statements(c, lambda: tags.append(send_probes(c, event_name, profiles)), MEMBER_CHECK)
    r = c.rows("select count(*) filter (where dispatch_attempts > 0), coalesce(sum(dispatch_attempts), 0),"
               " count(*) filter (where dispatch_outcome = 'EXHAUSTED'), max(last_dispatch_error)"
               " from event where event_id like %s" % lit(tags[0] + "-%"))[0]
    item = percentiles(ms + [TIMED_OUT_MS] * int(r[1])) or {"n": 0}
    if item["n"] < len(profiles):
        raise SystemExit("m5: only %d timings caught for %d events: the server log was not read completely"
                         % (item["n"], len(profiles)))
    item.update(events=len(profiles), events_with_failed_attempts=int(r[0]), failed_attempts=int(r[1]),
                exhausted=int(r[2]), last_error=r[3])
    return item


def m5(c, which):
    """which: a (contract section 7 audience) or b (audience at the limits). Restart PostgreSQL before each."""
    name, key = {"a": ("probe_a", "s7"), "b": ("probe_b", "limit")}[which]
    admin = session("admin")
    audiences = load("setup")["audiences"]
    demo = v050_seed.demo_seed()
    customers = demo.generate()
    # two disjoint sets of 200, so that the second audience does not read what the first one warmed
    sample = random.Random(5).sample(range(normal_customers()), 400)
    picked = sample[:200] if which == "a" else sample[200:]
    groups = {"normal": [v050_seed.profile_id(n) for n in picked],
              "heavy": [v050_seed.heavy_id(i) for i in range(v050_seed.HEAVY_CUSTOMERS)]}
    scanned = load("m6").get("journey_id")  # None when approving failed at this size; read before creating anything: a half-done run leaves a second probe journey
    if one(c, "select count(*) from journey_definition where status = 'ACTIVE' and nodes::text like %s"
              % lit('%"' + name + '"%')):
        raise SystemExit("a journey for %s is already active: start again from an empty database" % name)
    journey = event_journey(name, audiences[key])
    out = {group: {} for group in groups}

    def one_round(label):
        for group, profiles in groups.items():
            out[group][label] = probe_round(c, name, profiles)
            log("m5%s %s %s %s" % (which, label, group, out[group][label]))

    one_round("cold")
    one_round("warm")

    stop_rescans, scans = threading.Event(), [0]

    def keep_rescanning():
        own = connect()
        while not stop_rescans.is_set():
            scans[0] += len(own.rows("update audience_watch set next_scan_at = now() where journey_id = %s"
                                     " and next_scan_at > now() + interval '1 minute' returning 1" % lit(scanned)))
            stop_rescans.wait(0.2)
        own.close()

    if scanned:
        thread = threading.Thread(target=keep_rescanning)
        thread.start()
        try:
            one_round("during_rescan")
        finally:
            stop_rescans.set()
            thread.join()
    out["rescans_triggered_in_round_3"] = scans[0]  # 0 = round 3 did not really overlap a rescan

    for group, profiles in groups.items():
        _, found = plans(c, lambda: send_probes(c, name, profiles[:3]), MEMBER_CHECK)
        out[group]["plan"] = found
    out["health"] = event_health(c, [name])
    if which == "a":
        # enrollments of normal customers against what answers() says for the same people
        out["enrolled_normal"] = one(c, "select count(distinct profile_id) from enrollment_record where journey_id = %s"
                                        " and profile_id < '01PERF9'" % lit(journey))
        out["expected_normal"] = sum(demo.answers([customers[n % 300]])["target"] for n in picked)
    stop(admin, journey)
    if which == "b" and scanned:
        stop(admin, scanned)
    save("m5" + which, out)


# ------------------------------------------------------------------ suppressions (m14, m18, m26)

def upload(c, tag, condition):
    """EMAIL suppressions as an upload would leave them, for normal customers n matching the SQL condition."""
    c.query("insert into suppression_import(import_id, id_type, total, added, duplicated, invalid, created_at)"
            " values (%(t)s, 'EMAIL', 0, 0, 0, 0, now());"
            "insert into suppression(suppression_id, target_type, target_value, source, import_id, created_at)"
            " select %(t)s || '-' || n, 'EMAIL', 'c' || lpad(n::text, 9, '0') || '@perf.example.com', 'IMPORT',"
            " %(t)s, now() from generate_series(0, %(max)d) n where %(cond)s"
            % {"t": lit(tag), "max": normal_customers() - 1, "cond": condition})


def suppression_counts(c):
    r = c.rows("select count(*) filter (where lifted_at is null), count(*) filter (where source = 'FIELD'),"
               " (select last_autoanalyze from pg_stat_user_tables where relname = 'suppression') from suppression")[0]
    return {"active_rows": int(r[0]), "from_opt_out_field": int(r[1]), "last_autoanalyze": r[2]}


def suppress(c, level):
    """few: 0.1%. 20pct. 40pct (after 20pct): upload to 37%, wait for autovacuum, then an opt-out field adds 3%."""
    if level == "few":
        upload(c, "PERF-few", "n % 1000 = 7")
        c.query("analyze suppression")
    elif level == "20pct":
        c.query("delete from suppression; delete from suppression_import")
        upload(c, "PERF-20", "n % 5 = 0")
        c.query("analyze suppression")
    elif level == "40pct":
        since = c.scalar("select now()")
        upload(c, "PERF-37", "n % 5 = 1 and n % 100 < 85")
        wait_until(lambda: c.scalar("select last_autoanalyze > %s from pg_stat_user_tables where relname ="
                                    " 'suppression'" % lit(since)) == "t", 600, 5, "autovacuum to analyze suppression")
        admin = session("admin")
        field = load("setup")["fields"]["opt_out_small"]
        status, js, spent = admin.raw("POST", "/api/v1/suppression-rules", {"field_id": field, "values": ["true"]})
        if status != 201:
            raise SystemExit("opt-out rule: HTTP %d %s" % (status, js))
        log("opt-out field added %s rows in %.2fs" % (js.get("active_count"), spent))
    else:
        raise SystemExit("unknown level " + level)
    save("suppress-" + level, suppression_counts(c))


# ------------------------------------------------------------------ m18: export preview

def m18(c, level):
    admin = session("admin")
    segment_id = load("setup")["audiences"]["all"]
    total = load("seed")["expected"]["total"]
    out = {"suppressions": suppression_counts(c)}
    for name, identifiers in (("1_identifier", ["EMAIL"]), ("5_identifiers", IDENTIFIERS)):
        def call():
            return admin.raw("POST", "/api/v1/exports/preview",
                             {"segment_id": segment_id, "identifiers": identifiers})

        first = call()
        timing, runs = hot_responses(call)
        runs = [first] + runs
        item = {"first_s": round(first[2], 3), "status": first[0], "hot": timing,
                "all_200": all(r[0] == 200 for r in runs)}
        results = [{k: js["counts"][k] for k in ("members", "suppressed", "no_identifier", "exported")}
                   if status == 200 else None for status, js, _ in runs]
        answered = [r for r in results if r is not None]
        if answered:
            item["counts"] = answered[0]
        item["same_counts_every_run"] = len(answered) == len(runs) and all(r == answered[0] for r in answered)
        item["members_match"] = all(r is not None and r["members"] == total for r in results)
        if not item["all_200"]:
            log("WARNING: m18 %s: not every call was 200: %s" % (name, [r[0] for r in runs]))
        _, item["plan"] = plans(c, call, r"profile_identifier")
        out[name] = item
    save("m18-" + level, out)


# ------------------------------------------------------------------ m19: build the list

def build_list(admin, segment_id, fields):
    version = admin.call("GET", "/api/v1/audiences/" + segment_id)["version"]
    start = time.monotonic()
    export_id = admin.call("POST", "/api/v1/exports", {
        "segment_id": segment_id, "segment_version": version, "identifiers": IDENTIFIERS,
        "attributes": [fields[k] for k in ATTRIBUTES[:50]]})["export_id"]

    def finished():
        e = admin.call("GET", "/api/v1/exports/" + export_id)["export"]
        return e if e["status"] != "PREPARING" else None

    export = wait_until(finished, 1500, 0.5, "the export")
    return export, round(time.monotonic() - start, 2)


def m19(c):
    admin = session("admin")
    setup_data = load("setup")
    segment_id, fields = setup_data["audiences"]["all"], setup_data["fields"]
    export, spent = build_list(admin, segment_id, fields)
    out = {"export_id": export["export_id"], "status": export["status"], "failure": export["failure"],
           "seconds": spent, "attributes": 50, "identifiers": len(IDENTIFIERS),
           "exported": (export["counts"] or {}).get("exported"),
           "table": c.scalar("select pg_size_pretty(pg_total_relation_size('audience_export_member'))")}
    (again, again_s), found = plans(c, lambda: build_list(admin, segment_id, fields),
                                    r"insert into audience_export_member", min_ms=50)
    out["second_run_with_plan_logging"] = {"status": again["status"], "seconds": again_s}
    out["plan"] = found
    save("m19", out)


# ------------------------------------------------------------------ m26: read the whole list as an outbound account

def read_ways(reader, list_id):
    where = "from outbound.list_member where list_id = " + lit(list_id)
    select = "select identifiers, attributes " + where
    shared = "select shared_at from outbound.list where list_id = " + lit(list_id)
    before = reader.scalar(shared)
    out = {}

    spent, rows = timed(lambda: consume(reader, select))
    out["whole"] = {"rows": rows, "s": round(spent, 2)}
    out["whole_hot"] = hot(lambda: consume(reader, select))

    def cursor():
        reader.query("begin")
        reader.query("declare perf cursor for " + select)
        total, slowest = 0, 0.0
        while True:
            spent, n = timed(lambda: consume(reader, "fetch 5000 from perf"))
            slowest = max(slowest, spent)
            total += n
            if not n:
                break
        reader.query("commit")
        return total, slowest

    spent, (rows, slowest) = timed(cursor)
    out["cursor_5000"] = {"rows": rows, "s": round(spent, 2), "slowest_statement_s": round(slowest, 3)}

    def ranges():
        top = int(reader.scalar("select max(row_no) " + where) or 0)
        total, slowest = 0, 0.0
        for low in range(0, top, 5000):
            spent, n = timed(lambda: consume(reader, "%s and row_no > %d and row_no <= %d" % (select, low, low + 5000)))
            slowest = max(slowest, spent)
            total += n
        return total, slowest

    spent, (rows, slowest) = timed(ranges)
    out["row_no_5000"] = {"rows": rows, "s": round(spent, 2), "slowest_statement_s": round(slowest, 3)}
    out["shared_at_unchanged"] = reader.scalar(shared) == before
    lines = reader.rows("explain (analyze, buffers, timing off) " + select)
    out["whole_plan"] = summarize(0, "\n".join(r[0] for r in lines))["nodes"]
    return out


def m26(c, level):
    """The account agency_perf must exist (tools/outbound/reader-create.sql)."""
    admin = session("admin")
    export_id = load("m19")["export_id"]
    # the script prints a random password once; replace it with the fake one so this container can log in
    c.query("set password_encryption = 'scram-sha-256'")
    c.query("alter role %s password %s" % (READER, lit(env("PERF_USER_PASSWORD"))))
    admin.call("PUT", "/api/v1/exports/%s/readers/%s" % (export_id, READER))
    reader = connect(READER, env("PERF_USER_PASSWORD"))
    out = {"suppressions": suppression_counts(c), **read_ways(reader, export_id)}
    reader.close()
    save("m26-" + level, out)


# ------------------------------------------------------------------ m14: suppression check while sending

def m14(c):
    admin = session("admin")
    journey = event_journey("probe_c", send=True)
    picked = random.Random(14).sample(range(normal_customers()), 200)
    profiles = [v050_seed.profile_id(n) for n in picked]
    done = "select count(*) from delivery_task where journey_id = %s and status <> 'PENDING'" % lit(journey)

    def send(batch, total):
        send_probes(c, "probe_c", batch)
        wait_until(lambda: one(c, done) >= total, 900, 0.5, "deliveries")

    _, ms = statements(c, lambda: send(profiles, 200), SUPPRESSION_CHECK)
    out = {"suppressions": suppression_counts(c), "check": percentiles(ms)}
    _, found = plans(c, lambda: send(profiles[:20], 220), SUPPRESSION_CHECK)
    out["plan"] = found
    out["seq_scan"] = any("Seq Scan" in node for f in found for node in f["nodes"])
    out["delivery_status"] = dict(c.rows("select status, count(*) from delivery_task where journey_id = %s"
                                         " group by 1" % lit(journey)))
    stop(admin, journey)
    save("m14", out)


# ------------------------------------------------------------------ m17: picking the next due row with a skip list

def m17(c):
    n = 10_000
    # due in 2090: the running backend never takes them; the query below passes 2100 as "now"
    c.query("insert into enrollment_record(enrollment_id, journey_id, journey_version, profile_id, status,"
            " current_node_id, wake_type, next_wake_at, trigger_snapshot, enrolled_at, updated_at)"
            " select 'PERF17-' || lpad(g::text, 8, '0'), 'PERF17', 1, '01PERF' || lpad(g::text, 20, '0'),"
            " 'WAITING', 'wait', 'TIMER', timestamptz '2090-01-01' + make_interval(secs => g), '{}', now(), now()"
            " from generate_series(1, %d) g" % n)
    c.query("analyze enrollment_record")
    c.query("prepare pick(timestamptz, jsonb, int) as select * from enrollment_record e where status = 'WAITING'"
            " and next_wake_at is not null and next_wake_at <= $1 and not exists (select 1 from"
            " jsonb_to_recordset($2) as x(id text, wake_at timestamptz) where x.id = e.enrollment_id"
            " and x.wake_at = e.next_wake_at) order by next_wake_at, enrollment_id limit $3 for update skip locked")
    out = {"due": n}
    for skipped in (1000, 10_000):
        excluded = c.scalar(
            "select jsonb_agg(jsonb_build_object('id', enrollment_id, 'wake_at', next_wake_at)) from"
            " (select * from enrollment_record where journey_id = 'PERF17' order by next_wake_at, enrollment_id"
            " limit %d) x" % skipped)
        for limit in (1, 100):
            statement = "execute pick('2100-01-01', %s, %d)" % (lit(excluded), limit)

            def pick():
                c.query("begin")
                rows = len(c.rows(statement))
                c.query("rollback")
                return rows

            item = {"rows": pick(), **hot(pick, 10)}
            c.query("begin")
            lines = c.rows("explain (analyze, buffers, timing off) " + statement)
            c.query("rollback")
            text = "\n".join(r[0] for r in lines if "Output:" not in r[0])
            item["plan"] = [line[:160] for line in summarize(0, text)["nodes"]]
            out["skip_%d_limit_%d" % (skipped, limit)] = item
    c.query("delete from enrollment_record where journey_id = 'PERF17'")
    save("m17", out)


# ------------------------------------------------------------------ m13: customer writes while an opt-out field is set

def m13(c):
    admin = session("admin")
    field = load("setup")["fields"]["marketing_opt_out"]
    headers = {"Authorization": "Bearer " + env("CDP_INGEST_API_KEY")}
    run = int(time.time()) % 100000

    def write(i):
        n = 10 ** 12 + run * 100000 + i
        return status_of("PUT", "/api/v1/profiles/" + v050_seed.profile_id(n),
                         {"identifiers": [{"type": "MEMBER_ID", "value": "W-%d-%d" % (run, i)}],
                          "attributes": {"name": "寫入測試"}}, headers)

    with Paced(write, 20) as paced:
        time.sleep(5)
        body = {"field_id": field, "values": ["true"]}
        preview = admin.raw("POST", "/api/v1/suppression-rules/preview", body)
        began = time.monotonic()
        status, js, spent = admin.raw("POST", "/api/v1/suppression-rules", body)
        ended = time.monotonic()
        time.sleep(5)
    writes = paced.done

    def summary(items):
        ms = sorted((e - s) * 1000 for s, e, _ in items)
        return {"writes": len(items), "status": status_counts(items),
                "median_ms": round(ms[len(ms) // 2], 1) if ms else None,
                "max_ms": round(ms[-1], 1) if ms else None}

    save("m13", {
        "preview": {"status": preview[0], "s": round(preview[2], 3)},
        "create": {"status": status, "s": round(spent, 3),
                   "added": js.get("active_count") if status == 201 else js},
        "writes_sent": paced.sent, "writes_recorded": len(writes),
        "writes_before": summary([w for w in writes if w[1] < began]),
        "writes_during": summary([w for w in writes if w[1] >= began and w[0] <= ended]),
        "writes_after": summary([w for w in writes if w[0] > ended])})


# ------------------------------------------------------------------ together: 4 estimates / 4 previews at once

def under_load(c, probe_journey, profiles, fields, segment_id, measured):
    """Run measured() while a list of segment_id is being built and 5 events a second enter probe_journey."""
    admin = session("admin")
    headers = {"Authorization": "Bearer " + env("CDP_INGEST_API_KEY")}
    run = int(time.time()) % 100000
    enrolled = "select count(*) from enrollment_record where journey_id = " + lit(probe_journey)
    before = one(c, enrolled)

    def event(i):
        return status_of("POST", "/api/v1/events", {
            "event_id": v050_seed.profile_id(2 * 10 ** 12 + run * 100000 + i), "source_type": "EXTERNAL_SYSTEM",
            "source_id": "perf", "name": "probe_together",
            "occurred_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "identity": {"profile_id": next(profiles)}, "properties": {}}, headers)

    with ThreadPoolExecutor(1) as builder:
        with Paced(event, 5) as events:
            began = time.monotonic()
            export = builder.submit(build_list, admin, segment_id, fields)
            out = measured()
            out["export_still_building_when_calls_ended"] = not export.done()
    try:
        done, spent = export.result()
        out["export"] = {"status": done["status"], "failure": done["failure"], "seconds": spent,
                         "exported": (done["counts"] or {}).get("exported")}
    except BaseException as e:  # build_list gives up with SystemExit; keep the numbers already measured
        out["export"] = {"error": str(e)[:300]}
    accepted = sum(1 for x in events.done if x[2] == 202)
    deadline = time.monotonic() + 120
    while one(c, enrolled) - before < accepted and time.monotonic() < deadline:
        time.sleep(1)
    out["events"] = {"sent": events.sent, "recorded": len(events.done), "status": status_counts(events.done),
                     "enrolled": one(c, enrolled) - before,
                     "checked_after_s": round(time.monotonic() - began, 1)}
    return out


def together(c):
    """Question 5 of the ruling with the rewritten SQL: 4 leaf50 estimates at once, then 4 previews with 5
    identifiers, while customers are written, a list of the `half` audience is built and events enter a journey.
    Before any suppression exists. Afterwards check `logs api` for connection pool errors."""
    if c.scalar("select count(*) from suppression") != "0":
        raise SystemExit("there are suppressions already: run together before any of them")
    setup_data = load("setup")
    audiences, fields = setup_data["audiences"], setup_data["fields"]
    four = [session("admin") for _ in range(4)]
    journey = event_journey("probe_together")
    profiles = iter([v050_seed.profile_id(n) for n in random.Random(10).sample(range(normal_customers()), 5000)])
    path = "/api/v1/audiences/%s/estimate" % audiences["leaf50"]
    payload = {"segment_id": audiences["all"], "identifiers": IDENTIFIERS}
    out = {}
    for name, call in (("four_estimates_leaf50", lambda s: s.raw("GET", path)),
                       ("four_previews_5", lambda s: s.raw("POST", "/api/v1/exports/preview", payload))):
        out[name] = under_load(c, journey, profiles, fields, audiences["half"],
                               lambda: v050_ruling.together(four, call))
        log("together %s %s" % (name, out[name]))
    stop(session("admin"), journey)
    out["health"] = event_health(c, ["probe_together"])
    save("together", out)


def sizes(c):
    tables = c.rows("select relname, pg_size_pretty(pg_total_relation_size(relid)) from pg_stat_user_tables"
                    " order by pg_total_relation_size(relid) desc limit 8")
    save("sizes", {"database": v050_seed.database_size(c), "largest_tables": dict(tables)})


def jit(c, label):
    v050_jit.compare(c, label, rescan, journey_definition, build_list)


def jit_single(c):
    v050_jit.single(c, send_probes, event_journey)


def ab(c, label):
    v050_jit.ab(c, label, rescan, journey_definition)


def over(c):
    """How long the calls that hit the time limit really take. Run with compose.long-timeout.yaml."""
    admin = session("admin")
    audiences = load("setup")["audiences"]
    calls = [("estimate %s" % n, "GET", "/api/v1/audiences/%s/estimate" % audiences[n], None) for n in ("s7", "leaf50")]
    calls.append(("sample leaf50", "GET", "/api/v1/audiences/%s/sample" % audiences["leaf50"], None))
    calls += [("preview %d identifiers" % len(i), "POST", "/api/v1/exports/preview",
               {"segment_id": audiences["all"], "identifiers": i}) for i in (["EMAIL"], IDENTIFIERS)]
    out = {"suppressions": suppression_counts(c)}
    for name, method, path, body in calls:
        runs = [admin.raw(method, path, body) for _ in range(3)]
        item = {"status": [r[0] for r in runs], "s": [round(r[2], 2) for r in runs]}
        js = runs[-1][1]
        if runs[-1][0] == 200 and "count" in js:
            item["result"] = {k: js[k] for k in ("count", "matched", "excluded", "total")}
        if runs[-1][0] == 200 and "counts" in js:
            item["result"] = js["counts"]
        out[name] = item
        log("over %s %s" % (name, item))
    save("over", out)


def ruling(c):
    """OUTDATED once the count and preview SQL is rewritten: it converts the old statements and will refuse the new."""
    v050_ruling.run(c, journey_definition)


def jit_check(c):
    v050_jit.check(c)


STEPS = {"ruling": ruling, "together": together, "over": over, "stop-probes": stop_probes, "stop-m6": stop_m6, "jit-single": jit_single, "jit-check": jit_check, "wait-v14": wait_v14, "upgrade": upgrade, "setup": setup, "m3": m3, "m6": m6, "m13": m13,
         "m14": m14, "m17": m17, "m19": m19, "sizes": sizes}
WITH_LEVEL = {"jit": jit, "ab": ab, "suppress": suppress, "m5": m5, "m18": m18, "m26": m26}


def main(argv):
    if argv[:1] and argv[0] not in ("seed", "wait-v14", "upgrade", "sizes"):
        wait_api(600)  # the backend may still be starting after a restart
    if argv[:1] == ["seed"] and argv[1:] in (["S"], ["L"]):
        seed(connect(timeout=6 * 3600), argv[1])
    elif len(argv) == 1 and argv[0] in STEPS:
        STEPS[argv[0]](connect())
    elif len(argv) == 2 and argv[0] in WITH_LEVEL:
        WITH_LEVEL[argv[0]](connect(), argv[1])
    else:
        raise SystemExit("usage: v050_run.py seed S|L | %s | %s <level>" % (" | ".join(STEPS), "|".join(WITH_LEVEL)))


if __name__ == "__main__":
    main(sys.argv[1:])
