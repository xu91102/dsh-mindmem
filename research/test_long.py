"""Check source alignment and per-question isolation on LongMemEval-S."""
import unittest

from local_long import prepare, measure


class LongTest(unittest.TestCase):
    def test_gold_never_enters_index_and_duplicate_hits_do_not_inflate_recall(self):
        item = dict(question_id="A", question="Where?", haystack_sessions=[
            [dict(role="user", content="test", has_answer=True), dict(role="assistant", content="yes")],
            [dict(role="user", content="note")]], haystack_dates=["2023/01/02 (Mon) 12:00", "2023/01/03 (Tue) 12:00"],
            haystack_session_ids=["secret1", "secret2"], answer_session_ids=["secret1", "secret2"])
        case, sources = prepare(item, 7)
        self.assertNotIn("secret", str(case))
        self.assertNotIn("has_answer", str(case))
        self.assertEqual(case["queries"], {"7": "Where?"})
        top = dict(mindmem=["1", "2"], mem0=["3", "2"])
        scores = measure(item, sources, top)
        self.assertEqual(scores["mindmem@5"], 0.5)
        self.assertEqual(scores["mem0@5"], 1)
        self.assertIsNone(measure(dict(item, question_id="A_abs"), sources, top))
        with self.assertRaises(ValueError):
            measure(item, sources, dict(top, mem0=["2", "2"]))
