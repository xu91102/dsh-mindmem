"""Paired public question scores and metered online costs on a fixed sample."""
import argparse
import json
from statistics import mean, median
from pathlib import Path

from compare import compare, read


def online(rows, active):
    """Exclude judges and ingestion. Label cached or unmetered probes as unavailable."""
    selected, complete = [], []
    for row in rows:
        direct = row.get("trace", {}).get("route") == "direct"
        required = {"select", "answer"} if active and not direct else {"answer"}
        logged = [c for c in row["calls"] if c["kind"] in required]
        selected.extend(c["ms"] for c in logged if c["kind"] == "select")
        if len(logged) == len(required) and {c["kind"] for c in logged} == required:
            complete.append(logged)
    metered = [r for r in complete if all(c["prompt"] is not None and c["completion"] is not None for c in r)]

    def average(key):
        return round(mean(sum(c[key] for c in group) for group in metered), 1) if metered else None

    return dict(measured=len(complete), metered=len(metered), selection_calls=len(selected),
                selection_ms_median=median(selected) if selected else None,
                online_ms_median=median(sum(c["ms"] for c in group) for group in complete) if complete else None,
                mean_input_tokens=average("prompt"), mean_output_tokens=average("completion"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("published", "active", "control", "panel"):
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    stems = read(args.panel)
    data = read(args.published)
    a, b = [[read(folder / (name + ".json")) for name in stems] for folder in (args.active, args.control)]
    result = compare(a, b, data["evaluations"], len(stems))
    result["costs"] = dict(active=online(a, True), control=online(b, False))
    result["published_metadata"] = {k: data["metadata"][k] for k in ("judge_model", "answerer_model")}
    result["active_model"] = a[0]["model"]
    result["categories"] = {}
    for row, original in zip(result["rows"], a, strict=True):
        row["category"] = original["category_name"]
    for category in sorted({r["category"] for r in result["rows"]}):
        cut = [r for r in result["rows"] if r["category"] == category]
        result["categories"][category] = dict(total=len(cut), **{k: sum(r[k] for r in cut) for k in result["rates"]})
    result["paired"] = {}
    for key in ("control", "published"):
        wins = [r["id"] for r in result["rows"] if r["active"] > r[key]]
        losses = [r["id"] for r in result["rows"] if r["active"] < r[key]]
        result["paired"][key] = dict(wins=wins, losses=losses, ties=len(stems) - len(wins) - len(losses))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
