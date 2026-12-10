"""
Loupe tracer: runs a student's program and records every step.

Each step holds the line about to run (or the call/return/exception event),
the user's call stack with its variables, every heap object reachable from
them, and how much output has been printed so far. Values are encoded as
small JSON objects so the browser can draw boxes and arrows.
"""

import ast
import builtins
import io
import json
import sys
import types

USER_FILE = "<your code>"
MAX_STEPS = 1500
MAX_OBJECTS = 160
MAX_ITEMS = 40
MAX_STR = 160
MAX_OUT = 20_000
KEEP_OUTER = 4  # frames kept at the bottom of a deep stack
KEEP_INNER = 20  # frames kept at the top of a deep stack


class StepLimit(BaseException):
    """Raised inside the program when it runs for too many steps."""


def _short(s, n=MAX_STR):
    return s if len(s) <= n else s[: n - 1] + "…"


class Recorder:
    def __init__(self, max_steps):
        self.max_steps = max_steps
        self.steps = []
        self.ids = {}  # id(obj) -> "hN"
        self.keep = []  # keep objects alive so their ids are never reused
        self.frame_ids = {}  # frame -> "fN"
        self.seen_exc = set()
        self.out = io.StringIO()
        self.globals = None

    # ---- values -----------------------------------------------------------

    def heap_id(self, obj):
        key = id(obj)
        hid = self.ids.get(key)
        if hid is None:
            hid = f"h{len(self.ids) + 1}"
            self.ids[key] = hid
            self.keep.append(obj)
        return hid

    def encode(self, value, heap):
        if value is None:
            return {"t": "none"}
        if isinstance(value, bool):
            return {"t": "bool", "v": value}
        if isinstance(value, (int, float, complex)):
            return {"t": "num", "v": _short(repr(value), 40)}
        if isinstance(value, str):
            return {"t": "str", "v": _short(value)}
        hid = self.heap_id(value)
        if hid not in heap:
            if len(heap) >= MAX_OBJECTS:
                return {"t": "ref", "id": hid, "cut": True}
            heap[hid] = None  # placeholder: cycles stop here
            heap[hid] = self.describe(value, heap)
        return {"t": "ref", "id": hid}

    def describe(self, value, heap):
        enc = lambda v: self.encode(v, heap)
        if isinstance(value, (list, tuple)):
            items = list(value)
            return {
                "k": "list" if isinstance(value, list) else "tuple",
                "items": [enc(v) for v in items[:MAX_ITEMS]],
                "more": max(0, len(items) - MAX_ITEMS),
            }
        if isinstance(value, (set, frozenset)):
            items = sorted(value, key=repr)
            return {"k": "set", "items": [enc(v) for v in items[:MAX_ITEMS]], "more": max(0, len(items) - MAX_ITEMS)}
        if isinstance(value, dict):
            items = list(value.items())
            return {
                "k": "dict",
                "entries": [[enc(k), enc(v)] for k, v in items[:MAX_ITEMS]],
                "more": max(0, len(items) - MAX_ITEMS),
            }
        if isinstance(value, (types.FunctionType, types.MethodType)):
            fn = value.__func__ if isinstance(value, types.MethodType) else value
            code = fn.__code__
            params = list(code.co_varnames[: code.co_argcount])
            return {"k": "func", "name": fn.__qualname__, "params": params}
        if isinstance(value, type):
            return {"k": "class", "name": value.__name__}
        if isinstance(value, types.ModuleType):
            return {"k": "other", "type": "module", "repr": value.__name__}
        attrs = getattr(value, "__dict__", None)
        if isinstance(attrs, dict) and type(value).__module__ in ("__main__", "builtins") and not callable(value):
            return {
                "k": "obj",
                "cls": type(value).__name__,
                "attrs": [[k, enc(v)] for k, v in list(attrs.items())[:MAX_ITEMS]],
            }
        try:
            text = repr(value)
        except Exception:  # a broken __repr__ must not stop the trace
            text = f"<{type(value).__name__}>"
        return {"k": "other", "type": type(value).__name__, "repr": _short(text)}

    # ---- frames -----------------------------------------------------------

    def visible_globals(self):
        g = self.globals
        out = []
        for name, value in g.items():
            if name.startswith("__") or isinstance(value, types.ModuleType):
                continue
            out.append((name, value))
        return out

    def snapshot(self, frame, event, arg):
        if len(self.steps) >= self.max_steps:
            raise StepLimit()

        heap = {}
        chain = []
        f = frame
        while f is not None:
            if f.f_code.co_filename == USER_FILE and f.f_code.co_name != "<module>":
                chain.append(f)
            f = f.f_back
        chain.reverse()
        depth = len(chain)
        hidden = 0
        if depth > KEEP_OUTER + KEEP_INNER:
            hidden = depth - KEEP_OUTER - KEEP_INNER
            chain = chain[:KEEP_OUTER] + chain[-KEEP_INNER:]

        stack = []
        for f in chain:
            fid = self.frame_ids.setdefault(f, f"f{len(self.frame_ids) + 1}")
            local_items = [(k, v) for k, v in f.f_locals.items() if not k.startswith("__")]
            entry = {
                "id": fid,
                "func": f.f_code.co_name,
                "line": f.f_lineno,
                "vars": [[k, self.encode(v, heap)] for k, v in local_items],
            }
            if f is frame and event == "return":
                entry["ret"] = self.encode(arg, heap)
            stack.append(entry)

        step = {
            "line": frame.f_lineno,
            "event": event,
            "func": frame.f_code.co_name,
            "globals": [[k, self.encode(v, heap)] for k, v in self.visible_globals()],
            "stack": stack,
            "heap": {k: v for k, v in heap.items() if v is not None},
            "out": len(self.out.getvalue()),
            "depth": depth,
        }
        if hidden:
            step["hidden"] = {"after": KEEP_OUTER, "count": hidden}
        if event == "return" and frame.f_code.co_name == "<module>":
            step["event"] = "end"
        if event == "exception":
            exc_type, exc, _tb = arg
            step["exc"] = {"type": exc_type.__name__, "msg": _short(str(exc), 300)}
        self.steps.append(step)

    # ---- sys.settrace -----------------------------------------------------

    def trace(self, frame, event, arg):
        if frame.f_code.co_filename != USER_FILE:
            return None
        if event == "exception":
            key = id(arg[1])
            if key in self.seen_exc:
                return self.trace
            self.seen_exc.add(key)
            self.keep.append(arg[1])
        if event in ("call", "line", "return", "exception"):
            if event == "call" and frame.f_code.co_name == "<module>":
                return self.trace
            self.snapshot(frame, event, arg)
        return self.trace


