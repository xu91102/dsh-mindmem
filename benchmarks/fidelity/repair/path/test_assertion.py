"""Compare failing assertions independently of the target events in their bodies."""
import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest

spec = importlib.util.spec_from_file_location(
    "checker", Path(__file__).resolve().parents[4] / "plugins/mindmem/runner/check.py")
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)


@unittest.skipUnless(sys.platform == "darwin" and sys.version_info[:2] == (3, 12), "Requires the local checker")
class AssertionTest(unittest.TestCase):
    def compare(self, test, before, after, prelude=""):
        line = 2 + prelude.count("\n")
        with tempfile.TemporaryDirectory() as folder:
            result = checker.check(Path(folder).resolve(), "subject.py",
                                   "def f(x):\n" + prelude + "    return " + before + "\n",
                                   "from subject import f\n" + test, line,
                                   dict(first=line, last=line, replacement="    return " + after))
        self.assertEqual(result["reason"], "regression")
        self.assertNotIn("assertionIndex", str(result))
        self.assertNotIn("private test detail", str(result))
        return result["initial"], result["fault"]

    def test_precomputed_value_then_later_target_call(self):
        test = "v = f(1)\nassert (\n    v\n), 'private test detail'\nassert f(2)"
        initial, fault = self.compare(test, "x == 2", "x == 1")
        self.assertEqual(initial["assertion"], {})
        self.assertNotIn("failure", initial["execution"])
        self.assertEqual(fault["execution"]["failure"], dict(firstEvent=2, moved="later"))
        self.assertNotIn("assertion", fault)

    def test_previous_assertions_events_do_not_belong_to_a_later_failure(self):
        initial, fault = self.compare("v = f(0)\nassert f(1)\nassert v", "False", "x == 1")
        self.assertEqual(initial["execution"]["failure"], dict(firstEvent=2))
        self.assertNotIn("assertion", initial)
        self.assertEqual(fault["assertion"], dict(moved="later"))
        self.assertNotIn("failure", fault["execution"])

    def test_truncated_setup_retains_only_relative_assertion_position(self):
        test = "v = f(1)\nassert v > 0\nassert v > 1\nassert v > 2"
        for expression, direction in [("0", "earlier"), ("x", "same"), ("2", "later")]:
            with self.subTest(direction=direction):
                initial, fault = self.compare(test, "1", expression, "    for _ in range(40):\n        pass\n")
                self.assertTrue(fault["execution"]["truncated"])
                self.assertNotIn("failure", fault["execution"])
                self.assertEqual(initial["assertion"], {})
                self.assertEqual(fault["assertion"], dict(moved=direction))

    def test_truncated_multiline_assertion_keeps_its_first_visible_event(self):
        initial, fault = self.compare("assert (\n    f(0)\n)", "False", "x", "    for _ in range(40):\n        pass\n")
        self.assertTrue(initial["execution"]["truncated"])
        self.assertEqual(initial["execution"]["failure"], dict(firstEvent=1))
        self.assertEqual(fault["execution"]["failure"], dict(firstEvent=1, moved="same"))
        self.assertNotIn("assertion", fault)

    def test_no_traced_calls_never_invents_an_event(self):
        with tempfile.TemporaryDirectory() as folder:
            fault = checker.runner.checked_regression(Path(folder).resolve(), "assert False", "subject.py", [1, 1, 1])
        checker.runner.mark_failure(fault, 0)
        self.assertEqual(fault["execution"]["lines"], [])
        self.assertNotIn("failure", fault["execution"])
        self.assertEqual(fault["assertion"], dict(moved="same"))
        self.assertNotIn("assertionIndex", fault)

    def test_exception_before_an_assertion_has_no_comparable_position(self):
        initial, fault = self.compare("v = f(0)\nassert v[0]", "1 / x", "[]")
        self.assertEqual(initial["exception"], "ZeroDivisionError")
        self.assertNotIn("assertion", initial)
        self.assertEqual(fault["exception"], "IndexError")
        self.assertEqual(fault["assertion"], {})
        self.assertNotIn("failure", fault["execution"])

    def test_ambiguous_site_stays_unmarked(self):
        for fault in self.compare("v = f(0)\nassert v; assert False", "False", "True"):
            self.assertNotIn("assertion", fault)
            self.assertNotIn("failure", fault["execution"])


if __name__ == "__main__":
    unittest.main()
