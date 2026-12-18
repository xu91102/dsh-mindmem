"""Exercise real isolated checks without network access or a model."""
import json
from pathlib import Path
import sys
import tempfile
import unittest

WORKER = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WORKER))
import worker


class Evidence(unittest.TestCase):
    def probe(self, test, detailed=False):
        with tempfile.TemporaryDirectory() as folder:
            src = Path(folder)
            (src / "item.py").write_text("class Item:\n    def render(self): return self.missing\n")
            return worker.observe(src, test, "item.py", detailed)

    def test_reports_missing_attribute_and_local_frame_only(self):
        self.assertEqual(self.probe("from item import Item\nItem().render()"),
                         {"exception": "AttributeError", "line": 2, "member": "missing"})

    def test_limits_assertions_to_shape_and_small_numbers(self):
        self.assertEqual(self.probe("assert 'private' == 'hi'"),
                         {"exception": "AssertionError", "comparison": {
                             "actual": {"type": "str", "length": 7}, "expected": {"type": "str", "length": 2}}})
        self.assertNotIn("847293", json.dumps(self.probe("assert 847293 == 0")))
        self.assertIsNone(self.probe("assert 1 == 1"))

    def test_ignores_a_caught_comparison_on_an_unrelated_assertion(self):
        test = "try:\n    assert 4 == 5\nexcept AssertionError:\n    pass\nassert False"
        self.assertEqual(self.probe(test), {"exception": "AssertionError"})

    def test_reports_only_the_first_difference_category_on_request(self):
        test = "assert ' 👓' == '👓 '"
        self.assertNotIn("firstDifference", self.probe(test)["comparison"])
        self.assertEqual(self.probe(test, True)["comparison"]["firstDifference"],
                         {"offset": 0, "actual": "whitespace", "expected": "text"})
        output = self.probe("assert '👓' == '👓\\n'", True)
        self.assertEqual(output["comparison"]["firstDifference"],
                         {"offset": 1, "actual": "end", "expected": "newline"})
        self.assertNotIn("👓", str(output))
        self.assertNotIn("firstDifference", self.probe("assert 'x'*256 == 'x'*257", True)["comparison"])

    def test_does_not_send_exception_text(self):
        self.assertEqual(self.probe("raise ValueError('private')"), {"exception": "ValueError"})

    def test_selects_related_definitions_from_current_package_only(self):
        with tempfile.TemporaryDirectory() as folder:
            src = Path(folder)
            (src / "src/pkg").mkdir(parents=True)
            (src / "src/pkg/view.py").write_text("def render(node: Node): return str(node)\n")
            (src / "src/pkg/node.py").write_text("class Node:\n    tight = True\n")
            (src / "src/pkg/tests").mkdir()
            (src / "src/pkg/tests/answers.py").write_text("class Node:\n    secret = 1\n")
            (src / "other.py").write_text("class Node:\n    other = 2\n")
            found = worker.snippets(src, "src/pkg/view.py", 1)
            self.assertEqual([e["file"] for e in found], ["src/pkg/node.py"])


if __name__ == "__main__":
    unittest.main()
