"""Post hoc checks using private actor inputs. No effect on the frozen score or winner."""
from collections import Counter
import json
from pathlib import Path
import sys


def escaped(text):
    return json.dumps(text, ensure_ascii=False)[1:-1]


def visible(text, needle):
    value = needle.strip()
    return bool(value) and any(s in text for s in (value, escaped(value), escaped(escaped(value))))


report_path = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).with_name("results.json")
report = json.loads(report_path.read_text())
root = Path(sys.argv[1])
arms = list(report["results"])
eligible = {arm: set() for arm in arms}
for run in report["records"]:
    for row in run["rows"]:
        if row["phase"] == "initial" and row["attempts"][-1]["verdict"] == "passed":
            eligible[run["arm"]].add((run["trial"], row["id"]))
common = set.intersection(*eligible.values())
stats = {arm: Counter() for arm in arms}
for run in report["records"]:
    arm = run["arm"]
    trial = run["trial"]
    folder = root / f"{arm}-{run['project']}-{trial}"
    measurements = stats[arm]
    successful = {}
    data = (folder / "rows.jsonl").read_text().splitlines()
    for scored, line in zip(run["rows"], data, strict=True):
        raw = json.loads(line)
        phase, case = raw["phase"], raw["id"]
        assert (phase, case) == (scored["phase"], scored["id"])
        last = raw["attempts"][-1]
        first = raw["attempts"][0]
        assert first["verdict"] == scored["attempts"][0]["verdict"]
        if phase == "initial" and last["verdict"] == "passed":
            successful[case] = last["patch"]
        if case not in successful:
            if phase != "initial":
                measurements[phase + "_without_success"] += 1
                measurements[phase + "_without_success_pass"] += first["verdict"] == "passed"
            continue
        prior = successful[case]
        text = raw["probe"]["stored" if phase == "initial" else "memory"]
        found = visible(text, prior["replacement"])
        measurements[phase + "_eligible"] += 1
        measurements[phase + "_visible"] += found
        measurements[phase + "_first"] += first["verdict"] == "passed"
        if (trial, case) in common:
            measurements[phase + "_common"] += 1
            measurements[phase + "_common_visible"] += found
            measurements[phase + "_common_first"] += first["verdict"] == "passed"
print(json.dumps(stats, indent=2))
