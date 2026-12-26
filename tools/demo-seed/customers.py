#!/usr/bin/env python3
"""Demo data for audiences: 300 fake customers and their orders of the last year, sent through the landing area
(contracts landing.md) as backfill, so that no journey is triggered. Run via `make demo-customers` while the backend
is running (make api-run); it absorbs the landing rows.

Usage: python3 tools/demo-seed/customers.py -- <psql command inside the local PostgreSQL container>
Env (exported by the Makefile from .env): POSTGRES_DB, POSTGRES_USER.

Customers and amounts come from a fixed random seed. Order dates are relative to the run time, so a rerun removes the
previous run's orders (source_id = SENDER only) and imports them again with fresh dates; customers are matched by
identifier and never duplicated. The sender account is created for this run with a random password (never printed)
and revoked afterwards, also on failure (tools/landing/*.sql).
"""
import csv
import io
import json
import os
import random
import signal
import subprocess
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

SEED = 20261225
SENDER = "demo_seed_etl"
ORDER_EVENT = "order_completed"
SPEND_THRESHOLD = 50000
SPEND_WINDOW = timedelta(days=365)
LAPSED_AFTER = timedelta(days=90)
# the "exactly 90 days" customers are dated this much short of 90 days, so they stay out of "more than 90" for a while
BOUNDARY_MARGIN = timedelta(hours=23)
WAIT_SECONDS = 180
PSQL_TIMEOUT = 300
LANDING_SQL = Path(__file__).resolve().parent.parent / "landing"

# (group, customers, spend, recency, open complaint)
GROUPS = [
    ("big_lapsed", 30, "big", "lapsed", False),
    ("big_lapsed_complaint", 10, "big", "lapsed", True),
    ("exact_lapsed", 5, "exact", "lapsed", False),
    ("under_lapsed", 5, "under", "lapsed", False),
    ("big_day90", 5, "big", "day90", False),
    ("big_recent", 35, "big", "recent", False),
    ("big_recent_complaint", 5, "big", "recent", True),
    ("small_lapsed", 60, "small", "lapsed", False),
    ("small_lapsed_complaint", 8, "small", "lapsed", True),
    ("small_recent", 110, "small", "recent", False),
    ("small_recent_complaint", 7, "small", "recent", True),
    ("never", 17, "none", "none", False),
    ("never_complaint", 3, "none", "none", True),
]
CITIES = ["台北市", "新北市", "桃園市", "台中市", "台南市", "高雄市"]
TIERS = ["NORMAL", "NORMAL", "NORMAL", "SILVER", "SILVER", "GOLD", "PLATINUM"]


class SeedError(Exception):
    pass


def between(rng, low, high):
    # only random() is guaranteed to give the same sequence on every Python version
    return low + int(rng.random() * (high - low + 1))


def pick(rng, items):
    return items[between(rng, 0, len(items) - 1)]


