import { beforeAll, describe, expect, it } from "vitest";
import { DRILLS, EXAMPLES, exampleById } from "../examples";
import { loadTracer, trace } from "./test-python";
import type { Trace, Value } from "./types";
import { chainText, labelFor, why, type Loc, type WhyLink } from "./why";

beforeAll(loadTracer, 120_000);

const last = (t: Trace) => t.steps.length - 1;
const ref = (v: Value | undefined) => {
  if (v?.t !== "ref") throw new Error("expected a reference");
  return v.id;
};
const flat = (l: WhyLink): WhyLink[] => [l, ...l.children.flatMap(flat)];
const global = (name: string): Loc => ({ kind: "var", frame: "g", name });

describe("why does this have this value?", () => {
  it("finds the line that changed a list through another name, and says they are one list", () => {
    const code = "a = [1, 2]\nb = a\nb.append(3)\nprint(a)\n";
    const t = trace(code);
    const end = t.steps[last(t)];
    const list = ref(end.globals.find(([n]) => n === "a")![1]);
    const chain = why(t, code, last(t), { kind: "cell", obj: list, key: "i:2" });
    expect(chain.root.line).toBe(3);
    expect(chain.root.text).toContain("changed b in place");
    expect(chain.root.note).toContain("a and b are the same list");
    expect(chain.root.children.find((c) => c.kind === "alias")?.line).toBe(2);
    expect(chain.concept).toBe("aliasing");
  });

  it("explains the tic-tac-toe board: one write, three rows, shared since line 1", () => {
    const ex = exampleById("board")!;
    const t = trace(ex.code);
    const at = t.steps.findIndex((s) => s.line === 4);
    const board = ref(t.steps[at].globals.find(([n]) => n === "board")![1]);
    const row = ref((t.steps[at].heap[board] as { items: Value[] }).items[2]);
    const loc: Loc = { kind: "cell", obj: row, key: "i:0" };
    const chain = why(t, ex.code, at, loc);
    expect(labelFor(t.steps[at], loc)).toBe("board[0][0]");
    expect(chain.root.line).toBe(2);
    expect(chain.root.note).toContain("board[0], board[1] and board[2] are all one list");
    const alias = chain.root.children.find((c) => c.kind === "alias")!;
    expect(alias.line).toBe(1);
    expect(alias.code).toBe('board = [[" "] * 3] * 3');
  });

  it("traces a None back through a function that printed instead of returning", () => {
    const ex = exampleById("average")!;
    const t = trace(ex.code);
    const chain = why(t, ex.code, last(t), global("result"));
    expect(chain.root.text).toBe("Line 4 created result as None.");
    const gone = chain.root.children[0];
    expect(gone.kind).toBe("no-return");
    expect(gone.text).toContain("average reached its last line (2) without a return statement");
    expect(chain.concept).toBe("return-vs-print");
  });

  it("follows a lost linked list back to the pointer that ran off the end", () => {
    const code = [
      "class Node:",
      "    def __init__(self, val, next=None):",
      "        self.val = val",
      "        self.next = next",
      "",
      "def reverse(head):",
      "    prev = None",
      "    cur = head",
      "    while cur:",
      "        nxt = cur.next",
      "        cur.next = prev",
      "        prev = cur",
      "        cur = nxt",
      "    return cur",
      "",
      "head = Node(1, Node(2, Node(3)))",
      "new_head = reverse(head)",
      "",
    ].join("\n");
    const t = trace(code);
    const chain = why(t, code, last(t), global("new_head"));
    const links = flat(chain.root);
    expect(chain.root.line).toBe(17);
    expect(links.some((l) => l.kind === "return" && l.text === "reverse returned None from line 14.")).toBe(true);
    expect(links.some((l) => l.label === "cur" && l.line === 13)).toBe(true);
    expect(links.some((l) => l.label === "nxt" && l.line === 10)).toBe(true);
    expect(links.some((l) => l.label === "cur.next")).toBe(true);
    expect(links[links.length - 1].text).toBe("The call to __init__ on line 16 did not pass next, so it took its default, None, from line 2.");
    expect(chain.concept).toBe("none-handling");
    expect(chainText(chain)).toContain("step #");
  });

  it("explains an index from the two variables it was computed from", () => {
    const ex = exampleById("binary-search")!;
    const t = trace(ex.code);
    const at = t.steps.findIndex((s) => s.event === "exception");
    const frame = t.steps[at].stack[t.steps[at].stack.length - 1];
    const chain = why(t, ex.code, at, { kind: "var", frame: frame.id, name: "mid" });
    expect(chain.root.line).toBe(4);
    const kids = chain.root.children.map((c) => `${c.label}@${c.line}`);
    expect(kids).toContain("lo@8");
    expect(kids).toContain("hi@2");
  });

  it("in a, b = x, y, gives each name only its own side", () => {
    const code = "items = [1, 2, 3]\nlo, hi = 0, len(items)\n";
    const t = trace(code);
    const lo = why(t, code, last(t), global("lo"));
    expect(lo.root.text).toBe("Line 2 created lo as 0.");
    expect(lo.root.children).toHaveLength(0);
    const hi = why(t, code, last(t), global("hi"));
    expect(hi.root.children.map((c) => c.label)).toEqual(["items"]);
  });

  it("follows a swap to the cell each value came from", () => {
    const code = "a = [7, 9]\na[0], a[1] = a[1], a[0]\n";
    const t = trace(code);
    const list = ref(t.steps[last(t)].globals.find(([n]) => n === "a")![1]);
    const chain = why(t, code, last(t), { kind: "cell", obj: list, key: "i:0" });
    expect(chain.root.text).toBe("Line 2 set a[0] to 9.");
    expect(chain.root.children.map((c) => c.label)).toEqual(["a[1]"]);
  });

  it("explains a parameter by the argument the caller passed", () => {
    const code = "def double(x):\n    return x * 2\n\nn = 21\nprint(double(n))\n";
    const t = trace(code);
    const at = t.steps.findIndex((s) => s.func === "double" && s.event === "line");
    const f = t.steps[at].stack[0];
    const chain = why(t, code, at, { kind: "var", frame: f.id, name: "x" });
    expect(chain.root.kind).toBe("param");
    expect(chain.root.text).toBe("x came in as 21 when double was called on line 5.");
    expect(chain.root.children[0].label).toBe("n");
    expect(chain.root.children[0].line).toBe(4);
  });

  it("does not walk every loop iteration for x += 1", () => {
    const code = "total = 0\nfor s in [4, 8, 15]:\n    total += s\nprint(total)\n";
    const t = trace(code);
    const chain = why(t, code, last(t), global("total"));
    expect(chain.root.line).toBe(3);
    expect(chain.root.children.some((c) => c.kind === "previous" && c.text === "Just before, total was 12.")).toBe(true);
    expect(flat(chain.root).length).toBeLessThan(8);
  });

  it("says what a list held when it was made, then lists each change and the name it went through", () => {
    const code = "mine = ['intro', 'verse']\nyours = mine\nyours.append('bridge')\nmine.append('outro')\n";
    const t = trace(code);
    const chain = why(t, code, last(t), global("mine"));
    expect(chain.root.text).toBe("Line 1 created mine as a new list: ['intro', 'verse'].");
    expect(chain.root.note).toContain("mine and yours are the same list");
    const changes = chain.root.children.filter((c) => c.kind === "changed");
    expect(changes.map((c) => c.text)).toEqual([
      "Line 3 changed it through yours: ['intro', 'verse'] became ['intro', 'verse', 'bridge'].",
      "Line 4 changed it through mine: ['intro', 'verse', 'bridge'] became ['intro', 'verse', 'bridge', 'outro'].",
    ]);
    expect(changes[0].note).toContain("yours and mine are the same list");
    expect(chain.concept).toBe("aliasing");
  });

  it("treats building an object as creating it, not as a function that forgot to return", () => {
    const ex = exampleById("reverse-list")!;
    const t = trace(ex.code);
    const chain = why(t, ex.code, last(t), global("head"));
    expect(chain.root.text).toBe("Line 23 created head as a new Node: Node(val=1, next=Node(…)).");
    expect(flat(chain.root).some((l) => l.kind === "no-return")).toBe(false);
    const change = chain.root.children.find((c) => c.kind === "changed")!;
    expect(change.text).toBe("Line 11 changed it through cur: Node(val=1, next=Node(…)) became Node(val=1, next=None).");
    expect(change.note).toBe("cur and head are the same Node in memory, so changing one changed the other.");
  });

  it("follows an argument that another call on the same line returned", () => {
    const ex = exampleById("reverse-list")!;
    const t = trace(ex.code);
    const at = t.steps.findIndex((s) => s.func === "to_list" && s.event === "line");
    const frame = t.steps[at].stack[t.steps[at].stack.length - 1];
    const chain = why(t, ex.code, at, { kind: "var", frame: frame.id, name: "node" });
    expect(chain.root.text).toBe("node came in as None when to_list was called on line 24.");
    const links = flat(chain.root);
    expect(links[1].text).toBe("reverse returned None from line 14.");
    expect(links.some((l) => l.text === "Line 13 set cur to None.")).toBe(true);
    expect(links.some((l) => l.label === "head")).toBe(false);
  });

  it("tags removing from a list inside a loop over it", () => {
    const ex = exampleById("remove-failing")!;
    const t = trace(ex.code);
    const chain = why(t, ex.code, last(t), global("grades"));
    expect(chain.root.text).toBe("Line 1 created grades as a new list: [45, 38, 72, 50, 29, 88].");
    expect(chain.root.children[0].text).toBe("Line 4 changed it 2 times through grades, from [45, 38, 72, 50, 29, 88] to [38, 72, 50, 88].");
    expect(chain.concept).toBe("mutation");
  });

  it("answers for every value of every built-in program without failing", () => {
    let asked = 0;
    const started = Date.now();
    for (const ex of [...EXAMPLES, ...DRILLS]) {
      const t = trace(ex.code, ex.stdin ?? "");
      const every = Math.max(1, Math.floor(t.steps.length / 12));
      for (let at = 0; at < t.steps.length; at += every) {
        const s = t.steps[at];
        const locs: Loc[] = [
          ...s.globals.map(([name]) => global(name)),
          ...s.stack.flatMap((f) => f.vars.map(([name]) => ({ kind: "var", frame: f.id, name }) as Loc)),
          ...Object.entries(s.heap).flatMap(([id, o]): Loc[] =>
            o.k === "list" ? o.items.map((_, i) => ({ kind: "cell", obj: id, key: `i:${i}` })) : o.k === "obj" ? o.attrs.map(([k]) => ({ kind: "cell", obj: id, key: `a:${k}` })) : [],
          ),
        ];
        for (const loc of locs) {
          const chain = why(t, ex.code, at, loc);
          expect(chain.root.text.length, `${ex.id} #${at + 1}`).toBeGreaterThan(5);
          expect(flat(chain.root).every((l) => l.step >= 0 && l.step < t.steps.length)).toBe(true);
          asked++;
        }
      }
    }
    expect(asked).toBeGreaterThan(300);
    expect(Date.now() - started).toBeLessThan(20_000);
  }, 60_000);
});
