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


class Calls(Execution):
    """The next opcode in the same frame attests a conditional jump. Never evaluate user expressions twice."""

    def __init__(self, target, edit):
        super().__init__(target, edit)
        self.frames = deque(maxlen=self.lines.maxlen)
        self.active = {}
        self.counter = 0
        self.instructions = {}
        self.loads = {}
        self.driver = None
        self.current_assertion = None
        self.assertions = deque(maxlen=self.lines.maxlen)

    def track_assertions(self, driver, body):
        # Only unambiguous top-level asserts have comparable positions. No test text is retained.
        self.driver = driver
        self.sites = {}
        for i, node in enumerate(body):
            if not isinstance(node, ast.Assert):
                continue
            if i and body[i - 1].end_lineno >= node.lineno:
                continue
            if i + 1 < len(body) and body[i + 1].lineno <= node.end_lineno:
                continue
            for line in range(node.lineno, node.end_lineno + 1):
                self.sites[line] = i

    def trace_driver(self, frame, event, arg):
        if event == "line":
            self.current_assertion = self.sites.get(frame.f_lineno)
        return self.trace_driver

    def failure_scope(self, line, result):
        site = self.sites.get(line)
        if site is None:
            return
        result["assertionIndex"] = site
        # An assertion can check a value computed earlier without calling the target itself.
        if self.assertions and self.assertions[-1] == site:
            result["execution"]["failure"] = {"firstEvent": self.assertions.index(site) + 1}

    @staticmethod
    def operand_type(value):
        if value is None:
            return "none"
        for kind in (bool, int, float, str, list, tuple, dict, set):
            if type(value) is kind:
                return kind.__name__
        return "other"

    @staticmethod
    def sample(frame):
        values = {}
        for name, value in frame.f_locals.items():
            if len(values) >= 16:
                break
            if type(name) is not str or not name.isascii() or not name.isidentifier() or len(name) > 48:
                continue
            kind = type(value)
            if kind is bool or (kind is int and -2147483648 <= value <= 2147483647):
                values[name] = (kind, value)
            elif kind is list or kind is str or kind is tuple or kind is dict or kind is set:
                values[name] = (kind, len(value))
        return values

    def enter(self, frame, event, arg):
        code = frame.f_code
        if code is self.driver:
            return self.trace_driver
        if not code.co_flags & 1 or code.co_filename != self.target:
            return
        import dis
        if code not in self.instructions:
            self.instructions[code] = {i.offset: (i.argval, i.opname.endswith("TRUE"), "tests")
                                      for i in dis.get_instructions(code)
                                      if i.opname in ("POP_JUMP_IF_TRUE", "POP_JUMP_IF_FALSE",
                                                      "POP_JUMP_FORWARD_IF_TRUE", "POP_JUMP_FORWARD_IF_FALSE",
                                                      "POP_JUMP_BACKWARD_IF_TRUE", "POP_JUMP_BACKWARD_IF_FALSE")}
            if self.nulls:
                self.instructions[code].update({
                    i.offset: (i.argval, i.opname == "POP_JUMP_IF_NONE", "wasNone")
                    for i in dis.get_instructions(code)
                    if i.opname in ("POP_JUMP_IF_NONE", "POP_JUMP_IF_NOT_NONE")
                })
            if self.operands:
                self.loads[code] = {i.offset: i.argval for i in dis.get_instructions(code)
                                    if i.opname in ("LOAD_FAST", "LOAD_FAST_CHECK")}
        loads = self.loads.get(code, {})
        jumps = self.instructions[code]
        self.counter += 1
        call = self.counter
        self.active[id(frame)] = call
        parent = self.active.get(id(frame.f_back))
        frame.f_trace_opcodes = bool(jumps)
        previous, row, pending, operand = {}, None, None, None

        def step(f, kind, value):
            nonlocal previous, row, pending, operand
            if pending and kind in ("line", "opcode"):
                target, polarity, observation, type_name = pending
                outcomes = row.setdefault(observation, [])
                if len(outcomes) < 4:
                    outcomes.append((f.f_lasti == target) == polarity)
                    field = "testTypes" if observation == "tests" else "noneTypes"
                    if type_name or field in row:
                        row.setdefault(field, ["unknown"] * (len(outcomes) - 1)).append(type_name or "unknown")
                pending = None
            if kind == "line":
                self.record(f, kind, value)
                row = dict(call=call)
                if parent:
                    row["parent"] = parent
                current = self.sample(f)
                changes = []
                for name, (typ, new) in current.items():
                    if name in previous and typ is previous[name][0] and new != previous[name][1]:
                        direction = "up" if new > previous[name][1] else "down"
                        if typ is bool:
                            direction = "flip"
                        elif typ is not int:
                            direction = "longer" if direction == "up" else "shorter"
                        changes.append(dict(name=name, change=direction))
                if changes:
                    row["changes"] = changes[:3]
                self.assertions.append(self.current_assertion)
                self.frames.append(row)
                previous = current
            elif kind == "opcode" and row is not None:
                # Only the immediately preceding local load is a known stack operand.
                jump = jumps.get(f.f_lasti)
                pending = (*jump, operand) if jump else None
                name = loads.get(f.f_lasti)
                operand = self.operand_type(f.f_locals[name]) if name and name in f.f_locals else None
            elif kind == "exception":
                pending = operand = None
            elif kind == "return":
                self.active.pop(id(f), None)
            return step
        return step

    def snapshot(self):
        return {**super().snapshot(), "frames": list(self.frames)}


def observe(test, target, detailed, trace=False, edit=None, order=False, frames=False, nulls=False, operands=False):
    tree = Assertions().visit(ast.parse(test))
    # Trace test actions, excluding leading module imports. CPython 3.12 otherwise
    # instruments every dependency loaded by a large package at opcode granularity.
    env = {"_observe_equal": lambda x, y: equal(x, y, detailed), "__name__": "__main__"}
    imports = []
    if frames:
        while tree.body and isinstance(tree.body[0], (ast.Import, ast.ImportFrom)):
            imports.append(tree.body.pop(0))
    code = compile(ast.fix_missing_locations(tree), "<regression>", "exec")
    tracer = Calls if frames else IntegerExecution if order else Execution
    path = tracer(target, edit) if trace else None
    if frames and path:
        path.nulls = nulls
        path.operands = operands
        if operands:
            path.track_assertions(code, tree.body)
    try:
        if imports:
            exec(compile(ast.Module(body=imports, type_ignores=[]), "<regression>", "exec"), env)
        if path:
            # Python 3.12 enables opcode tracing only when requested before settrace.
            if frames:
                sys._getframe().f_trace_opcodes = True
            sys.settrace(path.enter)
        try:
            exec(code, env)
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
            if path and frames and operands and frame.tb_frame.f_code is code:
                path.failure_scope(frame.tb_lineno, result)
            filename = frame.tb_frame.f_code.co_filename
            if (filename == path.target if path else filename.endswith("/" + target)):
                result["line"] = frame.tb_lineno
            frame = frame.tb_next
        print("observation " + json.dumps(result))
        raise SystemExit(1)
    print("passed")
