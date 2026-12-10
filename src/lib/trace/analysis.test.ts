import { beforeAll, describe, expect, it } from "vitest";
import { DRILLS, EXAMPLES, exampleById, practiceFor } from "../examples";
import { CONCEPT_KEYS } from "./analysis";
import { traceForAI } from "./ai-context";
import { changedKeys, errorStep, formatValue, questionAt, ruleHint } from "./analysis";
import { loadTracer, trace } from "./test-python";

beforeAll(loadTracer, 120_000);

const run = (id: string) => {
  const ex = exampleById(id)!;
  return trace(ex.code, ex.stdin ?? "");
};

describe("built-in examples fail the way their blurb says", () => {
  it("reverse-list returns None, so nothing is printed", () => {
    expect(run("reverse-list").stdout).toBe("[]\n");
  });
  it("board puts an X in every row", () => {
    expect(run("board").stdout).toBe("X| | \nX| | \nX| | \n");
  });
  it("binary-search finds 47 and crashes looking for 99", () => {
    const t = run("binary-search");
    expect(t.stdout).toBe("3\n");
    expect(t.error).toMatchObject({ type: "IndexError", line: 5 });
    // The error step is inside find, where mid is still visible.
    const at = t.steps[errorStep(t)!];
    expect(at.func).toBe("find");
    expect(ruleHint(t).text).toContain("mid = 5, items has 5 items (indexes 0 to 4)");
  });
  it("factorial works for 4 and recurses forever for 0", () => {
    const t = run("factorial");
    expect(t.stdout).toBe("24\n");
    expect(t.limit || t.error?.type === "RecursionError").toBe(true);
    if (t.error) expect(t.error.line).toBe(4);
    expect(ruleHint(t).concept).toBe("recursion");
  });
  it("remove-failing skips a grade after each removal", () => {
    expect(run("remove-failing").stdout).toBe("[38, 72, 50, 88]\n");
  });
  it("average prints the number, then None", () => {
    expect(run("average").stdout).toBe("5.0\nAverage is None\n");
  });
  it("countdown never ends", () => {
    const t = run("countdown");
    expect(t.limit).toBe(true);
    expect(ruleHint(t).concept).toBe("infinite-loop");
  });
  it("bst runs cleanly", () => {
    const t = run("bst");
    expect(t.error).toBeNull();
    expect(t.stdout).toBe("root is 50\n");
  });
  it("every example fits in the step budget used for the AI context", () => {
    for (const ex of EXAMPLES) {
      const text = traceForAI(trace(ex.code, ex.stdin ?? ""));
      expect(text.length, ex.id).toBeLessThan(40_000);
    }
  });
});

describe("practice drills", () => {
  it("run cleanly and give at least three questions each", () => {
    for (const d of DRILLS) {
      const t = trace(d.code);
      expect(t.error, d.id).toBeNull();
      expect(t.limit, d.id).toBe(false);
      const asked = t.steps.filter((_, i) => questionAt(t, i, d.code.split("\n"))).length;
      expect(asked, d.id).toBeGreaterThanOrEqual(3);
    }
  });

  it("cover every idea with at least one program", () => {
    for (const c of CONCEPT_KEYS) expect(practiceFor(c).length, c).toBeGreaterThan(0);
  });
});

describe("questions come from the real trace", () => {
  it("asks about the shared list after an append through the other name", () => {
    const t = trace("a = [1, 2]\nb = a\nb.append(3)\nprint(a)\n");
    const q = questionAt(t, 2)!;
    expect(q.prompt).toBe("After line 3 runs, what will a be?");
    expect(q.answer).toBe("[1, 2, 3]");
    expect(q.choices).toContain("[1, 2]");
    expect(q.concept).toBe("aliasing");
  });

  it("offers the 'separate rows' answer on the aliased board", () => {
    const t = run("board");
    const q = questionAt(t, 1)!;
    expect(q.prompt).toBe("After line 2 runs, what will board be?");
    expect(q.answer).toBe("[['X', ' ', ' '], ['X', ' ', ' '], ['X', ' ', ' ']]");
    expect(q.choices).toContain("[['X', ' ', ' '], [' ', ' ', ' '], [' ', ' ', ' ']]");
    expect(q.concept).toBe("aliasing");
  });

  it("does not quiz on a brand-new list literal", () => {
    const q = questionAt(run("board"), 0);
    expect(q?.subject).not.toBe("board");
  });

  it("asks about the name that changed without being mentioned on the line", () => {
    const code = "mine = [1]\nyours = mine\nmine.append(2)\n";
    const t = trace(code);
    expect(questionAt(t, 2, code.split("\n"))!.subject).toBe("yours");
  });

  it("never offers the right answer twice and always includes it", () => {
    const t = run("binary-search");
    let asked = 0;
    for (let i = 0; i < t.steps.length; i++) {
      const q = questionAt(t, i);
      if (!q) continue;
      asked++;
      expect(q.choices).toContain(q.answer);
      expect(new Set(q.choices).size).toBe(q.choices.length);
      expect(q.choices.length).toBeGreaterThanOrEqual(2);
    }
    expect(asked).toBeGreaterThan(5);
  });

  it("asks which line runs next only where the run branched", () => {
    const t = trace("for x in [3, 8]:\n    if x > 5:\n        print('big')\nprint('done')\n");
    const branch = t.steps.findIndex((s, i) => s.line === 2 && t.steps[i + 1]?.line === 1);
    const q = questionAt(t, branch)!;
    expect(q.concept).toBe("control-flow");
    expect(q.answer).toBe("line 1");
    expect(q.choices).toContain("line 3");
    const straight = trace("x = 3\nprint(x)\n");
    expect(questionAt(straight, 1)).toBeNull();
  });
});

describe("helpers", () => {
  it("formats values like Python prints them", () => {
    const t = trace("d = {'a': [1, None], 'b': (2,)}\n");
    const end = t.steps[t.steps.length - 1];
    expect(formatValue(end.globals[0][1], end.heap)).toBe("{'a': [1, None], 'b': (2,)}");
  });

  it("marks the list cell that changed", () => {
    const t = trace("xs = [1, 2, 3]\nxs[1] = 9\nprint(xs)\n");
    const ref = t.steps[2].globals[0][1];
    if (ref.t !== "ref") throw new Error("expected ref");
    expect(changedKeys(t.steps[1], t.steps[2])).toEqual(new Set([`h:${ref.id}:1`]));
  });

  it("points the offline hint at the None that caused an AttributeError", () => {
    const t = trace("node = None\nprint(node.val)\n");
    const h = ruleHint(t);
    expect(h.concept).toBe("none-handling");
    expect(h.text).toContain("node is None");
  });

  it("walks back from a wrong print through the values the calls returned", () => {
    const h = ruleHint(run("reverse-list"), "Print [3, 2, 1].");
    expect(h.text).toContain("Line 24 printed “[]”");
    expect(h.text).toContain("reverse returned None");
    expect(h.text).toContain("to_list returned []");
    expect(h.concept).toBeNull();
  });

  it("spots a function that printed instead of returning", () => {
    const h = ruleHint(run("average"));
    expect(h.text).toContain("average returned None");
    expect(h.concept).toBe("return-vs-print");
  });

  it("keeps the AI context short for long runs but keeps the error moment", () => {
    const t = run("countdown");
    const text = traceForAI(t);
    expect(text).toContain("steps skipped");
    expect(text.split("\n").length).toBeLessThan(140);
    expect(text).toContain("did not finish");
  });
});
