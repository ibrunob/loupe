import { beforeAll, describe, expect, it } from "vitest";
import { loadTracer, trace } from "./test-python";
import type { HeapObject, Trace } from "./types";

beforeAll(loadTracer, 120_000);

const lastStep = (t: Trace) => t.steps[t.steps.length - 1];

describe("tracer", () => {
  it("records one step per executed line with the variables at that moment", () => {
    const t = trace("x = 1\ny = x + 1\nprint(y)\n");
    const lines = t.steps.filter((s) => s.event === "line").map((s) => s.line);
    expect(lines).toEqual([1, 2, 3]);
    expect(t.steps[1].globals).toEqual([["x", { t: "num", v: "1" }]]);
    expect(t.stdout).toBe("2\n");
    expect(t.error).toBeNull();
  });

  it("shows two names pointing at the same list as the same heap object", () => {
    const t = trace("a = [1, 2]\nb = a\nb.append(3)\n");
    const end = lastStep(t);
    const [a, b] = [end.globals.find(([n]) => n === "a")![1], end.globals.find(([n]) => n === "b")![1]];
    expect(a).toEqual(b);
    if (a.t !== "ref") throw new Error("expected a reference");
    expect((end.heap[a.id] as Extract<HeapObject, { items: unknown }>).items).toHaveLength(3);
  });

  it("builds a call stack for recursion and records return values", () => {
    const t = trace("def f(n):\n    if n == 0:\n        return 0\n    return n + f(n - 1)\n\nr = f(3)\n");
    const deepest = Math.max(...t.steps.map((s) => s.stack.length));
    expect(deepest).toBe(4);
    const returns = t.steps.filter((s) => s.event === "return").map((s) => s.stack[s.stack.length - 1].ret);
    expect(returns.map((r) => (r?.t === "num" ? r.v : null))).toEqual(["0", "1", "3", "6"]);
  });

  it("links objects so a linked list can be drawn", () => {
    const code = [
      "class Node:",
      "    def __init__(self, val, next=None):",
      "        self.val = val",
      "        self.next = next",
      "",
      "head = Node(1, Node(2))",
    ].join("\n");
    const end = lastStep(trace(code));
    const head = end.globals.find(([n]) => n === "head")![1];
    if (head.t !== "ref") throw new Error("expected a reference");
    const node = end.heap[head.id];
    expect(node.k).toBe("obj");
    if (node.k !== "obj") return;
    expect(node.cls).toBe("Node");
    const next = node.attrs.find(([k]) => k === "next")![1];
    expect(next.t).toBe("ref");
  });

  it("reports an uncaught error with its line and the step where it surfaced", () => {
    const t = trace("items = [1, 2, 3]\nprint(items[3])\n");
    expect(t.error?.type).toBe("IndexError");
    expect(t.error?.line).toBe(2);
    expect(t.steps.some((s) => s.event === "exception")).toBe(true);
  });

  it("reports a syntax error without running anything", () => {
    const t = trace("def f(:\n  pass\n");
    expect(t.error?.type).toBe("SyntaxError");
    expect(t.error?.line).toBe(1);
    expect(t.steps).toHaveLength(0);
  });

  it("stops an infinite loop at the step limit instead of hanging", () => {
    const t = trace("i = 0\nwhile i < 10:\n    i = i\n", "", 200);
    expect(t.limit).toBe(true);
    expect(t.steps).toHaveLength(200);
  });

  it("feeds input() from the input box and echoes it to the output", () => {
    const t = trace("name = input('Name? ')\nprint('hi', name)\n", "Ada");
    expect(t.stdout).toBe("Name? Ada\nhi Ada\n");
  });

  it("keeps deep recursion small: true depth recorded, middle frames hidden", () => {
    const t = trace("def down(n):\n    return 0 if n == 0 else down(n - 1)\n\ndown(60)\n");
    const deepest = t.steps.reduce((a, s) => (s.depth > a.depth ? s : a));
    expect(deepest.depth).toBe(61);
    expect(deepest.stack).toHaveLength(24);
    expect(deepest.hidden).toEqual({ after: 4, count: 37 });
  });

  it("does not leak variables between runs", () => {
    trace("secret = 42\n");
    const t = trace("print(globals().get('secret'))\n");
    expect(t.stdout).toBe("None\n");
  });
});
