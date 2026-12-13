"""The compact ablation tests a lossless selector input representation."""
import unittest
import json

from compact import pack


class CompactTest(unittest.TestCase):
    def test_retain_each_cue_quote_time_and_source_id(self):
        sel = {"role": "x", "context": [], "task": "where",
               "states": {"goal": [{"id": "S1", "cue": "a", "sources": ["event-2", "event-5"]}], "other": []},
               "candidates": [{"id": "V2", "time": 5, "quote": "abc"}]}
        alt = json.loads(pack(json.dumps(sel)))
        self.assertEqual(alt["states"], {"goal": [["S1", "a", [2, 5]]], "other": []})
        self.assertEqual(alt["candidates"], [["V2", 5, "abc"]])
        self.assertEqual(alt["task"], "where")
        sel["states"]["goal"][0]["sources"] = ["V2"]
        with self.assertRaises(ValueError):
            pack(json.dumps(sel))