# ---- what each line reads and writes ---------------------------------------
#
# "Why does this have this value?" needs to know, for the line that wrote a value,
# which other values that line read. We get that from Python's own parser.
# A path is a name followed by attribute, index or key steps: cur.next, items[mid].


def _path(node):
    ops = []
    while True:
        if isinstance(node, ast.Name):
            return {"n": node.id, "ops": list(reversed(ops))}
        if isinstance(node, ast.Attribute):
            ops.append({"a": node.attr})
            node = node.value
        elif isinstance(node, ast.Subscript):
            s = node.slice
            if isinstance(s, ast.Constant) and isinstance(s.value, int) and not isinstance(s.value, bool):
                ops.append({"i": s.value})
            elif isinstance(s, ast.Constant) and isinstance(s.value, str):
                ops.append({"k": s.value})
            elif isinstance(s, ast.UnaryOp) and isinstance(s.op, ast.USub) and isinstance(s.operand, ast.Constant) and isinstance(s.operand.value, int):
                ops.append({"i": -s.operand.value})
            elif isinstance(s, ast.Name):
                ops.append({"v": s.id})
            else:
                ops.append({"x": 1})
            node = node.value
        else:
            return None


def _reads(expr):
    """The longest access paths an expression reads, plus names used as indexes and arguments."""
    out = []

    def visit(n):
        if isinstance(n, (ast.Name, ast.Attribute, ast.Subscript)) and isinstance(n.ctx, ast.Load):
            p = _path(n)
            if p is not None:
                out.append(p)
                for sub in ast.walk(n):
                    if isinstance(sub, ast.Subscript):
                        for x in ast.walk(sub.slice):
                            if isinstance(x, ast.Name):
                                out.append({"n": x.id, "ops": []})
                return
        if isinstance(n, ast.Call):
            f = n.func
            if isinstance(f, ast.Attribute):  # obj.method(...): the object is read, the method name is not a value
                p = _path(f.value)
                if p is not None:
                    out.append(p)
                else:
                    visit(f.value)
            else:
                visit(f)
            for a in n.args:
                visit(a)
            for k in n.keywords:
                visit(k.value)
            return
        if isinstance(n, ast.Lambda):
            return
        for c in ast.iter_child_nodes(n):
            visit(c)

    if expr is not None:
        visit(expr)
    return out


def _targets(t):
    if isinstance(t, (ast.Tuple, ast.List)):
        return [p for e in t.elts for p in _targets(e)]
    if isinstance(t, ast.Starred):
        return _targets(t.value)
    p = _path(t)
    return [p] if p else []


def _mutated(expr):
    """Objects a method call may change in place: lst.append(x), queue.pop(0)."""
    if expr is None:
        return []
    out = []
    for c in ast.walk(expr):
        if isinstance(c, ast.Call) and isinstance(c.func, ast.Attribute):
            p = _path(c.func.value)
            if p is not None:
                out.append(p)
    return out


