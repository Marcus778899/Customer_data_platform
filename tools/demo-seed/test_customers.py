"""Unit tests of customers.py (no database): python3 -m unittest discover -s tools/demo-seed"""
import contextlib
import io
import os
import subprocess
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

import customers as c

NOW = datetime(2026, 12, 25, 12, 0, tzinfo=timezone.utc)


class DatasetTest(unittest.TestCase):
    def setUp(self):
        self.data = c.generate()

    def test_same_data_every_time(self):
        self.assertEqual(self.data, c.generate())

    def test_known_answers(self):
        self.assertEqual(c.answers(self.data), {
            "total": 300, "spent": 90, "lapsed": 118, "complaint": 33, "spent_lapsed": 45, "target": 35,
            "exact_spend": 5, "day90": 5, "never": 20})

    def test_answers_hold_while_the_boundary_customers_are_within_margin(self):
        later = c.BOUNDARY_MARGIN - timedelta(minutes=1)
        shifted = [dict(x, orders=[(age + later, a) for age, a in x["orders"]]) for x in self.data]
        self.assertEqual(c.answers(shifted), c.answers(self.data))

    def test_boundaries(self):
        totals = [sum(a for _, a in x["orders"]) for x in self.data]
        self.assertEqual(totals.count(50000), 5)
        self.assertEqual(totals.count(49999), 5)
        for x in self.data:
            for age, amount in x["orders"]:
                self.assertTrue(timedelta(0) < age <= timedelta(days=350))
                self.assertGreater(amount, 0)
            if x["group"] == "big_day90":
                self.assertEqual(min(age for age, _ in x["orders"]), timedelta(days=90) - c.BOUNDARY_MARGIN)

    def test_identities_are_unique_and_obviously_fake(self):
        emails = [x["identifiers"][0]["value"] for x in self.data]
        self.assertEqual(len(set(emails)), 300)
        self.assertTrue(all(e.endswith("@example.com") for e in emails))
        self.assertEqual({i["type"] for x in self.data for i in x["identifiers"]}, {"EMAIL", "MEMBER_ID"})

    def test_events_are_backfill_and_relative_to_the_run(self):
        sql = c.event_copy(self.data, "b1", NOW)
        rows = sql.splitlines()[1:-1]
        self.assertTrue(all(r.endswith(",true") and r.startswith("b1,DEMO-O-") for r in rows))
        self.assertEqual(sql.splitlines()[-1], "\\.")
        day90 = (NOW - timedelta(days=90) + c.BOUNDARY_MARGIN).isoformat()
        self.assertEqual(sum(day90 in r for r in rows), 5)


class FakeDb(c.Db):
    def __init__(self, state="none", fail_on=None, status="0|0", schema="t"):
        super().__init__(["psql"], "db", "owner")
        self.state, self.fail_on, self.status, self.schema = state, fail_on, status, schema
        self.calls = []

    def run(self, sql, user=None, variables=None, what=""):
        self.calls.append((what, user, sql))
        if what == self.fail_on:
            raise c.SeedError(what)
        if what == "check schema":
            return self.schema
        if what == "look up sender account":
            return self.state
        if what == "create sender account":
            self.state = "sender"
        if what.startswith("check "):
            return self.status
        return ""

    def names(self):
        return [w.split(" (")[0] for w, _, _ in self.calls]


class ImportTest(unittest.TestCase):
    def revoked_after_create(self, db):
        names = db.names()
        return any(n.startswith("REVOKE OF SENDER") for n in names[names.index("create sender account"):])

    def test_sends_as_the_sender_and_revokes(self):
        db = FakeDb()
        c.import_data(db, c.generate(), NOW)
        self.assertEqual([u for w, u, _ in db.calls if w.startswith("send ")], [c.SENDER, c.SENDER])
        self.assertTrue(self.revoked_after_create(db))
        self.assertNotIn("drop previous sender account", db.names())

    def test_rerun_recreates_the_account_and_removes_old_orders(self):
        db = FakeDb(state="sender")
        c.import_data(db, c.generate(), NOW)
        names = db.names()
        self.assertLess(names.index("drop previous sender account"), names.index("remove previous demo orders"))
        self.assertLess(names.index("remove previous demo orders"), names.index("create sender account"))

    def test_revokes_when_sending_fails(self):
        for step in ("send customers", "check profile_upsert", "send orders"):
            db = FakeDb(fail_on=step)
            with self.assertRaises(c.SeedError):
                c.import_data(db, c.generate(), NOW)
            self.assertTrue(self.revoked_after_create(db), step)

    def test_refuses_foreign_role_and_missing_schema(self):
        for db in (FakeDb(state="other"), FakeDb(schema="f")):
            with self.assertRaises(c.SeedError):
                c.import_data(db, c.generate(), NOW)
            self.assertNotIn("create sender account", db.names())

    def test_rejected_rows_and_timeout_fail(self):
        with self.assertRaisesRegex(c.SeedError, "not applied"):
            c.wait_applied(FakeDb(status="0|2"), "event_import", "b")
        ticks = iter([0, 1, 1000])
        with self.assertRaisesRegex(c.SeedError, "still pending"):
            c.wait_applied(FakeDb(status="3|0"), "event_import", "b", sleep=lambda _: None,
                           clock=lambda: next(ticks))