def split(rng, total, parts):
    weights = [between(rng, 1, 100) for _ in range(parts)]
    amounts = [total * w // sum(weights) for w in weights]
    amounts[-1] += total - sum(amounts)
    return amounts


def orders_for(rng, spend, recency):
    """List of (age, amount); age = how long before the run the order was placed."""
    if spend == "none":
        return []
    total = {"big": between(rng, 55000, 150000), "exact": SPEND_THRESHOLD,
             "under": SPEND_THRESHOLD - 1, "small": between(rng, 1000, 40000)}[spend]
    count = between(rng, 2, 6)
    if recency == "day90":
        last = LAPSED_AFTER - BOUNDARY_MARGIN
        oldest_from = 91
    else:
        days = between(rng, 100, 300) if recency == "lapsed" else between(rng, 1, 80)
        last = timedelta(days=days)
        oldest_from = days
    ages = [last] + [timedelta(days=between(rng, oldest_from, 350)) for _ in range(count - 1)]
    return list(zip(ages, split(rng, total, count)))


def generate():
    """The same 300 customers and orders every time."""
    rng = random.Random(SEED)
    plan = [g for g in GROUPS for _ in range(g[1])]
    keyed = sorted(((rng.random(), i) for i in range(len(plan))))
    customers = []
    for n, (_, i) in enumerate(keyed, 1):
        group, _, spend, recency, complaint = plan[i]
        code = "C%03d" % n
        customers.append({
            "code": code,
            "group": group,
            "identifiers": [{"type": "EMAIL", "value": "demo-%s@example.com" % code.lower()},
                            {"type": "MEMBER_ID", "value": "DEMO-" + code}],
            "attributes": {
                "name": "示範客戶%03d" % n,
                "member_tier": pick(rng, TIERS),
                "birthday": (date(1960, 1, 1) + timedelta(days=between(rng, 0, 16000))).isoformat(),
                "city": pick(rng, CITIES),
                "registered_at": (date(2019, 1, 1) + timedelta(days=between(rng, 0, 1800))).isoformat(),
                "has_open_complaint": complaint,
            },
            "orders": orders_for(rng, spend, recency),
        })
    return customers


def answers(customers):
    """Counts as the audience conditions see them at the moment of the run (contracts audience.md 4)."""
    def spent(c):
        return sum(a for age, a in c["orders"] if age <= SPEND_WINDOW) >= SPEND_THRESHOLD

    def lapsed(c):
        return bool(c["orders"]) and min(age for age, _ in c["orders"]) > LAPSED_AFTER

    def complaint(c):
        return c["attributes"]["has_open_complaint"]

    def count(predicate):
        return sum(1 for c in customers if predicate(c))

    return {
        "total": len(customers),
        "spent": count(spent),
        "lapsed": count(lapsed),
        "complaint": count(complaint),
        "spent_lapsed": count(lambda c: spent(c) and lapsed(c)),
        "target": count(lambda c: spent(c) and lapsed(c) and not complaint(c)),
        "exact_spend": count(lambda c: sum(a for _, a in c["orders"]) == SPEND_THRESHOLD),
        "day90": count(lambda c: c["group"] == "big_day90"),
        "never": count(lambda c: not c["orders"]),
    }


def to_csv(rows):
    out = io.StringIO()
    csv.writer(out, lineterminator="\n").writerows(rows)
    return out.getvalue()


def dumps(value):
    return json.dumps(value, ensure_ascii=False)


def profile_copy(customers, batch):
    rows = [(batch, dumps(c["identifiers"]), dumps(c["attributes"])) for c in customers]
    return ("COPY landing.profile_upsert (batch_id, identifiers, attributes) FROM STDIN WITH (FORMAT csv);\n"
            + to_csv(rows) + "\\.\n")


def event_copy(customers, batch, now):
    rows = []
    for c in customers:
        for i, (age, amount) in enumerate(c["orders"], 1):
            key = "DEMO-O-%s-%02d" % (c["code"], i)
            rows.append((batch, key, ORDER_EVENT, (now - age).isoformat(), dumps(c["identifiers"]),
                         dumps({"order_id": key, "amount": amount}), "true"))
    return ("COPY landing.event_import (batch_id, external_key, name, occurred_at, identifiers, properties, backfill)"
            " FROM STDIN WITH (FORMAT csv);\n" + to_csv(rows) + "\\.\n")


class Db:
    """psql inside the local PostgreSQL container; SQL goes through stdin."""

    def __init__(self, command, database, owner):
        self.command, self.database, self.owner = command, database, owner

    def run(self, sql, user=None, variables=None, what=""):
        args = self.command + ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-U", user or self.owner,
                               "-d", self.database]
        for name, value in dict(variables or {}, sender=SENDER).items():
            args += ["-v", "%s=%s" % (name, value)]
        try:
            done = subprocess.run(args, input=sql, capture_output=True, encoding="utf-8", errors="replace",
                                  timeout=PSQL_TIMEOUT)
        except (OSError, subprocess.TimeoutExpired) as e:
            raise SeedError("%s: cannot run psql (%s)" % (what, type(e).__name__))
        if done.returncode != 0:
            # only ERROR lines: other lines of stderr can quote the statement that holds the sender password
            errors = [line for line in done.stderr.splitlines() if "ERROR:" in line or "FATAL:" in line]
            raise SeedError("%s failed. %s" % (what, " ".join(errors) or "Is `make infra-up` running?"))
        return done.stdout.strip()

    def script(self, name, what):
        self.run((LANDING_SQL / name).read_text(encoding="utf-8"), what=what)


def sender_state(db):
    return db.run("SELECT coalesce((SELECT CASE WHEN pg_has_role(r.oid, 'cdp_landing_sender', 'MEMBER')"
                  " THEN 'sender' ELSE 'other' END FROM pg_roles r WHERE r.rolname = :'sender'), 'none');\n",
                  what="look up sender account")


def reset(db):
    """Remove what an earlier run left: the sender account (kept NOLOGIN), its landing rows and its events."""
    if db.run("SELECT to_regclass('landing.event_import') IS NOT NULL;\n", what="check schema") != "t":
        raise SeedError("the landing tables do not exist; start the backend once with `make api-run`")
    state = sender_state(db)
    if state == "other":
        raise SeedError("role %s exists and is not a landing sender; not touching it" % SENDER)
    if state == "sender":
        db.script("sender-revoke.sql", "revoke previous sender account")
        db.run('DROP ROLE :"sender";\n', what="drop previous sender account")
    # landing rows first: deleting them waits for an importer that is still working on one
    db.run("BEGIN;\n"
           "DELETE FROM landing.event_import WHERE source_id = :'sender';\n"
           "DELETE FROM landing.profile_upsert WHERE source_id = :'sender';\n"
           "DELETE FROM event WHERE source_id = :'sender' AND backfill;\n"
           "COMMIT;\n", what="remove previous demo orders")


