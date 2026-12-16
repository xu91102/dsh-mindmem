"""Recheck every recorded parser attempt through the public API with nonempty alternatives."""
import hashlib
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from worker import CASES, check, run

HERE = Path(__file__).resolve().parent
ROOT = Path(sys.prefix).parent
TEST = '''import pyparsing as p
expr = p.Literal("one") | p.Literal("two")
for value in ["  xyz", "x"]:
    try:
        expr.parse_string(value)
    except p.ParseException as e:
        assert e.msg == expr.errmsg and "one" in e.msg and "two" in e.msg
    else:
        raise AssertionError
expr = (p.Literal("x") + p.Literal("y")) | p.Literal("z")
try:
    expr.parse_string("  x!")
except p.ParseException as e:
    assert e.loc == 3 and e.msg != expr.errmsg
else:
    raise AssertionError'''


def replay(case):
    package = ROOT / "upstream" / case["project"]
    fixed = package / case["fixed"]
    assert run(fixed, TEST)
    start, count = case["reference"]
    code = "\n".join((fixed / case["path"]).read_text().splitlines()[start-1:start-1+count])
    for i, target in enumerate(case["targets"]):
        assert not run(package / target["version"], TEST)
        edit = dict(first=target["line"], last=target["line"]+target["count"]-1, replacement=code)
        assert check(ROOT, case, i, edit, [], True) == "passed"
    cache = {}
    for report, folder in (("initial", "live"), ("cold", "control"), ("results", "structured")):
        record = json.loads((HERE / (report + ".json")).read_text())
        total, passed, changed = 0, 0, []
        for trajectory in record["records"]:
            if trajectory["project"] != case["project"]:
                continue
            key = "-".join(str(trajectory[k]) for k in ("arm", "project", "trial"))
            rows = (ROOT / folder / key / "rows.jsonl").read_text().splitlines()
            for line, public in zip(rows, trajectory["rows"], strict=True):
                row = json.loads(line)
                assert row["phase"] == public["phase"] and row["id"] == public["id"] == case["id"]
                i = int(row["phase"] == "backport")
                for attempt, evidence in zip(row["attempts"], public["attempts"], strict=True):
                    edit = attempt["patch"]
                    assert evidence["verdict"] == attempt["verdict"]
                    raw = json.dumps(edit, ensure_ascii=False, separators=(",", ":")).encode()
                    assert (hashlib.sha256(raw).hexdigest() if edit else None) == evidence["edit"]
                    identity = (i, evidence["edit"])
                    if identity not in cache:
                        # Structural rejections never reached the regression and remain rejected.
                        cache[identity] = bool(edit and evidence["verdict"] != "invalid edit" and
                                               check(ROOT, case, i, edit, [], True) == "passed")
                    total += 1
                    passed += int(cache[identity])
                    if cache[identity] != (evidence["verdict"] == "passed"):
                        changed.append([key, row["phase"], evidence["edit"]])
        print(json.dumps(dict(report=report, attempts=total, passed=passed, changed=changed)), flush=True)


if __name__ == "__main__":
    if not __debug__ or sys.prefix == sys.base_prefix or os.environ.get("MINDMEM_REPAIR_COHORT") != "path":
        raise RuntimeError("Use the path study venv with assertions enabled")
    original = next(c for c in CASES if c["project"] == "pyparsing")
    replay({**original, "test": TEST})
