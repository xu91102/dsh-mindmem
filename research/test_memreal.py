"""Probe-level checks for blind generation, linked scores and source separation."""
import unittest

from memreal import measure, probe
from train import fixture


class EvaluationTest(unittest.TestCase):
    def test_micro_averages_do_not_weight_a_probe_by_question_count(self):
        rows = [dict(id="a", dimension="FR", realized=True, dqa=[True, True]),
                dict(id="b", dimension="WC", realized=False, dqa=[False]),
                dict(id="c", dimension="RR", realized=True, dqa=[])]
        scores = measure(rows, complete=False)
        self.assertAlmostEqual(scores["SMR"], 200 / 3)
        self.assertAlmostEqual(scores["DQA"], 200 / 3)
        self.assertAlmostEqual(scores["gap"], 200 / 3 - 50)
        self.assertAlmostEqual(scores["realization"], 100.0)
        with self.assertRaises(ValueError):
            measure(rows, complete=True)

    def test_annotation_never_reaches_selector_or_generator(self):
        data = fixture()
        data.update(id="one", dimension="FR", gold={"rubric": "private criterion"}, dqa=[])
        del data["target"]

        def invoke(role, system, body, limit):
            if role == "SELECTOR":
                self.assertNotIn("private criterion", str(body))
                self.assertNotIn("withheld", str(body))
                self.assertEqual(limit, 1536)
                return '{"tau":"Check meeting point","S":[1],"V":[]}'
            if role == "GENERATOR":
                self.assertIn("Meet on Pier 4", str(body))
                self.assertNotIn("private criterion", str(body))
                return "See you on Pier 4."
            self.assertNotIn("active", str(body))
            self.assertIn("private criterion", str(body))
            return '{"recalled":true,"evidence":"Pier 4","reason":"specific meeting point"}'

        self.assertTrue(probe(data, "active", invoke)["realized"])
