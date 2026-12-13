"""Tests for retrieval isolation, source links and Appendix B rewards."""
import unittest

from protocol import Archive, assemble, reward


class ProtocolTest(unittest.TestCase):
    def test_delayed_consolidation_preserves_all_windows_and_never_runs_for_direct_reads(self):
        import asyncio
        import json
        from client import MemoryClient
        windows = []

        class Mind:
            async def generate_structured(self, system, user):
                frame = json.loads(user)
                if "records" in frame:
                    windows.append((frame["processed"], [r["id"] for r in frame["records"]]))
                    return {"updates": []}
                if "invalid" in frame["task"]:
                    return dict(tau="ignored", S=["V1"], V=[])
                return dict(tau="no selection", S=[], V=[])

        async def run():
            with MemoryClient(Mind(), policy="adaptive") as client:
                await client.add([dict(role="user", content=f"ticket {n}") for n in range(23)], "u", 1)
                direct = await client.search("Which ticket?", "u", 2)
                self.assertEqual(len(direct), 2)
                self.assertEqual(windows, [])
                self.assertEqual(await client.search("Why ticket?", "u", 2), direct)
                self.assertEqual(client.trace["route"], "empty-to-reader")
                self.assertEqual(await client.search("Why invalid ticket?", "u", 2), [])
                self.assertEqual(client.trace["route"], "rejected")
                self.assertEqual(windows, [(0, list(range(1, 11))), (10, list(range(1, 21))),
                                           (20, list(range(4, 24)))])
        asyncio.run(run())

    def test_adaptive_qa_uses_the_reader_for_literal_questions_and_states_for_inference(self):
        import asyncio
        import json
        from client import MemoryClient

        class Mind:
            async def generate_structured(self, system, user):
                frame = json.loads(user)
                if "records" in frame:
                    return {"updates": [{"dimension": "user.goal", "cue": "exam", "sources": [1]}]}
                if "might" not in frame["task"]:
                    raise AssertionError("Unnecessary selection request")
                return {"tau": "Read the date", "S": ["S1"], "V": []}

        async def run():
            with MemoryClient(Mind(), policy="adaptive") as client:
                await client.add([dict(role="user", content="I have an exam tomorrow"),
                                  dict(role="user", content="I have a red pencil")], "user", 1)
                hits = await client.search("What color is the pencil?", "user", 1)
                self.assertEqual([row["id"] for row in hits], ["2"])
                self.assertEqual(client.trace["route"], "direct")
                hits = await client.search("What might the pencil be for?", "user", 1)
                self.assertEqual([row["id"] for row in hits], ["1"])
                self.assertEqual(client.trace["beyond_candidates"], 1)
                self.assertEqual(client.trace["route"], "active")
        asyncio.run(run())

    def test_bounded_selection_never_repairs_unknown_ids_or_changes_training_rewards(self):
        from protocol import bounded
        sample = dict(states={i: [i] for i in range(1, 11)}, candidates={11: 11},
                      groups={i: "goal" if i < 10 else "event" for i in range(1, 11)})
        overflow = dict(tau="check", S=list(range(1, 11)), V=[11])
        self.assertEqual(bounded(sample, overflow), dict(overflow, S=[1, 2, 3, 4, 5, 6, 7, 8, 10]))
        self.assertEqual(reward(sample, overflow, 4), 0)
        for invalid in (dict(overflow, V=[12]), dict(overflow, S=overflow["S"] + [11]),
                        dict(overflow, S=[1, 1]), {}, None):
            self.assertIsNone(bounded(sample, invalid))

    def test_joined_locomo_citations_and_unresolvable_ids(self):
        from benchmark import evidence_ids
        self.assertEqual(evidence_ids(["D2:09; D3:12 D:7:3", "D"]), {"D2:9", "D3:12", "D7:3", "D"})

    def test_isolation_cutoff_and_time_order(self):
        with Archive() as store:
            store.add("one", "a", 4, "a blue notebook")
            store.add("one", "b", 2, "a green notebook")
            store.add("two", "c", 1, "a red notebook")
            store.add("one", "d", 5, "a purple notebook")
            hits = store.search("one", "notebook", 200, before=5)
            self.assertEqual([x["id"] for x in hits], ["b", "a"])
            self.assertEqual(store.search("one", '"; DROP TABLE histories;', 1), [])
            self.assertEqual(len(store.search("one", "notebook", 1)), 1)

    def test_linked_records_are_not_free_vector_predictions(self):
        sample = {
            "states": {1: ["a", "b"]}, "candidates": {2: "a", 3: "c"},
            "evidence": {"a": 2, "b": 1, "c": 3}, "target": {"S": [1], "V": []}
        }
        exact = {"tau": "Suggest checking", "S": [1], "V": []}
        self.assertEqual(assemble(sample, exact, 16), ["b", "a"])
        self.assertAlmostEqual(reward(sample, exact, 4), 1)
        self.assertAlmostEqual(reward(sample, dict(exact, V=[2]), 4), 0.85)
        self.assertAlmostEqual(reward(sample, dict(exact, S=[]), 0), 0.25)
        self.assertEqual(reward(sample, dict(exact, V=[1]), 4), 0)
        self.assertEqual(reward(sample, dict(exact, S=[True]), 4), 0)
        self.assertEqual(reward(sample, {}, 4), 0)
        self.assertEqual(assemble(sample, dict(exact, V=[2, 3]), 2), ["b", "a"])

    def test_eight_items_per_structured_slot(self):
        sample = dict(states={i: [i] for i in range(1, 11)}, candidates={},
                      groups={i: "goal" if i < 10 else "other" for i in range(1, 11)})
        decision = dict(tau="check", S=list(range(1, 9)) + [10], V=[])
        from protocol import valid
        self.assertTrue(valid(sample, decision))
        self.assertFalse(valid(sample, dict(decision, S=list(range(1, 10)))))
        self.assertFalse(valid(sample, dict(decision, S=[1, 1])))

    def test_dense_retrieval_caches_records_and_uses_cosine(self):
        import asyncio
        from client import MemoryClient
        batches = []

        async def embed(texts):
            batches.append(texts)
            return [[0.5, 1] if "b" in text else [10, 0] if "a" in text else [1, 1] for text in texts]

        async def run():
            with MemoryClient(embed=embed) as client:
                await client.add([dict(role="user", content="a"), dict(role="user", content="b")], "x", 1)
                self.assertEqual([e["id"] for e in await client.search("q", "x", 1)], ["2"])
                self.assertEqual(await client.search("q", "y", 1), [])
                await client.add([dict(role="user", content="c")], "x", 2)
                self.assertEqual([e["id"] for e in await client.search("q", "x", 2)], ["3", "2"])
                self.assertEqual([len(t) for t in batches], [2, 1, 1, 1])

        asyncio.run(run())

    def test_unknown_ids_count_as_no_recall_instead_of_dropping_the_question(self):
        import asyncio
        from client import MemoryClient

        class Mind:
            async def generate_structured(self, system, user):
                if "records" in user:
                    return {"updates": []}
                return {"tau": "invalid state reference", "S": ["V1"], "V": ["V1"]}

        async def run():
            with MemoryClient(Mind()) as client:
                await client.add([{"role": "user", "content": "exam tomorrow"}], "a", timestamp=1)
                self.assertEqual(await client.search("exam", "a"), [])
                self.assertFalse(client.trace["valid"])
        asyncio.run(run())

    def test_offline_mind_resolves_evidence_beyond_top_k(self):
        import asyncio
        from client import MemoryClient

        class Mind:
            async def generate_structured(self, system, user):
                import json
                frame = json.loads(user)
                if "records" in frame:
                    return {"updates": [
                        {"dimension": "role.open_loop", "cue": "invalid", "sources": [1]},
                        {"dimension": "user.goal", "cue": "the exam", "sources": [1]},
                        {"dimension": "user.goal", "cue": "fabricated", "sources": [99]},
                    ]}
                self.assertEqual(len(frame["states"]), 40)
                self.assertEqual(frame["candidates"][0]["quote"], "user: low today")
                self.assertEqual(frame["states"]["user.goal"][0]["id"], "S1")
                self.assertEqual(frame["candidates"][0]["id"], "V2")
                return {"tau": "Check on the exam", "S": ["S1"], "V": []}

            assertEqual = self.assertEqual

        async def run():
            with MemoryClient(Mind()) as client:
                await client.add([{"role": "user", "content": "exam tomorrow"},
                                  {"role": "user", "content": "low today"}], "a", timestamp=1)
                rows = await client.search("low today", "a", top_k=1)
                self.assertEqual(client.trace["rejected_updates"], 2)
                self.assertEqual([r["memory"] for r in rows], ["user: exam tomorrow"])
                self.assertEqual(await client.search("low today", "b", top_k=1), [])
        asyncio.run(run())


if __name__ == "__main__":
    unittest.main()
