"""Runs only after sandbox initialization in the regression subprocess."""
import ast
import json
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


def observe(test, target, detailed):
    tree = Assertions().visit(ast.parse(test))
    code = compile(ast.fix_missing_locations(tree), "<regression>", "exec")
    try:
        exec(code, {"_observe_equal": lambda x, y: equal(x, y, detailed), "__name__": "__main__"})
    except Exception as error:
        result = {"exception": "OtherError"}
        for kind in (AssertionError, AttributeError, IndexError, KeyError, NameError, TypeError,
                     ValueError, SyntaxError, ZeroDivisionError, OverflowError, RecursionError):
            if isinstance(error, kind):
                result["exception"] = kind.__name__
                break
        if error is failed:
            result["comparison"] = failed.comparison
        if isinstance(error, (AttributeError, NameError)):
            name = error.name
            if isinstance(name, str) and name.isascii() and name.isidentifier() and len(name) <= 80:
                result["member"] = name
        frame = error.__traceback__
        while frame:
            if frame.tb_frame.f_code.co_filename.endswith("/" + target):
                result["line"] = frame.tb_lineno
            frame = frame.tb_next
        print("observation " + json.dumps(result))
        raise SystemExit(1)
    print("passed")
