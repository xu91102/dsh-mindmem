"""Index source already approved by the host. No inspection of a caller-supplied path."""
import ast
import sys
from collections import Counter
from itertools import zip_longest
from pathlib import Path


def snippets(version, path, line, grouped=False):
    """Index definitions and callers in the old release without importing it."""
    location = Path(path)
    target = version / location
    source = target.read_text()
    module = ast.parse(source)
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
    warned = False
    for file in files:
        rel = file.relative_to(version)
        if (set(rel.parts) & {"tests", "test", "examples", "docs", "vendor", "_vendor"} or
                file.name.startswith("test_") or file.name.endswith("_test.py")):
            continue
        try:
            if file.stat().st_size > 500000:
                continue
            text = source if file == target else file.read_text()
            tree = module if file == target else ast.parse(text)
        except (OSError, UnicodeDecodeError, SyntaxError):
            if file == target:
                raise
            if not warned:
                print("mindmem: optional Python source unavailable", file=sys.stderr)
                warned = True
            continue
        lines = text.splitlines()
        owners = {child: scope.name for scope in ast.walk(tree) if isinstance(scope, defs)
                  for child in scope.body if isinstance(child, defs)} if grouped else {}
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
                item = dict(symbol=node.name, file=rel.as_posix(), first=first, lines=excerpt)
                if node in owners:
                    item["owner"] = owners[node]
                kind = "member" if node in owners else "class" if isinstance(node, ast.ClassDef) else "function"
                candidates.append(((rank, abs(node.lineno-line), str(rel), first), item, kind))
    ordered = sorted(candidates, key=lambda entry: entry[0])
    if not grouped:
        # Frozen studies address the original menu by index.
        return [item for _, item, _ in ordered[:24]]

    # Rotate among syntax categories. Within a category offer a distinct name before another overload.
    groups = {}
    counts = Counter()
    for _, item, kind in ordered:
        key = kind, item["symbol"]
        groups.setdefault(kind, []).append((counts[key], item))
        counts[key] += 1
    choices = [sorted(group, key=lambda entry: entry[0]) for group in groups.values()]
    return [entry[1] for batch in zip_longest(*choices) for entry in batch if entry][:24]