def wait_applied(db, table, batch, sleep=time.sleep, clock=time.monotonic):
    deadline = clock() + WAIT_SECONDS
    sql = ("SELECT count(*) FILTER (WHERE status = 'PENDING'),"
           " count(*) FILTER (WHERE status NOT IN ('PENDING', 'APPLIED'))"
           " FROM landing.%s WHERE source_id = :'sender' AND batch_id = :'batch';\n" % table)
    while True:
        pending, failed = map(int, db.run(sql, variables={"batch": batch}, what="check " + table).split("|"))
        if failed:
            raise SeedError("%d rows of landing.%s were not applied (see status/reason/errors, batch %s)"
                            % (failed, table, batch))
        if not pending:
            return
        if clock() >= deadline:
            raise SeedError("%d rows of landing.%s are still pending after %ds; is the backend running"
                            " (`make api-run`)? Start it and run again." % (pending, table, WAIT_SECONDS))
        sleep(2)


def revoke_sender(db, sent):
    """Take the login of the sender account away. A failed state check must not hide an earlier error."""
    by_hand = "run tools/landing/sender-revoke.sql by hand"
    try:
        leftover = sender_state(db) == "sender"
    except SeedError as e:
        message = "cannot check sender account %s, it may still be able to log in: %s (%s)" % (SENDER, by_hand, e)
        if sent:
            raise SeedError(message)
        print("demo-customers: WARNING: " + message, file=sys.stderr)
        return
    if leftover:
        db.script("sender-revoke.sql", "REVOKE OF SENDER ACCOUNT %s (%s)" % (SENDER, by_hand))


def exit_on_signals():
    """SIGTERM and SIGHUP (closed terminal) must also run the finally block that revokes the sender account."""
    for name in ("SIGTERM", "SIGHUP"):
        if hasattr(signal, name):  # no SIGHUP on Windows
            signal.signal(getattr(signal, name), lambda *_: sys.exit(1))


def import_data(db, customers, now):
    batch = "demo-customers-" + now.strftime("%Y%m%dT%H%M%S")
    reset(db)
    sent = False
    try:
        db.script("sender-create.sql", "create sender account")
        db.run(profile_copy(customers, batch), user=SENDER, what="send customers")
        wait_applied(db, "profile_upsert", batch)
        db.run(event_copy(customers, batch, now), user=SENDER, what="send orders")
        sent = True
    finally:
        revoke_sender(db, sent)
    wait_applied(db, "event_import", batch)
    return batch


def report(a, now):
    local = (now + BOUNDARY_MARGIN).astimezone().strftime("%Y-%m-%d %H:%M %Z")
    return "\n".join([
        "Known answers (order event %s, amount = properties.amount, complaint = has_open_complaint):" % ORDER_EVENT,
        "  客戶總數（本批）                          %d" % a["total"],
        "  近一年消費滿 5 萬                         %d（含剛好 5 萬 %d）" % (a["spent"], a["exact_spend"]),
        "  超過 90 天沒買（不含從沒買過）            %d" % a["lapsed"],
        "  客訴中                                    %d" % a["complaint"],
        "  消費滿 5 萬且超過 90 天沒買               %d" % a["spent_lapsed"],
        "  消費滿 5 萬且超過 90 天沒買，排除客訴中   %d" % a["target"],
        "  剛好 90 天（不算超過 90 天）              %d" % a["day90"],
        "  從沒買過                                  %d" % a["never"],
        "Valid until %s: after that the %d customers at exactly 90 days become 'more than 90 days'." % (local, a["day90"]),
        "Run `make demo-customers` again to refresh the dates.",
    ])


def main(argv):
    if argv[:1] != ["--"] or len(argv) < 2:
        raise SeedError("usage: customers.py -- <psql command>; use `make demo-customers`")
    values = [os.environ.get(name, "") for name in ("POSTGRES_DB", "POSTGRES_USER")]
    if not all(values) or "CHANGE_ME" in values:
        raise SeedError("set POSTGRES_DB and POSTGRES_USER in .env")
    customers = generate()
    now = datetime.now(timezone.utc).replace(microsecond=0)
    batch = import_data(Db(argv[1:], *values), customers, now)
    print("demo-customers: batch %s imported (%d customers, %d orders); sender account %s revoked"
          % (batch, len(customers), sum(len(c["orders"]) for c in customers), SENDER))
    print(report(answers(customers), now))


if __name__ == "__main__":
    exit_on_signals()
    try:
        main(sys.argv[1:])
    except SeedError as e:
        sys.exit("demo-customers: ERROR: %s" % e)