class StateFailsAfterCreate(FakeDb):
    def run(self, sql, user=None, variables=None, what=""):
        if what == "look up sender account" and self.state == "sender":
            raise c.SeedError("psql down")
        return super().run(sql, user=user, variables=variables, what=what)


class CleanupTest(unittest.TestCase):
    def test_failed_state_check_asks_for_manual_revoke(self):
        with self.assertRaisesRegex(c.SeedError, "sender-revoke.sql"):
            c.import_data(StateFailsAfterCreate(), c.generate(), NOW)

    def test_failed_state_check_keeps_the_first_error(self):
        err = io.StringIO()
        with contextlib.redirect_stderr(err), self.assertRaisesRegex(c.SeedError, "^send orders$"):
            c.import_data(StateFailsAfterCreate(fail_on="send orders"), c.generate(), NOW)
        self.assertIn("sender-revoke.sql", err.getvalue())

    def test_only_backfill_events_are_removed(self):
        db = FakeDb()
        c.reset(db)
        sql = [q for w, _, q in db.calls if w == "remove previous demo orders"][0]
        self.assertIn("DELETE FROM event WHERE source_id = :'sender' AND backfill;", sql)

    def test_term_and_hangup_run_the_cleanup(self):
        with mock.patch.object(c.signal, "signal") as register:
            c.exit_on_signals()
        names = [n for n in ("SIGTERM", "SIGHUP") if hasattr(c.signal, n)]
        self.assertEqual([call.args[0] for call in register.call_args_list], [getattr(c.signal, n) for n in names])
        with self.assertRaises(SystemExit):
            register.call_args.args[1](None, None)


class DbTest(unittest.TestCase):
    def test_password_in_stderr_is_not_repeated(self):
        stderr = 'ERROR:  role already exists\nCONTEXT:  SQL statement "CREATE ROLE x PASSWORD \'s3cret\'"\n'
        done = subprocess.CompletedProcess([], 3, "", stderr)
        with mock.patch("subprocess.run", return_value=done), self.assertRaises(c.SeedError) as raised:
            c.Db(["psql"], "db", "owner").run("x", what="create")
        self.assertIn("role already exists", str(raised.exception))
        self.assertNotIn("s3cret", str(raised.exception))

    def test_timeout_is_reported(self):
        with mock.patch("subprocess.run", side_effect=subprocess.TimeoutExpired("psql", 1)):
            with self.assertRaisesRegex(c.SeedError, "cannot run psql"):
                c.Db(["psql"], "db", "owner").run("x", what="step")


class MainTest(unittest.TestCase):
    def test_needs_command_and_settings(self):
        with self.assertRaisesRegex(c.SeedError, "usage"):
            c.main([])
        with mock.patch.dict(os.environ, {"POSTGRES_DB": "", "POSTGRES_USER": "u"}):
            with self.assertRaisesRegex(c.SeedError, "POSTGRES_DB"):
                c.main(["--", "psql"])

    def test_prints_the_answers(self):
        out = io.StringIO()
        with mock.patch.dict(os.environ, {"POSTGRES_DB": "d", "POSTGRES_USER": "u"}), \
                mock.patch.object(c, "import_data", return_value="b1"), contextlib.redirect_stdout(out):
            c.main(["--", "psql"])
        self.assertIn("排除客訴中   35", out.getvalue())


if __name__ == "__main__":
    unittest.main()
