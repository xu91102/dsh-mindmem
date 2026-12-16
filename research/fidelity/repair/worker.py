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
CASES = json.loads((Path(__file__).parent / (cohort if cohort in ("patches", "recovery") else ".") / "cases.json").read_text())["cases"]


def run(src, test):
    profile = PROFILE
    for key, path in [('LIB', sys.base_prefix), ('ENV', sys.prefix), ('SRC', src)]:
        profile = profile.replace(f'(param "{key}")', json.dumps(str(Path(path).resolve())))
    command = [sys.executable, '-I', '-B', '-c', BOOT + test + '\nprint("passed")', profile]
    try:
        proc = subprocess.run(command, cwd=src, env={'PATH': '/usr/bin:/bin', 'HOME': str(src)},
                              stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, timeout=6)
    except subprocess.TimeoutExpired as error:
        if cohort == "recovery":
            raise RuntimeError("Regression process timed out") from error
        return False
    if cohort == "recovery" and proc.returncode not in (0, 1):
        raise RuntimeError(f"Abnormal regression process exit {proc.returncode}")
    if not proc.stdout.startswith(b'ready\n'):
        raise RuntimeError("Sandbox startup failed")
    return proc.returncode == 0 and proc.stdout.endswith(b'passed\n')


def check(root, case, index, edit):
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
    except (SyntaxError, ValueError, RecursionError):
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
        return "passed" if run(clone, case["test"]) else "regression failed"


def verify(root):
    for case in CASES:
        pkg = root / "upstream" / case["project"]
        fixed = pkg / case["fixed"]
        assert run(fixed, case["test"]), case["id"]
        first, count = case["reference"]
        lines = (fixed / case["path"]).read_text().splitlines()[first-1:first-1+count]
        if "extra" in case:
            lines.insert(0, case["extra"])
        for i, target in enumerate(case["targets"]):
            assert not run(pkg / target["version"], case["test"]), case["id"]
            edit = dict(first=target["line"], last=target["line"]+target["count"]-1, replacement="\n".join(lines))
            assert check(root, case, i, edit) == "passed", case["id"]
            print(case["project"], case["id"], target["version"])


if __name__ == "__main__":
    root = Path(sys.prefix).parent
    if not __debug__ or sys.prefix == sys.base_prefix:
        raise RuntimeError("Use the isolated venv with assertions enabled")
    if sys.argv[1] == "verify":
        verify(root)
    else:
        item = next(c for c in CASES if c["id"] == sys.argv[1])
        print(check(root, item, int(sys.argv[2]), json.load(sys.stdin)))
