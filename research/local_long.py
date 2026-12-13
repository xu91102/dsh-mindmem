"""Compare candidate ranking by coverage of the source sessions on LongMemEval-S."""
import argparse
import json
import statistics
from pathlib import Path

from benchmarks.longmemeval import run as longmem


def prepare(item, index):
    """Separate ranker input from session IDs and question labels."""
    messages, sources = [], {}
    for session, _, turns in longmem.sort_sessions_chronologically(item):
        for pair in longmem.pair_turns(turns):
            for message in pair:
                messages.append(message["role"] + ": " + message["content"])
                sources[str(len(messages))] = session
    return dict(history=messages, queries={str(index): item["question"]}), sources


def measure(item, sources, top):
    """A session can be recovered at most once no matter how many messages match."""
    if item["question_id"].endswith("_abs"):
        return None
    gold = set(item["answer_session_ids"])
    if not gold or not gold <= set(sources.values()) or set(top) != {"mem0", "mindmem"}:
        raise ValueError("Missing source sessions or ranking")
    scores = dict(id=item["question_id"])
    for system, keys in top.items():
        if len(keys) != len(set(keys)) or not set(keys) <= sources.keys():
            raise ValueError("Duplicate or unknown message")
        for k in (1, 5, 16, 20):
            scores[f"{system}@{k}"] = len({sources[key] for key in keys[:k]} & gold) / len(gold)
    return scores


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--score", action="store_true")
    parser.add_argument("--indices", type=int, nargs="+")
    args = parser.parse_args()
    data = json.loads(args.dataset.read_bytes())
    args.folder.mkdir(parents=True, exist_ok=True)
    indices = args.indices if args.indices is not None else list(range(len(data)))
    if not indices or len(set(indices)) != len(indices) or min(indices) < 0 or max(indices) >= len(data):
        raise ValueError("Invalid index set")
    metrics, excluded, empty = [], [], {"mem0": 0, "mindmem": 0}
    for index in indices:
        item = data[index]
        case, sources = prepare(item, index)
        if not args.score:
            (args.folder / f"input-{index}.json").write_text(json.dumps(case, ensure_ascii=False), encoding="utf-8")
            continue
        rankings = json.loads((args.folder / f"ranking-{index}.json").read_bytes())
        scores = measure(item, sources, rankings[str(index)])
        if scores is None:
            excluded.append(index)
            for name in empty:
                empty[name] += int(not rankings[str(index)][name])
        else:
            metrics.append(dict(question_type=item["question_type"], **scores))
    if args.score:
        def summarize(group):
            return {k: round(statistics.mean(row[k] for row in group) * 100, 2) for k in group[0] if "@" in k} if group else {}

        buckets = {}
        for label in sorted({row["question_type"] for row in metrics}):
            group = [row for row in metrics if row["question_type"] == label]
            buckets[label] = dict(n=len(group), means=summarize(group))
        print(json.dumps(dict(questions=len(indices), scored=len(metrics), excluded=excluded, abstention_empty=empty,
                              means=summarize(metrics), by_type=buckets, rows=metrics), indent=2))


if __name__ == "__main__":
    main()
