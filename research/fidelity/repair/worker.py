"""Run a localized source edit against the release in an isolated macOS subprocess."""
import ast
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

PROFILE = """(version 1)
(deny default)
(allow file-read-metadata)
(allow file-read* (subpath "/usr/lib") (subpath "/System/Library") (subpath "/usr/share")
 (literal "/dev/urandom") (literal "/dev/random") (literal "/dev/null")
 (subpath (param "LIB")) (subpath (param "ENV")) (subpath (param "SRC")))
(allow sysctl-read)"""
BOOT = """import ctypes,resource,sys
lib=ctypes.CDLL('/usr/lib/libsandbox.dylib')
err=ctypes.c_char_p()
if lib.sandbox_init(sys.argv[1].encode(),0,ctypes.byref(err)):
    raise RuntimeError(err.value)
resource.setrlimit(resource.RLIMIT_CPU,(3,3))
resource.setrlimit(resource.RLIMIT_NOFILE,(64,64))
sys.path[:0]=['./src','.']
print("ready",flush=True)
"""
cohort = os.environ.get("MINDMEM_REPAIR_COHORT")
CASES = json.loads((Path(__file__).parent / (cohort if cohort in ("patches", "recovery", "context", "trust", "path") else ".") / "cases.json").read_text())["cases"]


def isolated(src, script):
    profile = PROFILE
    for key, path in [('LIB', sys.base_prefix), ('ENV', sys.prefix), ('SRC', src)]:
        profile = profile.replace(f'(param "{key}")', json.dumps(str(Path(path).resolve())))
    command = [sys.executable, '-I', '-B', '-c', BOOT + script, profile]
    try:
        proc = subprocess.run(command, cwd=src, env={'PATH': '/usr/bin:/bin', 'HOME': str(src)},
                              stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, timeout=6)
    except subprocess.TimeoutExpired as error:
        if cohort in ("recovery", "context", "trust", "path"):
            raise RuntimeError("Regression process timed out") from error
        return None
    if cohort in ("recovery", "context", "trust", "path") and proc.returncode not in (0, 1):
        raise RuntimeError(f"Abnormal regression process exit {proc.returncode}")
    if not proc.stdout.startswith(b'ready\n'):
        raise RuntimeError("Sandbox startup failed")
    return proc


def run(src, test):
    proc = isolated(src, test + '\nprint("passed")')
    return proc is not None and proc.returncode == 0 and proc.stdout.endswith(b'passed\n')


def observe(src, test, target, detailed=False, trace=False, edit=None, order=False):
    script = (Path(__file__).parent / "context/observe.py").read_text()
    proc = isolated(src, script + "\nobserve" + repr((test, target, detailed, trace, edit, order)))
    if proc.returncode == 0 and proc.stdout.endswith(b"passed\n"):
        return None
    last = proc.stdout.splitlines()[-1]
    if proc.returncode != 1 or not last.startswith(b"observation "):
        raise RuntimeError("No complete observation from regression process")
    return json.loads(last[len(b"observation "):])


def snippets(version, path, line):
    """Index definitions and callers in the old release without importing it."""
    location = Path(path)
    target = version / location
    module = ast.parse(target.read_text())
    names, focus = set(), set()
    defs = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)
    for node in ast.walk(module):
        if isinstance(node, defs) and node.lineno <= line <= node.end_lineno:
            focus.add(node.name)
        if abs(getattr(node, "lineno", -100) - line) <= 24:
            if isinstance(node, ast.Name):
                names.add(node.id)
            if isinstance(node, ast.Attribute):
                names.add(node.attr)
    depth = 2 if location.parts[0] == "src" else 1
    folder = version.joinpath(*location.parts[:depth])
    files = [target] if folder.is_file() else sorted(folder.rglob("*.py"))
    candidates = []
    for file in files:
        rel = file.relative_to(version)
        if (set(rel.parts) & {"tests", "test", "examples", "docs", "vendor", "_vendor"} or
                file.name.startswith("test_") or file.name.endswith("_test.py") or file.stat().st_size > 500000):
            continue
        try:
            text = file.read_text()
            tree = ast.parse(text) if file != target else module
        except (UnicodeDecodeError, SyntaxError):
            continue
        lines = text.splitlines()
        for node in ast.walk(tree):
            if not isinstance(node, defs):
                continue
            if file == target and line - 24 <= node.lineno and node.end_lineno <= line + 24:
                continue
            caller = any((isinstance(n, ast.Name) and n.id in focus) or
                         (isinstance(n, ast.Attribute) and n.attr in focus) for n in ast.walk(node))
            rank = 0 if node.name in names else 1 if caller else 2 if node.name in focus else 3
            if rank == 3 and file != target:
                continue
            first = node.lineno
            if file == target and first >= line - 24 and node.end_lineno > line + 24:
                first = line + 25
            excerpt = lines[first-1:min(node.end_lineno, first + 31)]
            while excerpt and len("\n".join(excerpt)) > 2200:
                excerpt.pop()
            if excerpt:
                candidates.append(((rank, abs(node.lineno-line), str(rel), first),
                                   dict(symbol=node.name, file=rel.as_posix(), first=first, lines=excerpt)))
    return [item for _, item in sorted(candidates, key=lambda pair: pair[0])[:24]]


def check(root, case, index, edit, observations=None, detailed=False, order=False):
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
        if observations is not None:
            fault = observe(clone, case["test"], case["path"], detailed, cohort == "path",
                            [start, end, len(code.splitlines())] if cohort == "path" else None, order)
            if cohort == "path" and run(clone, case["test"]) != (fault is None):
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
                assert observe(pkg / target["version"], case["test"], case["path"], cohort in ("trust", "path"), cohort == "path"), case["id"]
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
            print(json.dumps(dict(initial=initial, excerpts=snippets(base, item["path"], target["line"]))))
        else:
            faults = []
            verdict = check(root, item, index, json.load(sys.stdin), faults, cohort in ("trust", "path") or sys.argv[3] == "detail")
            print(json.dumps(dict(verdict=verdict, **({"fault": faults[0]} if faults else {}))))
