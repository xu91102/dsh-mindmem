"""Verify question identity, retain per-item outcomes and refuse incomplete paired comparisons."""
import argparse
import json
import statistics
from pathlib import Path

FILES = {"locomo": "locomo", "longmemeval": "longmemeval", "1M": "beam_1m", "10M": "beam_10m"}


def read(path):
    return json.loads(path.read_bytes())


def score(result):
    value = result["cutoff_results"]["top_200"]
    if "score" in value:
        answer = float(value["score"])
        if not 0 <= answer <= 1:
            raise ValueError("Invalid benchmark score")
        return answer
    return {"PASS": 1.0, "FAIL": 0.0}[value["judgment"]]


def compare(active, control, published, expected):
    index = {row["question_id"]: row for row in published}
    if len(index) != len(published):
        raise ValueError("Duplicate published question ID")
    controls = {row["question_id"]: row for row in control}
    ids = {r["question_id"] for r in active}
    if ids != set(controls) or len(controls) != len(control) or len(ids) != len(active) or len(ids) != expected:
        raise ValueError("Incomplete pair or duplicate question")
    output = []
    for row in active:
        key = row["question_id"]
        if key not in index or row["mode"] != "active" or controls[key]["mode"] != "control":
            raise ValueError(f"Missing public reference or invalid comparison arms {key}")
        other, reference = controls[key], index[key]
        if not row["question"] == other["question"] == reference["question"]:
            raise ValueError(f"Question mismatch {key}")
        if (row["model"], row["retriever"]) != (other["model"], other["retriever"]):
            raise ValueError(f"Control mismatch {key}")
        output.append(dict(id=key, active=score(row), control=score(other), published=score(reference),
                           trace=row["trace"], returned=len(row["retrieved_ids"])))
    rates = {k: round(100 * statistics.mean(r[k] for r in output), 3) for k in ("active", "control", "published")}
    return dict(questions=expected, rates=rates,
                beyond_pool=sum(r["trace"]["beyond_candidates"] > 0 for r in output),
                invalid=sum(not r["trace"]["valid"] for r in output), rows=output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("published", type=Path)
    parser.add_argument("active", type=Path)
    parser.add_argument("control", type=Path)
    parser.add_argument("dataset", choices=FILES)
    parser.add_argument("--indices", nargs="+", help="Development subset, using filenames without the .json suffix")
    args = parser.parse_args()
    source = read(args.published / (FILES[args.dataset] + "_results.json"))
    published = source["evaluations"]
    expected = len(args.indices) if args.indices else len(published)

    def load(folder):
        return [read(p) for p in sorted(folder.glob("*.json")) if not args.indices or p.stem in args.indices]

    result = compare(load(args.active), load(args.control), published, expected)
    result["published_metadata"] = {key: source["metadata"].get(key)
                                    for key in ("answerer_model", "judge_model", "model", "generation_model", "with_evidence")}
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
