"""Export only the public Locomo input and score saved raw source rankings separately."""
import argparse
import json
import statistics
from pathlib import Path

from benchmark import evidence_ids
from source_metrics import sources


def export(data, path):
    cases = []
    for i, item in enumerate(data):
        texts = [value[1] for value in sources(item["conversation"]).values()]
        queries = {f"{i}-{j}": q["question"] for j, q in enumerate(item["qa"]) if q["category"] != 5}
        cases.append(dict(history=texts, queries=queries))
    path.write_text(json.dumps(cases, ensure_ascii=False), encoding="utf-8")


def score(data, folder, panel):
    rows, missing = [], []
    for i, item in enumerate(data):
        mapping = {k: v[0] for k, v in sources(item["conversation"]).items()}
        results = json.loads((folder / f"ranking-{i}.json").read_bytes())
        for j, q in enumerate(item["qa"]):
            if q["category"] == 5:
                continue
            stem = f"{i}-{j}"
            gold = evidence_ids(q["evidence"])
            if not gold or not gold <= set(mapping.values()):
                missing.append(stem)
                continue
            record = dict(id=stem)
            for name, keys in results[stem].items():
                if len(set(keys)) != len(keys):
                    raise ValueError("Duplicate record in ranking")
                ranked = [mapping[key] for key in keys]
                for k in (1, 5, 16, 20):
                    record[f"{name}@{k}"] = len(set(ranked[:k]) & gold) / len(gold)
            rows.append(record)

    def summarize(group):
        return {k: round(statistics.mean(row[k] for row in group) * 100, 2) for k in group[0] if k != "id"}

    sample = [r for r in rows if r["id"] in panel]
    return dict(scored=len(rows), excluded=missing, full=summarize(rows),
                panel_size=len(sample), panel=summarize(sample), rows=rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--panel", type=Path)
    args = parser.parse_args()
    data = json.loads(args.dataset.read_bytes())
    if args.panel:
        result = score(data, args.folder, set(json.loads(args.panel.read_bytes())))
        print(json.dumps(result, indent=2))
    else:
        args.folder.mkdir(parents=True, exist_ok=True)
        export(data, args.folder / "inputs.json")