def line_info(tree):
    info = {}

    def add(line, kind, reads, writes):
        e = info.setdefault(line, {"k": kind, "r": [], "w": []})
        e["r"].extend(reads)
        e["w"].extend(writes)

    for node in ast.walk(tree):
        if not isinstance(node, ast.stmt):
            continue
        ln = node.lineno
        if isinstance(node, ast.Assign):
            add(ln, "assign", _reads(node.value), [p for t in node.targets for p in _targets(t)] + _mutated(node.value))
            # a, b = x, f(y): each name gets its own value, so it only depends on its own side.
            t, v = node.targets[0], node.value
            if (
                len(node.targets) == 1
                and isinstance(t, (ast.Tuple, ast.List))
                and isinstance(v, (ast.Tuple, ast.List))
                and len(t.elts) == len(v.elts)
                and not any(isinstance(e, ast.Starred) for e in t.elts + v.elts)
            ):
                info[ln]["p"] = [[p, _reads(ve)] for te, ve in zip(t.elts, v.elts) for p in _targets(te)]
        elif isinstance(node, ast.AugAssign):
            tp = _targets(node.target)
            add(ln, "aug", tp + _reads(node.value), tp + _mutated(node.value))
        elif isinstance(node, ast.AnnAssign):
            add(ln, "assign", _reads(node.value), _targets(node.target) + _mutated(node.value))
        elif isinstance(node, (ast.For, ast.AsyncFor)):
            add(ln, "for", _reads(node.iter), _targets(node.target))
        elif isinstance(node, (ast.While, ast.If)):
            add(ln, "test", _reads(node.test), _mutated(node.test))
        elif isinstance(node, ast.Return):
            add(ln, "return", _reads(node.value), _mutated(node.value))
        elif isinstance(node, ast.Expr):
            add(ln, "expr", _reads(node.value), _mutated(node.value))
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            add(ln, "def", [], [{"n": node.name, "ops": []}])
            a = node.args
            positional = a.posonlyargs + a.args
            defaults = [x.arg for x in positional[len(positional) - len(a.defaults):]] if a.defaults else []
            defaults += [x.arg for x, d in zip(a.kwonlyargs, a.kw_defaults) if d is not None]
            info[ln]["d"] = defaults
        elif isinstance(node, ast.ClassDef):
            add(ln, "def", [], [{"n": node.name, "ops": []}])
        elif isinstance(node, ast.Delete):
            add(ln, "del", [], [p for t in node.targets for p in _targets(t)])
        else:
            add(ln, "other", [], [])
    return info


def run_trace(code, stdin="", max_steps=MAX_STEPS):
    rec = Recorder(int(max_steps))
    result = {"steps": rec.steps, "stdout": "", "error": None, "limit": False, "maxSteps": rec.max_steps, "lines": {}}

    try:
        compiled = compile(code, USER_FILE, "exec")
    except SyntaxError as e:
        result["error"] = {
            "type": "SyntaxError",
            "msg": e.msg or "invalid syntax",
            "line": e.lineno or 1,
            "col": e.offset or 0,
            "step": None,
        }
        return json.dumps(result)

    try:
        result["lines"] = line_info(ast.parse(code))
    except Exception:  # analysis is a bonus: never let it stop the run
        result["lines"] = {}

    lines = iter(stdin.splitlines())

    def fake_input(prompt=""):
        rec.out.write(str(prompt))
        try:
            line = next(lines)
        except StopIteration:
            raise EOFError("input() asked for more lines than you gave in the input box") from None
        rec.out.write(line + "\n")
        return line

    safe_builtins = dict(vars(builtins))
    safe_builtins["input"] = fake_input
    user_globals = {"__name__": "__main__", "__builtins__": safe_builtins}
    rec.globals = user_globals

    old_out, old_limit = sys.stdout, sys.getrecursionlimit()
    sys.stdout = rec.out
    sys.setrecursionlimit(400)
    sys.settrace(rec.trace)
    try:
        exec(compiled, user_globals)
    except StepLimit:
        result["limit"] = True
    except BaseException as e:  # the student's own uncaught error
        tb = e.__traceback__
        lines = []
        while tb is not None:
            if tb.tb_frame.f_code.co_filename == USER_FILE:
                lines.append(tb.tb_lineno)
            tb = tb.tb_next
        line = lines[-1] if lines else None
        if isinstance(e, RecursionError) and len(lines) >= 2:
            line = lines[-2]  # the recursive call, not the def line Python was entering
        result["error"] = {
            "type": type(e).__name__,
            "msg": _short(str(e), 300),
            "line": line,
            "col": 0,
            "step": len(rec.steps) - 1 if rec.steps else None,
        }
    finally:
        sys.settrace(None)
        sys.stdout = old_out
        sys.setrecursionlimit(old_limit)

    result["stdout"] = rec.out.getvalue()[:MAX_OUT]
    return json.dumps(result)
