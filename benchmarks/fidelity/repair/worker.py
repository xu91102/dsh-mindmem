"""Run a localized source edit against the release in an isolated macOS subprocess."""
import ast
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile

import importlib.util
_spec = importlib.util.spec_from_file_location("mindmem_isolate", Path(__file__).resolve().parents[3] / "plugins/mindmem/runner/isolate.py")
_runner = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_runner)
run = _runner.run
isolated = _runner.isolated

cohort = os.environ.get("MINDMEM_REPAIR_COHORT")
CALLS = cohort == "path" and os.environ.get("MINDMEM_CALL_STUDY") == "yes"
CONTRAST = CALLS and os.environ.get("MINDMEM_CONTRAST_STUDY") == "yes"
CONDITIONS = os.environ.get("MINDMEM_CONDITION_STUDY") == "yes"
OBSERVED = os.environ.get("MINDMEM_OBSERVED_STUDY") == "yes"
WITNESS = os.environ.get("MINDMEM_WITNESS_STUDY") == "yes"
LOCAL = os.environ.get("MINDMEM_LOCAL_REPAIR_STUDY") == "yes"
REVISION = os.environ.get("MINDMEM_REVISION_STUDY") == "yes"
RECONSIDER = os.environ.get("MINDMEM_RECONSIDER_STUDY") == "yes"
if RECONSIDER and not REVISION:
    raise ValueError("Reconsideration uses the revision protocol")
if REVISION and (not WITNESS or LOCAL or os.environ.get("MINDMEM_TRANSFER_INPUTS")):
    raise ValueError("Revision requires witness settings and independent tasks")
if LOCAL and not WITNESS:
    raise ValueError("Local repair uses witness settings")
if WITNESS and not OBSERVED:
    raise ValueError("The witness study requires the observed protocol")
if OBSERVED and not CONDITIONS:
    raise ValueError("The observed study requires the conditions protocol")
if CONDITIONS and not CONTRAST:
    raise ValueError("The conditions cohort requires the contrast study configuration")
CASES = json.loads((Path(__file__).parent / ("reconsider" if RECONSIDER else "revision" if REVISION else "local" if LOCAL else "witness" if WITNESS else "observed" if OBSERVED else "conditions" if CONDITIONS else "contrast" if CONTRAST else "calls" if CALLS else cohort if cohort in ("patches", "recovery", "context", "trust", "path") else ".") / "cases.json").read_text())["cases"]


def observe(src, test, target, detailed=False, trace=False, edit=None, order=False, frames=False):
    fault = _runner.observe(src, test, target, detailed, trace, edit, order, frames or CALLS,
                            nulls=CONTRAST, operands=CONDITIONS)
    if CONDITIONS and fault:
        _runner.mark_failure(fault)
    return fault


_context = importlib.util.spec_from_file_location("mindmem_context", Path(_spec.origin).with_name("context.py"))
_index = importlib.util.module_from_spec(_context)
_context.loader.exec_module(_index)
snippets = _index.snippets


def check(root, case, index, edit, observations=None, detailed=False, order=False, checked=None):
    target = case["targets"][index]
    version = root / "upstream" / case["project"] / target["version"]
    start, end, code = edit["first"], edit["last"], edit["replacement"]
    if not (type(start) is int and type(end) is int and 1 <= start <= end <= start + 3
            and isinstance(code, str) and len(code) <= 800 and len(code.splitlines()) <= 6):
        return "invalid edit"
    lines = (version / case["path"]).read_text().splitlines()
    if end > len(lines) or start < target["line"] - 24 or end > target["line"] + 24:
        return "regression failed"
    lines[start-1:end] = code.splitlines()
    source = "\n".join(lines) + "\n"
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError, RecursionError) as error:
        if observations is not None:
            observations.append({"exception": "SyntaxError", **({"line": error.lineno} if getattr(error, "lineno", None) else {})})
        return "syntax error"
    for node in ast.walk(tree):
        if not start <= getattr(node, "lineno", 0) < start + len(code.splitlines()):
            continue
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            if not isinstance(node, ast.ImportFrom) or node.module not in {"pathlib", "collections", "collections.abc"}:
                return "unsupported import"
        if isinstance(node, ast.Name) and node.id in {"eval", "exec", "open", "exit", "quit", "print", "__import__"}:
            return "unsupported call"
    with tempfile.TemporaryDirectory(dir=root) as folder:
        clone = Path(folder) / "work"
        shutil.copytree(version, clone)
        (clone / case["path"]).write_text(source)
        if checked is not None:
            checked["candidate"] = hashlib.sha256((clone / case["path"]).read_bytes()).hexdigest()
        if observations is not None:
            span = [start, end, len(code.splitlines())] if cohort == "path" else None
            if CONDITIONS:
                fault = _runner.checked_regression(clone, case["test"], case["path"], span)
                if fault:
                    initial = _runner.observe(version, case["test"], case["path"], True, True,
                                              frames=True, nulls=True, operands=True)
                    _runner.mark_failure(fault, _runner.mark_failure(initial))
            else:
                fault = observe(clone, case["test"], case["path"], detailed, cohort == "path", span, order)
            if cohort == "path" and not CONDITIONS and run(clone, case["test"]) != (fault is None):
                raise RuntimeError("Instrumented and ordinary verdicts disagree")
            if fault:
                observations.append(fault)
            return "regression failed" if fault else "passed"
        return "passed" if run(clone, case["test"]) else "regression failed"


