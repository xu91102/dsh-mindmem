"""Freeze a LoCoMo panel using only category labels, conversation IDs and a seed."""
import argparse
import json
import random
from pathlib import Path


def panel(rows, seed=261116223):
    rng = random.Random(seed)
    selected = []
    for idx, item in enumerate(rows):
        options = [(i, q["category"]) for i, q in enumerate(item["qa"])
                   if q["category"] != 5 and (idx != 8 or i >= 16)]
        picks = []
        for category in (1, 2, 3, 4):
            items = [i for i, label in options if label == category]
            picks.extend(rng.sample(items, min(2, len(items))))
        picks.extend(rng.sample([i for i, _ in options if i not in picks], 8 - len(picks)))
        selected.extend(f"{idx}-{i}" for i in sorted(picks))
    if len(selected) != 80 or len(set(selected)) != len(selected):
        raise ValueError("Expected ten distinct histories with eight questions per history")
    return selected


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("locomo", type=Path)
    args = parser.parse_args()
    print(json.dumps(panel(json.loads(args.locomo.read_bytes()))))
