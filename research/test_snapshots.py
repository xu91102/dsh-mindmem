"""Raw dialogue reaches only the eligible role before each probe."""
import asyncio
import json
import unittest

from snapshots import build
from train import prepare, fixture
from memreal import probe


class SnapshotTest(unittest.TestCase):
    def test_hidden_or_future_context_and_unknown_fields_cannot_be_supplied(self):
        for bad in ("future", "hidden", "altered", "label", "string_roles"):
            row = fixture()
            frame = row["frame"]
            entry = row["history"][1 if bad == "future" else 0]
            frame["context"] = [{k: entry[k] for k in ("key", "quote", "time")}]
            if bad == "hidden":
                entry["visible_to"] = ["someone else"]
            if bad == "altered":
                frame["context"][0]["quote"] = "not original"
            if bad == "label":
                frame["candidates"][0]["gold"] = "expected answer"
            if bad == "string_roles":
                entry["visible_to"] = "not assistant"
            with self.assertRaises(ValueError, msg=bad):
                prepare(row)

    def test_same_probe_uses_one_visible_timeline_for_smr_and_dqa(self):
        turns = [dict(key=f"k{i}", time=i, speaker="Rin", text=f"record {i}", visible_to=["Kai"])
                 for i in range(25)]
        turns[1]["visible_to"] = ["Rin"]
        turns[1]["text"] = "private detail"
        turns[24]["text"] = "future detail"
        raw = dict(id="p1", user="u", role="Kai", identity="A friendly guide", scene="At work",
                   task="Any news?", cutoff=24, history=list(reversed(turns)), dimension="FR",
                   gold={"label": "private criterion"}, dqa=[dict(task="Where?", answer_points=["hidden answer"])])
        windows, queries = [], []

        class Mind:
            async def generate_structured(self, system, user):
                self.assert_visible(user)
                view = json.loads(user)
                windows.append((len(view["records"]), view["processed"]))
                key = view["records"][-1]["id"]
                return {"updates": [dict(dimension="user.goal", cue="guide", sources=[key])]}

        def visible(text):
            for word in ("private criterion", "private detail", "future detail", "hidden answer"):
                self.assertNotIn(word, str(text))

        async def embed(texts):
            visible(texts)
            if len(texts) == 1:
                queries.append(texts[0])
            return [[1., 0.] for _ in texts]

        mind = Mind()
        mind.assert_visible = visible
        row = asyncio.run(build(raw, mind, embed))
        self.assertEqual(windows, [(10, 0), (20, 10), (20, 20)])
        self.assertEqual(len(row["history"]), 23)
        self.assertEqual(len(row["frame"]["states"]), 40)
        self.assertEqual(len(row["frame"]["candidates"]), 20)
        self.assertEqual([v["key"] for v in row["frame"]["context"]], [f"k{i}" for i in range(14, 24)])
        self.assertEqual(row["dqa"][0]["frame"]["context"], [])
        self.assertIn("record 23", queries[0])
        self.assertNotIn("record 23", queries[1])

        def invoke(role, system, body, limit):
            if role == "JUDGE":
                return 'yes' if limit == 5 else '{"recalled":true,"evidence":"record 23"}'
            visible(body)
            self.assertEqual(body["identity"], "A friendly guide")
            if role == "SELECTOR":
                self.assertEqual(body["states"]["user.goal"][-1]["sources"], ["k23"])
                return '{"tau":"check event","S":[3],"V":[]}'
            self.assertEqual(body["episodes"][0]["key"], "k23")
            return "record 23"

        result = probe(row, "active", invoke)
        self.assertTrue(result["realized"])
        self.assertEqual(result["dqa"], [True])
        self.assertEqual(result["sources"], ["k23"])
