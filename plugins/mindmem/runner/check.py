"""Run one host-approved Python regression. Only an edit, never a command, comes from the agent."""
import ast
import hashlib
import importlib.util
import json
from pathlib import Path
import signal
import sys
from tempfile import TemporaryDirectory

spec = importlib.util.spec_from_file_location("isolate", Path(__file__).with_name("isolate.py"))
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)
context_spec = importlib.util.spec_from_file_location("context", Path(__file__).with_name("context.py"))
context = importlib.util.module_from_spec(context_spec)
context_spec.loader.exec_module(context)


def check(base, file, content, test, line, patch=None):
    if sys.platform != "darwin" or sys.version_info[:2] != (3, 12) or not __debug__:
        raise RuntimeError("Requires macOS and CPython 3.12")
    name = Path(file)
    if name.is_absolute() or '..' in name.parts or name.suffix != '.py':
        raise ValueError("Invalid target")
    target = base / name
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding='utf-8')
    lines = content.splitlines()
    if not 1 <= line <= len(lines) or not any(isinstance(n, ast.Assert) for n in ast.walk(ast.parse(test))):
        raise ValueError("Missing target or assertion")
    initial = runner.checked_regression(base, test, file)
    if not initial or not initial['execution']['lines']:
        raise RuntimeError("No failing target invocation")
    original_site = runner.mark_failure(initial)
    result = dict(initial=initial)
    if patch is None:
        snippets = context.snippets(base, file, line, grouped=True)
        # Keep the checker pipe bounded, even for very large definitions.
        while snippets and len(json.dumps(snippets)) > 36000:
            snippets.pop()
        return dict(result, excerpts=snippets)
    if set(patch) != {"first", "last", "replacement"}:
        return dict(result, reason="format")
    first, last, text = patch["first"], patch["last"], patch["replacement"]
    if type(first) is not int or type(last) is not int or type(text) is not str:
        return dict(result, reason="format")
    if not max(1, line-24) <= first <= last <= min(len(lines), line+24):
        return dict(result, reason="window")
    if last-first >= 4:
        return dict(result, reason="range")
    replacement = text.splitlines()
    if len(text) > 800 or len(replacement) > 6:
        return dict(result, reason="size")
    if lines[first-1:last] == replacement:
        return dict(result, reason="unchanged")
    lines[first-1:last] = replacement
    source = "\n".join(lines) + ("\n" if content.endswith("\n") else "")
    try:
        tree = ast.parse(source)
        compile(tree, file, 'exec')
    except SyntaxError as error:
        fault = {"exception": "SyntaxError"}
        if error.lineno and 1 <= error.lineno <= len(lines) + 1:
            fault["line"] = error.lineno
        return dict(result, reason="syntax", fault=fault)
    except (RecursionError, ValueError):
        return dict(result, reason="syntax")
    for node in ast.walk(tree):
        if not first <= getattr(node, "lineno", 0) < first + len(replacement):
            continue
        if isinstance(node, (ast.Import, ast.ImportFrom, ast.Global, ast.Nonlocal)):
            return dict(result, reason="policy")
        if isinstance(node, ast.Name) and node.id in {"exec", "eval", "print", "exit", "quit", "open", "compile", "__import__"}:
            return dict(result, reason="policy")
    target.write_text(source, encoding='utf-8')
    result['candidate'] = hashlib.sha256(target.read_bytes()).hexdigest()
    fault = runner.checked_regression(base, test, file, [first, last, len(replacement)])
    if fault is None:
        return dict(result, verified=True)
    runner.mark_failure(fault, original_site)
    return dict(result, reason="regression", fault=fault)


def cancel(signum, frame):
    # Unwind subprocess.run so it kills and reaps the sandbox before temporary source removal.
    raise SystemExit(128 + signum)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, cancel)
    with TemporaryDirectory() as tmp:
        print(json.dumps(check(Path(tmp), **json.load(sys.stdin))))
