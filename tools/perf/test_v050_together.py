"""together 與 m13：寫入逾時或斷線要算失敗、送出與記到的筆數要相等。用假回應，不需要容器：
python3 -B tools/perf/test_v050_together.py"""
import itertools
import os
import sys
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]

import v050_lib  # noqa: E402
import v050_ruling  # noqa: E402
import v050_run  # noqa: E402

ESTIMATE = {"count": 1, "matched": 3, "excluded": 2, "total": 10}


def patched(module, values, fn):
    original = {name: getattr(module, name) for name in values}
    try:
        for name, value in values.items():
            setattr(module, name, value)
        return fn()
    finally:
        for name, value in original.items():
            setattr(module, name, value)


def every_other_lost():
    """A request() whose odd calls time out."""
    calls = itertools.count()

    def request(method, path, body=None, headers=None, timeout=900):
        if next(calls) % 2:
            raise TimeoutError("timed out")
        return 200, {}, {}, 0.001

    return request


class Admin:
    def raw(self, method, path, body=None):
        time.sleep(0.2)
        return (200, dict(ESTIMATE, active_count=1), 0.2) if "rules" not in path else (201, {"active_count": 1}, 0.2)


def quick_sleep(real=time.sleep):
    return lambda s: real(min(s, 0.3))


class Fast:
    """The time module with the 5 second waits cut short."""
    monotonic = staticmethod(time.monotonic)
    time = staticmethod(time.time)
    sleep = staticmethod(quick_sleep())


class Writes(unittest.TestCase):
    def test_status_of_turns_no_answer_into_a_failure(self):
        def reset(*a, **k):
            raise ConnectionResetError()

        self.assertEqual("error ConnectionResetError",
                         patched(v050_lib, {"request": reset}, lambda: v050_lib.status_of("PUT", "/x", {}, {})))

    def test_paced_keeps_every_call(self):
        def send(i):
            raise ValueError(i)

        with v050_lib.Paced(send, 100) as p:
            time.sleep(0.2)
        self.assertGreater(p.sent, 5)
        self.assertEqual(p.sent, len(p.done))
        self.assertEqual({"error ValueError": p.sent}, v050_lib.status_counts(p.done))

    def test_together_counts_lost_writes(self):
        os.environ["CDP_INGEST_API_KEY"] = "fake"

        def measured():
            return v050_ruling.together([Admin()] * 4, lambda s: s.raw("GET", "/estimate"))

        out = patched(v050_lib, {"request": every_other_lost()},
                      lambda: patched(v050_ruling, {"time": Fast}, measured))
        self.assertEqual(out["writes_sent"], out["writes_recorded"])
        self.assertEqual(out["writes_sent"], sum(out["write_status_all"].values()))
        self.assertGreater(out["write_status_all"]["error TimeoutError"], 0)
        self.assertFalse(out["all_writes_200"])
        self.assertEqual([200] * 4, out["status"])
        self.assertEqual([ESTIMATE] * 4, out["result"])

    def test_m13_counts_lost_writes(self):
        os.environ["CDP_INGEST_API_KEY"] = "fake"
        saved = {}
        values = {"session": lambda role: Admin(), "load": lambda name: {"fields": {"marketing_opt_out": "f"}},
                  "save": saved.__setitem__, "time": Fast}
        patched(v050_lib, {"request": every_other_lost()},
                lambda: patched(v050_run, values, lambda: v050_run.m13(None)))
        out = saved["m13"]
        self.assertEqual(out["writes_sent"], out["writes_recorded"])
        phases = [out["writes_before"], out["writes_during"], out["writes_after"]]
        self.assertEqual(out["writes_sent"], sum(p["writes"] for p in phases))
        self.assertGreater(sum(p["status"].get("error TimeoutError", 0) for p in phases), 0)


if __name__ == "__main__":
    unittest.main()
