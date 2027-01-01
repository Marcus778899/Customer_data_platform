"""v0.5.0 效能量測共用件：資料庫連線、執行計畫擷取、HTTP 用戶端、結果存檔。只在 tools/perf/compose.yaml 的容器裡跑。"""
import http.client
import json
import os
import re
import statistics
import struct
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import pg

RESULTS = "/results"


def log(msg):
    print(time.strftime("%H:%M:%S ") + msg, flush=True)


def env(name):
    value = os.environ.get(name)
    if not value:
        raise SystemExit("environment variable %s is not set (tools/perf/perf.env)" % name)
    return value


def connect(user=None, password=None, timeout=1800):
    return pg.Connection(env("POSTGRES_HOST"), env("POSTGRES_PORT"), user or env("POSTGRES_USER"),
                         password or env("POSTGRES_PASSWORD"), env("POSTGRES_DB"), timeout=timeout)


def consume(c, sql):
    """Run a query and discard rows while reading them (a full list does not fit in memory). Returns row count."""
    c._send(b"Q", sql.encode("utf-8") + b"\0")
    rows, error = 0, None
    while True:
        t, body = c._message()
        if t == b"D":
            rows += 1
        elif t == b"E":
            error = c._error_text(body)
        elif t == b"Z":
            if error:
                raise pg.PgError(error)
            return rows


def timed(fn):
    start = time.monotonic()
    value = fn()
    return time.monotonic() - start, value


def hot(fn, times=5):
    """Median and slowest of `times` runs."""
    spent = [timed(fn)[0] for _ in range(times)]
    return {"median_s": round(statistics.median(spent), 3), "max_s": round(max(spent), 3)}


def hot_responses(call, times=5):
    """hot() for HTTP calls, which do not raise on 503. call() -> (status, json, seconds).
    Returns (timing with every status, the responses) so that the caller can check each of them."""
    runs = [call() for _ in range(times)]
    spent = [r[2] for r in runs]
    return {"median_s": round(statistics.median(spent), 3), "max_s": round(max(spent), 3),
            "status": [r[0] for r in runs]}, runs


def wait_until(check, limit_s, every_s=1.0, what=""):
    deadline = time.monotonic() + limit_s
    while True:
        value = check()
        if value:
            return value
        if time.monotonic() > deadline:
            raise SystemExit("gave up after %ds waiting for %s" % (limit_s, what))
        time.sleep(every_s)


