"""Repeat selection only with a shorter serialization of the same state and episodes."""
import argparse
import asyncio
import json
import random
from pathlib import Path

from budget import Ledger
from client import SELECT, MemoryClient
from run_public import Provider, ingest


def pack(user):
    """Encode all state references and candidate details in column order."""
    view = json.loads(user)
    view["layout"] = dict(states=["id", "cue", "event_numbers"], candidates=["id", "time", "quote"])
    for group, slots in view["states"].items():
        view["states"][group] = [
            [s["id"], s["cue"], [int(key.removeprefix("event-")) for key in s["sources"]]]
            for s in slots
        ]
    view["candidates"] = [[r["id"], r["time"], r["quote"]] for r in view["candidates"]]
    return json.dumps(view, separators=(",", ":"), ensure_ascii=False)


class Compact:
    """Require a cached history. The ablation cannot change the consolidator's decisions."""

    def __init__(self, provider):
        self.provider = provider

    async def generate_structured(self, system, user):
        if system == SELECT:
            return await self.provider.generate_structured(system, pack(user))
        available = self.provider.remaining
        self.provider.remaining = 0
        try:
            return await self.provider.generate_structured(system, user)
        finally:
            self.provider.remaining = available


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ["data", "output", "panel", "original", "ledger"]:
        parser.add_argument(name, type=Path)
    parser.add_argument("--max-new-requests", type=int, required=True)
    parser.add_argument("--shard", type=int, choices=range(2), required=True)
    args = parser.parse_args()
    panel = json.loads(args.panel.read_bytes())
    rng = random.Random(261116224)
    stems = [s for i in range(10) for s in rng.sample([s for s in panel if s.startswith(f"{i}-")], 4)]
    dest = args.output / "compact"
    dest.mkdir(exist_ok=True)
    data = json.loads((args.data / "locomo.json").read_bytes())
    llm = Provider(args.output / "responses", 20, Ledger(args.ledger, args.max_new_requests))
    for stem in stems[args.shard::2]:
        path = dest / (stem + ".json")
        if path.exists():
            continue
        i, q = map(int, stem.split("-"))
        item = data[i]
        original = json.loads((args.original / path.name).read_bytes())
        query = item["qa"][q]["question"]
        if original["question"] != query or original["model"] != llm.model:
            raise ValueError("Unexpected test input")
        llm.calls.clear()
        with MemoryClient(Compact(llm)) as store:
            user = f"locomo-{i}-{q}"
            await ingest("locomo", item, store, user)
            hits = await store.search(query, user, top_k=200)
            if any(store.trace[k] != original["trace"][k] for k in ("states", "initial", "rejected_updates")):
                raise ValueError("Different history")
            result = dict(question_id=original["question_id"], question=query, retrieved_ids=[r["id"] for r in hits],
                          calls=llm.calls, trace=store.trace)
            path.write_text(json.dumps(result, indent=2), encoding="utf-8")
            print(stem, len(hits), store.trace["valid"], flush=True)


if __name__ == "__main__":
    asyncio.run(main())
