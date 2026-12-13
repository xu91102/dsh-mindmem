"""Audit LoCoMo source coverage without letting labels influence search or generation."""
import argparse
import json
import statistics
from pathlib import Path

import tiktoken
from benchmarks.locomo import run as locomo
from benchmark import evidence_ids


def sources(conversation):
    speaker_a, speaker_b = conversation["speaker_a"], conversation["speaker_b"]
    sources = {}
    for _, _, turns in locomo.get_sorted_sessions(conversation):
        for turn in turns:
            for chunk in locomo.session_to_chunks([turn], speaker_a, speaker_b):
                for msg in chunk:
                    sources[str(len(sources) + 1)] = (turn["dia_id"], f'{msg["role"]}: {msg["content"]}')
    return sources


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("active", type=Path)
    parser.add_argument("control", type=Path)
    parser.add_argument("indices", nargs="+")
    args = parser.parse_args()
    data = json.loads(args.dataset.read_bytes())
    tokenizer = tiktoken.get_encoding("o200k_base")
    records, excluded = [], []
    for stem in args.indices:
        active, control = [json.loads((folder / f"{stem}.json").read_bytes()) for folder in (args.active, args.control)]
        if active["question_id"] != control["question_id"] or active["question"] != control["question"]:
            raise ValueError("Unpaired question")
        idx, q = (int(x) for x in stem.split("-"))
        source = sources(data[idx]["conversation"])
        gold = evidence_ids(data[idx]["qa"][q]["evidence"])
        if not gold or not gold <= {k for k, _ in source.values()}:
            excluded.append(stem)
            continue
        selected, baseline = active["retrieved_ids"], control["retrieved_ids"]
        item = dict(id=active["question_id"])
        for name, keys in (("active", selected), ("same_count", baseline[:len(selected)]), ("top200", baseline)):
            turns = [source[k] for k in keys]
            overlap = len({key for key, _ in turns} & gold)
            item[name] = dict(records=len(turns), tokens=sum(len(tokenizer.encode_ordinary(text)) for _, text in turns),
                              recall=overlap / len(gold), hit=int(overlap > 0), gold=len(gold), overlap=overlap)
        records.append(item)
    if not records or len(set(args.indices)) != len(args.indices):
        raise ValueError("No scorable evidence labels or repeated question")
    means = {mode: {k: round(statistics.mean(row[mode][k] for row in records), 5)
                    for k in ("records", "tokens", "recall", "hit")} for mode in ("active", "same_count", "top200")}
    print(json.dumps(dict(n=len(records), excluded=excluded, means=means, rows=records), indent=2))


if __name__ == "__main__":
    main()