def verify(root):
    for case in CASES:
        pkg = root / "upstream" / case["project"]
        fixed = pkg / case["fixed"]
        assert run(fixed, case["test"]), case["id"]
        if cohort in ("context", "trust", "path"):
            assert observe(fixed, case["test"], case["path"], cohort in ("trust", "path"), cohort == "path") is None, case["id"]
        first, count = case["reference"]
        lines = (fixed / case["path"]).read_text().splitlines()[first-1:first-1+count]
        if "extra" in case:
            lines.insert(0, case["extra"])
        for i, target in enumerate(case["targets"]):
            assert not run(pkg / target["version"], case["test"]), case["id"]
            edit = dict(first=target["line"], last=target["line"]+target["count"]-1, replacement="\n".join(lines))
            assert check(root, case, i, edit) == "passed", case["id"]
            if cohort in ("context", "trust", "path"):
                failure = observe(pkg / target["version"], case["test"], case["path"], cohort in ("trust", "path"), cohort == "path")
                assert failure, case["id"]
                if CONDITIONS:
                    assert failure["execution"]["lines"], (case["id"], "no target event")
                    if OBSERVED:
                        assert any(abs(n - target["line"]) <= 24 for n in failure["execution"]["lines"]), case["id"]
                assert check(root, case, i, edit, [], cohort in ("trust", "path")) == "passed", case["id"]
            print(case["project"], case["id"], target["version"])


if __name__ == "__main__":
    root = Path(sys.prefix).parent
    if not __debug__ or sys.prefix == sys.base_prefix:
        raise RuntimeError("Use the isolated venv with assertions enabled")
    if sys.argv[1] == "verify":
        verify(root)
    else:
        item = next(c for c in CASES if c["id"] == sys.argv[1])
        index = int(sys.argv[2])
        if cohort not in ("context", "trust", "path"):
            print(check(root, item, index, json.load(sys.stdin)))
        elif cohort == "path" and sys.argv[3] == "orders":
            target = item["targets"][index]
            base = root / "upstream" / item["project"] / target["version"]
            initial = observe(base, item["test"], item["path"], True, True, order=True)
            faults = []
            assert check(root, item, index, json.load(sys.stdin), faults, True, order=True) == "regression failed"
            print(json.dumps(dict(original=initial, rejected=faults[0])))
        elif sys.argv[3] == "inspect":
            target = item["targets"][index]
            base = root / "upstream" / item["project"] / target["version"]
            initial = observe(base, item["test"], item["path"], cohort in ("trust", "path"), cohort == "path")
            assert initial
            print(json.dumps(dict(initial=initial, excerpts=snippets(base, item["path"], target["line"], grouped=OBSERVED))))
        else:
            faults = []
            checked = {}
            verdict = check(root, item, index, json.load(sys.stdin), faults,
                            cohort in ("trust", "path") or sys.argv[3] == "detail",
                            checked=checked if OBSERVED else None)
            print(json.dumps(dict(verdict=verdict, **checked, **({"fault": faults[0]} if faults else {}))))
