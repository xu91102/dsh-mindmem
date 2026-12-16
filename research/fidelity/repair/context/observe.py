"""Runs only after sandbox initialization in the regression subprocess."""
import ast
import json
import os
from collections import deque
import sys

failed = None


def measure(value):
    kind = type(value)
    if value is None:
        return {"type": "none"}
    if kind is bool or (kind is int and -1024 <= value <= 1024):
        return {"type": kind.__name__, "value": value}
    if kind in (list, str, tuple, dict, set):
        return {"type": kind.__name__, "length": len(value)}
    return {"type": "int" if kind is int else "other"}


def category(char):
    if char is None:
        return "end"
    if char in ("\r", "\n"):
        return "newline"
    return "whitespace" if char.isspace() else "text"


def equal(left, right, detailed):
    global failed
    result = left == right
    if result is False:
        failed = AssertionError()
        failed.comparison = {"actual": measure(left), "expected": measure(right)}
        if detailed and type(left) is str and type(right) is str:
            for i in range(min(256, len(left) + 1, len(right) + 1)):
                a = left[i] if i < len(left) else None
                b = right[i] if i < len(right) else None
                if a != b:
                    failed.comparison["firstDifference"] = {"offset": i, "actual": category(a), "expected": category(b)}
                    break
        raise failed
    return result


class Assertions(ast.NodeTransformer):
    def visit_Assert(self, node):
        expr = node.test
        if node.msg is None and isinstance(expr, ast.Compare) and len(expr.ops) == 1 and isinstance(expr.ops[0], ast.Eq):
            node.test = ast.copy_location(ast.Call(ast.Name("_observe_equal", ast.Load()),
                                                   [expr.left, expr.comparators[0]], []), expr)
        return node


class Execution:
    """Keep only target function line events. Test frames, locals and source never leave the worker."""
    def __init__(self, target, edit):
        self.target = os.path.realpath(target)
        self.lines = deque(maxlen=24)
        self.truncated = False
        self.edit = None
        if edit is not None:
            first, last, inserted = edit
            self.edit = dict(first=first, last=last, inserted=inserted, reached=False)

    def enter(self, frame, event, arg):
        code = frame.f_code
        # CO_OPTIMIZED excludes module and class initialization.
        if code.co_flags & 1 and code.co_filename == self.target:
            return self.record

    def record(self, frame, event, arg):
        if event == "line":
            n = frame.f_lineno
            self.truncated |= len(self.lines) == self.lines.maxlen
            self.lines.append(n)
            if self.edit and self.edit["first"] <= n < self.edit["first"] + self.edit["inserted"]:
                self.edit["reached"] = True
        return self.record

    def snapshot(self):
        result = dict(lines=list(self.lines), truncated=self.truncated)
        if self.edit:
            result["edit"] = self.edit
        return result


class IntegerExecution(Execution):
    """Compare two exact integer locals at simple condition lines without logging operands."""
    def __init__(self, target, edit):
        super().__init__(target, edit)
        self.orders = deque(maxlen=self.lines.maxlen)
        self.conditions = {}
        with open(self.target, encoding="utf-8") as source:
            for node in ast.walk(ast.parse(source.read())):
                if not isinstance(node, (ast.If, ast.While)):
                    continue
                test = node.test
                if (isinstance(test, ast.Compare) and len(test.ops) == 1
                        and isinstance(test.ops[0], (ast.Eq, ast.NotEq, ast.Gt, ast.Lt, ast.GtE, ast.LtE))
                        and isinstance(test.left, ast.Name) and isinstance(test.comparators[0], ast.Name)
                        and node.lineno == test.lineno == test.end_lineno):
                    self.conditions[node.lineno] = (test.left.id, test.comparators[0].id)

    def record(self, frame, event, arg):
        if event == "line":
            names = self.conditions.get(frame.f_lineno)
            order = None
            if names:
                scope = frame.f_locals
                left, right = scope.get(names[0]), scope.get(names[1])
                if type(left) is int and type(right) is int:
                    order = "lt" if left < right else "gt" if left > right else "eq"
            self.orders.append(order)
        return super().record(frame, event, arg)


def observe(test, target, detailed, trace=False, edit=None, order=False):
    tree = Assertions().visit(ast.parse(test))
    code = compile(ast.fix_missing_locations(tree), "<regression>", "exec")
    tracer = IntegerExecution if order else Execution
    path = tracer(target, edit) if trace else None
    try:
        if path:
            sys.settrace(path.enter)
        try:
            exec(code, {"_observe_equal": lambda x, y: equal(x, y, detailed), "__name__": "__main__"})
        finally:
            if path:
                sys.settrace(None)
    except Exception as error:
        result = {"exception": "OtherError"}
        for kind in (AssertionError, AttributeError, IndexError, KeyError, NameError, TypeError,
                     ValueError, SyntaxError, ZeroDivisionError, OverflowError, RecursionError):
            if isinstance(error, kind):
                result["exception"] = kind.__name__
                break
        if path:
            result["execution"] = path.snapshot()
            if order:
                result["orders"] = [dict(event=i, order=value) for i, value in enumerate(path.orders, 1) if value]
        if error is failed:
            result["comparison"] = failed.comparison
        if isinstance(error, (AttributeError, NameError)):
            name = error.name
            if isinstance(name, str) and name.isascii() and name.isidentifier() and len(name) <= 80:
                result["member"] = name
        frame = error.__traceback__
        while frame:
            filename = frame.tb_frame.f_code.co_filename
            if (filename == path.target if path else filename.endswith("/" + target)):
                result["line"] = frame.tb_lineno
            frame = frame.tb_next
        print("observation " + json.dumps(result))
        raise SystemExit(1)
    print("passed")
