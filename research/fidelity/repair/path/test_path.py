"""Run observations inside the same sandbox as a release regression."""
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("worker", Path(__file__).resolve().parents[1] / "worker.py")
worker = importlib.util.module_from_spec(spec)
# This suite exercises the original path format even when launched from a study shell.
with patch.dict("os.environ", clear=True):
    spec.loader.exec_module(worker)


class TraceTest(unittest.TestCase):
    def observe(self, body, test, edit=None, trace=True, order=False):
        with tempfile.TemporaryDirectory() as folder:
            base = Path(folder).resolve()
            (base / "subject.py").write_text(body)
            (base / "caller.py").write_text("from subject import f\n\n\n\n\ndef run():\n    return f(0)\n")
            return worker.observe(base, test, "subject.py", True, trace=trace, edit=edit, order=order)

    def test_cpu_budget_requires_two_matching_candidate_runs(self):
        runner = worker._runner
        error = runner.CpuLimitExceeded
        with patch.object(runner, 'observe', side_effect=error), patch.object(runner, 'run') as plain:
            with self.assertRaises(error):
                runner.checked_regression(None, "", "file")
            plain.assert_not_called()
            for verdict in (True, False):
                plain.return_value = verdict
                with self.assertRaisesRegex(RuntimeError, "only while tracing"):
                    runner.checked_regression(None, "", "file", [1, 1, 1])
            plain.side_effect = RuntimeError("infrastructure")
            with self.assertRaisesRegex(RuntimeError, "infrastructure"):
                runner.checked_regression(None, "", "file", [1, 1, 1])
            plain.side_effect = error
            self.assertEqual(runner.checked_regression(None, "", "file", [1, 1, 1]),
                             {"exception": "CpuLimitExceeded"})

    def test_distinct_invocations_and_observed_branch_outcomes(self):
        code = """def positive(n):
    n += 1
    if n > 0:
        return True
    return False
def both():
    return positive(-2) or positive(1)
"""
        with tempfile.TemporaryDirectory() as folder:
            base = Path(folder).resolve()
            (base / "subject.py").write_text(code)
            fault = worker.observe(base, "from subject import both\nassert not both()", "subject.py",
                                   True, trace=True, frames=True)
        trace = fault["execution"]
        self.assertEqual(trace["lines"][0], 7)
        self.assertEqual([n for n in trace["lines"] if n != 7], [2, 3, 5, 2, 3, 4])
        records = [trace["frames"][0]] + [r for r in trace["frames"] if r["call"] != 1]
        self.assertEqual([row["call"] for row in records], [1, 2, 2, 2, 3, 3, 3])
        self.assertTrue(all(row["parent"] == 1 for row in records[1:]))
        self.assertEqual([records[i]["tests"] for i in (2, 5)], [[False], [True]])
        self.assertEqual(records[2]["changes"], [{"name": "n", "change": "up"}])
        self.assertNotIn("changes", records[4])

    def test_untaken_edit_and_hidden_caller(self):
        body = "def f(x):\n    if not x:\n        return 'private'\n    return 2\n"
        fault = self.observe(body, "from caller import run\nassert run() == 'abc'", [4, 4, 1])
        self.assertEqual(fault["execution"], dict(lines=[2, 3], truncated=False,
                                                  edit=dict(first=4, last=4, inserted=1, reached=False)))
        self.assertNotIn('private', str(fault))
        self.assertEqual(fault["comparison"]["actual"], dict(type="str", length=7))
        self.assertNotIn("execution", self.observe(body, "from caller import run\nassert not run()", trace=False))
        self.assertIsNone(self.observe(body, "from caller import run\nassert run()"))

    def test_reachability_survives_tail_eviction(self):
        body = "def f(x):\n    x += 1\n    for i in range(40):\n        x += i\n    return 1 / 0\n"
        fault = self.observe(body, "from caller import run\nrun()", [2, 4, 1])
        path = fault["execution"]
        self.assertTrue(path["truncated"])
        self.assertTrue(path["edit"]["reached"])
        self.assertEqual(len(path["lines"]), 24)
        self.assertNotIn(2, path["lines"])
        self.assertEqual(path["lines"][-1], fault["line"])

    def test_integer_relations_are_opt_in_and_exclude_names_values_and_custom_operators(self):
        body = ("def f(x):\n    internal = 9134527\n    if internal == x:\n        return x\n"
                "    if x < internal:\n        return None\n")
        test = "from caller import run\nassert run()"
        self.assertNotIn("orders", self.observe(body, test))
        seen = self.observe(body, test, order=True)
        self.assertEqual(seen["orders"], [{"event": 2, "order": "gt"}, {"event": 3, "order": "lt"}])
        self.assertNotIn("internal", str(seen))
        self.assertNotIn("9134527", str(seen))
        self.assertEqual(self.observe(body.replace("9134527", "False"), test, order=True)["orders"], [])

    def test_diagnostic_never_calls_a_user_comparator(self):
        body = ("class Counter(int):\n    def __lt__(self, other):\n        raise RuntimeError\n"
                "def f(x):\n    n = Counter(1)\n    if n == x:\n        return True\n    return False\n")
        seen = self.observe(body, "from caller import run\nassert run()", order=True)
        self.assertEqual(seen["exception"], "AssertionError")
        self.assertEqual(seen["orders"], [])

    def test_order_events_use_tail_positions_after_a_loop(self):
        body = "def f(x):\n    for i in range(50):\n        if i == x:\n            pass\n    return x\n"
        seen = self.observe(body, "from caller import run\nassert run()", order=True)
        self.assertTrue(seen["execution"]["truncated"])
        self.assertTrue(seen["orders"])
        for item in seen["orders"]:
            self.assertEqual(item["order"], "gt")
            self.assertEqual(seen["execution"]["lines"][item["event"] - 1], 3)

    def test_no_execution_for_mismatched_path(self):
        fault = self.observe("def f(x):\n    return x\n", "assert False")
        self.assertEqual(fault["execution"], dict(lines=[], truncated=False))


if __name__ == "__main__":
    unittest.main()
