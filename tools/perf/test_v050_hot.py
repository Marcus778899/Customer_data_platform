"""m3、m18 熱的任何一次失敗都要在 RESULT 看得出來。用假回應，不需要容器：python3 -B tools/perf/test_v050_hot.py"""
import os
import sys
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]

import v050_run  # noqa: E402

GOOD = {"count": 1, "matched": 3, "excluded": 2, "total": 10}
PREVIEW = {"counts": {"members": 10, "suppressed": 0, "no_identifier": 0, "exported": 10}}


class Fake:
    """Answers 200 with `body`, except the calls listed in `odd` (path part, nth call of that path) -> response."""

    def __init__(self, odd):
        self.odd, self.seen = odd, {}

    def raw(self, method, path, body=None):
        key = path.rsplit("/", 2)[-2] + "/" + path.rsplit("/", 1)[-1]
        if body:
            key += "/%d" % len(body["identifiers"])
        nth = self.seen[key] = self.seen.get(key, 0) + 1
        return self.odd.get((key, nth), (200, PREVIEW if body else GOOD, 0.01))


def measured(step, odd, *args):
    saved = {}
    fake = Fake(odd)
    data = {"setup": {"audiences": {"s7": "s7", "leaf50": "leaf50", "all": "all"}},
            "seed": {"seeded_at": time.time(),
                     "expected": {"target": 1, "spent_lapsed": 3, "total": 10}}}
    patches = {"session": lambda role: fake, "load": data.__getitem__, "save": saved.__setitem__,
               "plans": lambda c, fn, match: (None, []), "suppression_counts": lambda c: {}}
    original = {name: getattr(v050_run, name) for name in patches}
    try:
        for name, value in patches.items():
            setattr(v050_run, name, value)
        step(None, *args)
    finally:
        for name, value in original.items():
            setattr(v050_run, name, value)
    return next(iter(saved.values()))


BUSY = (503, {"code": "AUDIENCE_QUERY_TIMEOUT"}, 10.0)


class HotCalls(unittest.TestCase):
    def test_m3_all_good(self):
        out = measured(v050_run.m3, {})
        self.assertEqual([200] * 5, out["s7"]["estimate"]["hot"]["status"])
        self.assertTrue(out["s7"]["estimate"]["all_200"])
        self.assertTrue(out["s7"]["matches_answers"])

    def test_m3_one_hot_503(self):
        # call 1 is the first run, calls 2 to 6 are the hot ones
        out = measured(v050_run.m3, {("s7/estimate", 4): BUSY, ("leaf50/sample", 6): BUSY})
        self.assertEqual([200, 200, 503, 200, 200], out["s7"]["estimate"]["hot"]["status"])
        self.assertFalse(out["s7"]["estimate"]["all_200"])
        self.assertFalse(out["s7"]["matches_answers"])
        self.assertFalse(out["s7"]["same_result_every_run"])
        self.assertFalse(out["leaf50"]["sample"]["all_200"])

    def test_m3_one_hot_wrong_number(self):
        out = measured(v050_run.m3, {("s7/estimate", 3): (200, dict(GOOD, count=2), 0.01)})
        self.assertTrue(out["s7"]["estimate"]["all_200"])
        self.assertFalse(out["s7"]["matches_answers"])

    def test_m18_one_hot_503(self):
        out = measured(v050_run.m18, {("exports/preview/5", 3): BUSY}, "none")
        self.assertTrue(out["1_identifier"]["members_match"])
        self.assertEqual([200, 503, 200, 200, 200], out["5_identifiers"]["hot"]["status"])
        self.assertFalse(out["5_identifiers"]["all_200"])
        self.assertFalse(out["5_identifiers"]["members_match"])

    def test_m18_one_hot_wrong_members(self):
        wrong = {"counts": dict(PREVIEW["counts"], members=9)}
        out = measured(v050_run.m18, {("exports/preview/1", 6): (200, wrong, 0.01)}, "none")
        self.assertTrue(out["1_identifier"]["all_200"])
        self.assertFalse(out["1_identifier"]["members_match"])
        self.assertFalse(out["1_identifier"]["same_counts_every_run"])


if __name__ == "__main__":
    unittest.main()
