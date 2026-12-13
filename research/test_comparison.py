"""Fail incomplete, duplicated and mismatched comparisons. Test latency accounting offline."""
from copy import deepcopy
import unittest

from compare import compare


class ComparisonTest(unittest.TestCase):
    def test_direct_answer_has_no_selector_in_online_costs(self):
        from panel_metrics import online
        calls = [dict(kind="answer", ms=21, prompt=32, completion=1)]
        result = online([dict(trace=dict(route="direct"), calls=calls),
                         dict(trace=dict(route="active"), calls=calls)], True)
        self.assertEqual(result["metered"], 1)
        self.assertEqual(result["mean_input_tokens"], 32)

    def test_paired_only(self):
        item = dict(question_id="a", question="Where?", mode="active", model="ds", retriever="bm25",
                    cutoff_results={"top_200": {"score": 1}}, retrieved_ids=["4"],
                    trace={"valid": True, "beyond_candidates": 1})
        other = dict(item, mode="control")
        reference = deepcopy(item)
        reference["cutoff_results"]["top_200"]["score"] = 0
        self.assertEqual(compare([item], [other], [reference], 1)["rates"],
                         dict(active=100, control=100, published=0))
        for a, b, p in (([item], [], [reference]), ([item], [other], [reference, reference]),
                        ([item], [dict(other, question="Why?")], [reference]),
                        ([item], [dict(other, model="other")], [reference]),
                        ([other], [item], [reference]), ([item], [other], [])):
            with self.assertRaises(ValueError):
                compare(a, b, p, 1)

    def test_cold_ingestion_and_judging_do_not_enter_online_cost(self):
        from panel_metrics import online
        data = [dict(calls=[dict(kind=kind, ms=10, prompt=23, completion=3)
                            for kind in ("consolidate", "select", "answer", "judge")]),
                dict(calls=[dict(kind="select", ms=12, prompt=22, completion=2)])]
        metrics = online(data, active=True)
        self.assertEqual(metrics["measured"], 1)
        self.assertEqual(metrics["online_ms_median"], 20)
        self.assertEqual(metrics["mean_input_tokens"], 46)
        self.assertEqual(metrics["mean_output_tokens"], 6)
        self.assertEqual(metrics["selection_ms_median"], 11)