def save(name, data):
    with open(os.path.join(RESULTS, name + ".json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print("RESULT %s %s" % (name, json.dumps(data, ensure_ascii=False)), flush=True)


def load(name):
    with open(os.path.join(RESULTS, name + ".json"), encoding="utf-8") as f:
        return json.load(f)


# ------------------------------------------------------------------ execution plans (auto_explain -> server log)

PLAN_LINE = re.compile(r"(Scan|Join|Nested Loop|Aggregate|Sort Method|SubPlan|InitPlan|Disk:|temp |Gather|Workers|"
                       r"Rows Removed|Modify|Insert on|Delete on|Update on)")


def _plan_setting(c, value):
    c.query("alter system set auto_explain.log_min_duration = %d" % value)
    c.query("select pg_reload_conf()")
    time.sleep(1.0)


def plans(c, fn, match, min_ms=0, top=1, timing=False):
    """Run fn with auto_explain on; return (fn result, the `top` slowest logged statements whose text matches)."""
    c.query("alter system set auto_explain.log_analyze = on")
    c.query("alter system set auto_explain.log_buffers = on")
    c.query("alter system set auto_explain.log_timing = " + ("on" if timing else "off"))
    path = c.scalar("select pg_current_logfile()")
    offset = int(c.scalar("select size from pg_stat_file(%s)" % pg.lit(path)))
    _plan_setting(c, min_ms)
    try:
        value = fn()
        time.sleep(1.0)
    finally:
        _plan_setting(c, -1)
    size = int(c.scalar("select size from pg_stat_file(%s)" % pg.lit(path)))
    size = min(size - offset, 40_000_000)
    text = c.scalar("select pg_read_file(%s, %d, %d)" % (pg.lit(path), offset, size)) or ""
    found = []
    for entry in re.split(r"\n(?=\d{4}-\d\d-\d\d )", text):
        head = re.search(r"duration: ([0-9.]+) ms +plan:", entry)
        if not head:
            continue
        body = entry[head.end():]
        query = body.split("\n\t", 2)
        if re.search(match, body, re.S):
            found.append((float(head.group(1)), body))
    found.sort(key=lambda x: -x[0])
    return value, [summarize(ms, body) for ms, body in found[:top]]


def summarize(ms, body):
    nodes = []
    for line in body.split("\n"):
        if line.lstrip().startswith("Query"):
            continue
        if PLAN_LINE.search(line):
            line = re.sub(r"\(cost=[^)]*\) ", "", line.strip())
            nodes.append(line[:200])
    buffers = re.search(r"Buffers: (.*)", body)
    jit = re.search(r"JIT:\n(.*)", body, re.S)
    return {"ms": ms, "buffers": buffers.group(1) if buffers else None, "nodes": nodes[:45],
            "jit": [line.strip() for line in jit.group(1).split("\n") if line.strip()][:4] if jit else None}


def statements(c, fn, match):
    """Run fn with log_min_duration_statement = 0; return (fn result, bind + execute ms of every statement whose
    text matches). This is what the backend's own prepared statements cost, without auto_explain overhead."""
    path = c.scalar("select pg_current_logfile()")
    offset = int(c.scalar("select size from pg_stat_file(%s)" % pg.lit(path)))
    c.query("alter system set log_min_duration_statement = 0")
    c.query("select pg_reload_conf()")
    time.sleep(1.0)
    try:
        value = fn()
        time.sleep(1.0)
    finally:
        c.query("alter system set log_min_duration_statement = -1")
        c.query("select pg_reload_conf()")
    size = int(c.scalar("select size from pg_stat_file(%s)" % pg.lit(path)))
    if size - offset > 200_000_000:
        raise SystemExit("statement log too large: %d bytes" % (size - offset))
    text = c.scalar("select pg_read_file(%s, %d, %d)" % (pg.lit(path), offset, size - offset)) or ""
    line = re.compile(r"^\S+ \S+ \S+ \[(\d+)\] LOG:  duration: ([0-9.]+) ms  (bind|execute) [^:]*: (.*)$", re.M)
    bound, spent = {}, []
    for pid, ms, phase, query in line.findall(text):
        if not re.search(match, query):
            continue
        if phase == "bind":
            bound[pid] = float(ms)
        else:
            spent.append(round(float(ms) + bound.pop(pid, 0.0), 3))
    return value, spent


def percentiles(ms):
    if not ms:
        return None
    ordered = sorted(ms)
    at = lambda q: ordered[min(len(ordered) - 1, int(q * len(ordered)))]
    return {"n": len(ordered), "median_ms": at(0.5), "p95_ms": at(0.95), "max_ms": ordered[-1]}


# ------------------------------------------------------------------ HTTP

OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def base():
    return "http://api:%s" % env("API_PORT")


def request(method, path, body=None, headers=None, timeout=900):
    """(status, parsed json or None, response headers, seconds)."""
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(base() + path, data=data, method=method)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    start = time.monotonic()
    try:
        r = OPENER.open(req, timeout=timeout)
        status, raw, hdrs = r.status, r.read(), r.headers
    except urllib.error.HTTPError as e:
        status, raw, hdrs = e.code, e.read(), e.headers
    spent = time.monotonic() - start
    try:
        js = json.loads(raw) if raw else None
    except ValueError:
        js = None
    return status, js, hdrs, spent


def status_of(method, path, body, headers, timeout=60):
    """HTTP status, or "error <type>" when no answer came back: a lost request counts as failed, it must not vanish."""
    try:
        return request(method, path, body, headers, timeout=timeout)[0]
    except (OSError, http.client.HTTPException) as e:
        return "error %s" % type(e).__name__


class Paced:
    """`with Paced(send, per_second) as p:` calls send(i) that many times a second in the background until the block
    ends, then waits for all of them. p.sent = calls started; p.done = (start, end, what send returned) of each."""

    def __init__(self, send, per_second):
        self.send, self.every = send, 1.0 / per_second
        self.sent, self.done = 0, []
        self._stop = threading.Event()

    def _call(self, i):
        start = time.monotonic()
        try:
            status = self.send(i)
        except Exception as e:  # anything else would disappear inside the pool
            status = "error %s" % type(e).__name__
        self.done.append((start, time.monotonic(), status))

    def _run(self):
        due = time.monotonic()
        while not self._stop.is_set():
            self._pool.submit(self._call, self.sent)
            self.sent += 1
            due += self.every
            time.sleep(max(0.0, due - time.monotonic()))

    def __enter__(self):
        self._pool = ThreadPoolExecutor(64)
        self._thread = threading.Thread(target=self._run)
        self._thread.start()
        return self

    def __exit__(self, *_):
        self._stop.set()
        self._thread.join()
        self._pool.shutdown(wait=True)
        return False


def status_counts(calls):
    codes = {}
    for _, _, status in calls:
        codes[str(status)] = codes.get(str(status), 0) + 1
    return codes


def ok(status, js, what):
    if status >= 400:
        raise SystemExit("%s returned HTTP %d: %s" % (what, status, json.dumps(js, ensure_ascii=False)[:800]))
    return js or {}


def bearer(key_name, method, path, body=None, what=""):
    status, js, _, _ = request(method, path, body, {"Authorization": "Bearer " + env(key_name)})
    return ok(status, js, what or method + " " + path)


def admin_key(method, path, body=None):
    return bearer("CDP_ADMIN_API_KEY", method, path, body)


class Session:
    """Logged-in user; the session cookie is Secure so Cookie and X-XSRF-TOKEN are carried by hand (auth.md 1.1)."""

    def __init__(self, email):
        self.cookies = {}
        ok(*self._send("POST", "/api/v1/auth/login", {"email": email, "password": env("PERF_USER_PASSWORD")})[:2],
           "login")
        ok(*self._send("GET", "/api/v1/auth/me")[:2], "me")

    def _send(self, method, path, body=None):
        headers = {}
        if self.cookies:
            headers["Cookie"] = "; ".join("%s=%s" % kv for kv in self.cookies.items())
        if method != "GET" and "XSRF-TOKEN" in self.cookies:
            headers["X-XSRF-TOKEN"] = urllib.parse.unquote(self.cookies["XSRF-TOKEN"])
        status, js, hdrs, spent = request(method, path, body, headers)
        for h in hdrs.get_all("Set-Cookie") or []:
            name, _, rest = h.partition("=")
            value = rest.split(";")[0]
            if value:
                self.cookies[name] = value
        return status, js, spent

    def raw(self, method, path, body=None):
        return self._send(method, path, body)

    def call(self, method, path, body=None):
        status, js, _ = self._send(method, path, body)
        return ok(status, js, method + " " + path)


USERS = {"editor": ("perf-editor@example.com", "EDITOR"), "admin": ("perf-admin@example.com", "ADMIN")}


def session(role):
    return Session(USERS[role][0])
