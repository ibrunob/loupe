import type { HeapObject, Step, Trace, Value } from "./types";

/** The misunderstandings Loupe tracks for each student. */
export const CONCEPTS = {
  aliasing: { label: "Shared references", line: "Two names, one object: changing it through one changes it for both." },
  "off-by-one": { label: "Loop bounds and indices", line: "Starting, stopping or indexing one step too early or too late." },
  recursion: { label: "Recursion", line: "Base cases, and what each call returns to the one above it." },
  "none-handling": { label: "None values", line: "Using a value that is None, often the end of a list or a missing return." },
  "control-flow": { label: "Control flow", line: "Which branch runs, and when a loop stops." },
  "infinite-loop": { label: "Loops that never end", line: "The value the loop condition depends on never changes." },
  mutation: { label: "Changing while iterating", line: "Adding or removing items from a collection while looping over it." },
  "return-vs-print": { label: "Return vs print", line: "A function that prints a result instead of returning it." },
  state: { label: "Tracking state", line: "Keeping track of how variables change line by line." },
} as const;

export type Concept = keyof typeof CONCEPTS;
export const CONCEPT_KEYS = Object.keys(CONCEPTS) as Concept[];

// ---------------------------------------------------------------------------
// Formatting values the way Python would print them, depth-limited.

export function formatValue(v: Value | undefined, heap: Record<string, HeapObject>, depth = 2): string {
  if (!v) return "not defined";
  switch (v.t) {
    case "none":
      return "None";
    case "bool":
      return v.v ? "True" : "False";
    case "num":
      return v.v;
    case "str":
      return `'${v.v.replace(/'/g, "\\'")}'`;
    case "ref": {
      const o = heap[v.id];
      if (!o) return "…";
      if (depth <= 0) return o.k === "obj" ? `${o.cls}(…)` : o.k === "list" ? "[…]" : o.k === "dict" ? "{…}" : "…";
      const f = (x: Value) => formatValue(x, heap, depth - 1);
      const more = (n: number) => (n > 0 ? `, … ${n} more` : "");
      switch (o.k) {
        case "list":
          return `[${o.items.map(f).join(", ")}${more(o.more)}]`;
        case "tuple":
          return `(${o.items.map(f).join(", ")}${o.items.length === 1 ? "," : ""}${more(o.more)})`;
        case "set":
          return o.items.length ? `{${o.items.map(f).join(", ")}${more(o.more)}}` : "set()";
        case "dict":
          return `{${o.entries.map(([k, val]) => `${f(k)}: ${f(val)}`).join(", ")}${more(o.more)}}`;
        case "obj":
          return `${o.cls}(${o.attrs.map(([k, val]) => `${k}=${f(val)}`).join(", ")})`;
        case "func":
          return `function ${o.name}(${o.params.join(", ")})`;
        case "class":
          return `class ${o.name}`;
        case "other":
          return o.repr;
      }
    }
  }
}

/** Variables of the innermost frame, or the globals at module level. */
export function scopeVars(step: Step): [string, Value][] {
  return step.stack.length ? step.stack[step.stack.length - 1].vars : step.globals;
}

export function scopeName(step: Step): string {
  return step.stack.length ? step.stack[step.stack.length - 1].func : "global";
}

// ---------------------------------------------------------------------------
// What changed between two steps (drives the highlight).

const key = (v: Value) => JSON.stringify(v);

export function changedKeys(prev: Step | undefined, cur: Step): Set<string> {
  const out = new Set<string>();
  if (!prev) return out;
  const before = new Map(prev.globals.map(([n, v]) => [`g:${n}`, key(v)]));
  for (const [n, v] of cur.globals) if (before.get(`g:${n}`) !== key(v)) out.add(`g:${n}`);
  const prevFrames = new Map(prev.stack.map((f) => [f.id, new Map(f.vars.map(([n, v]) => [n, key(v)]))]));
  for (const f of cur.stack) {
    const pf = prevFrames.get(f.id);
    for (const [n, v] of f.vars) if (!pf || pf.get(n) !== key(v)) out.add(`${f.id}:${n}`);
  }
  for (const [id, o] of Object.entries(cur.heap)) {
    const p = prev.heap[id];
    if (!p) {
      out.add(`h:${id}`);
      continue;
    }
    if (o.k === "list" || o.k === "tuple" || o.k === "set") {
      const pi = p.k === o.k ? p.items : [];
      o.items.forEach((v, i) => pi[i] && key(pi[i]) === key(v) ? null : out.add(`h:${id}:${i}`));
    } else if (o.k === "dict" && p.k === "dict") {
      const pm = new Map(p.entries.map(([k, v]) => [key(k), key(v)]));
      o.entries.forEach(([k, v]) => (pm.get(key(k)) === key(v) ? null : out.add(`h:${id}:${key(k)}`)));
    } else if (o.k === "obj" && p.k === "obj") {
      const pm = new Map(p.attrs.map(([k, v]) => [k, key(v)]));
      o.attrs.forEach(([k, v]) => (pm.get(k) === key(v) ? null : out.add(`h:${id}:${k}`)));
    }
  }
  return out;
}

export function depthSeries(trace: Trace): number[] {
  return trace.steps.map((s) => s.depth);
}

/** Index of the step where things went wrong, if they did. */
export function errorStep(trace: Trace): number | null {
  if (!trace.error) return null;
  // The step where the uncaught error was raised, inside the function that raised it,
  // so its local variables are still on screen.
  for (let i = trace.steps.length - 1; i >= 0; i--) {
    const s = trace.steps[i];
    if (s.event === "exception" && s.exc?.type === trace.error.type) return i;
  }
  return trace.error.step;
}

// ---------------------------------------------------------------------------
// "What happens next?" questions, generated from the real trace.

export interface Question {
  step: number;
  /** The step where the answer shows: the next one, or the end of a function call on this line. */
  reveal: number;
  prompt: string;
  /** The code shown in the prompt (a variable name or a line number). */
  subject: string;
  choices: string[];
  answer: string;
  concept: Concept;
  explain: string;
}

function seeded(n: number) {
  let s = n * 9301 + 49297;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function shuffle<T>(xs: T[], seed: number): T[] {
  const r = seeded(seed);
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function conceptFor(trace: Trace, i: number, j: number, name: string, before: Value | undefined, after: Value, viaCall: boolean): Concept {
  const cur = trace.steps[i];
  const funcs = cur.stack.map((f) => f.func);
  if (after.t === "none") return viaCall ? "return-vs-print" : "none-handling";
  if (after.t === "ref") {
    const others = scopeVars(trace.steps[j]).filter(([n, v]) => n !== name && v.t === "ref" && v.id === after.id);
    if (others.length || (before?.t === "ref" && before.id === after.id)) return "aliasing";
  }
  if (new Set(funcs).size < funcs.length) return "recursion";
  const seenLine = trace.steps.slice(0, i).some((s) => s.line === cur.line && s.event === "line");
  if (seenLine && after.t === "num" && before?.t === "num") {
    const d = Number(after.v) - Number(before.v);
    if (Math.abs(d) === 1) return "off-by-one";
  }
  return "state";
}

/**
 * What someone would expect if they did not know an object can appear in two
 * places at once: every repeat of a shared object keeps its value from before
 * the step. Null when nothing is shared or the step did not touch a shared object.
 */
export function formatNaive(v: Value, now: Record<string, HeapObject>, before: Record<string, HeapObject>): string | null {
  const seen = new Set<string>();
  let differs = false;
  const fmt = (x: Value, depth: number): string => {
    if (x.t !== "ref") return formatValue(x, now, 0);
    const repeat = seen.has(x.id);
    seen.add(x.id);
    const heap = repeat && before[x.id] ? before : now;
    if (repeat && before[x.id] && JSON.stringify(before[x.id]) !== JSON.stringify(now[x.id])) differs = true;
    const o = heap[x.id];
    if (!o || depth <= 0) return formatValue(x, heap, 0);
    const f = (y: Value) => fmt(y, depth - 1);
    switch (o.k) {
      case "list":
        return `[${o.items.map(f).join(", ")}]`;
      case "tuple":
        return `(${o.items.map(f).join(", ")}${o.items.length === 1 ? "," : ""})`;
      case "dict":
        return `{${o.entries.map(([k, val]) => `${f(k)}: ${f(val)}`).join(", ")}}`;
      case "obj":
        return `${o.cls}(${o.attrs.map(([k, val]) => `${k}=${f(val)}`).join(", ")})`;
      default:
        return formatValue(x, heap, depth);
    }
  };
  const text = fmt(v, 2);
  return differs ? text : null;
}

/**
 * A question about the step that is about to run: what a variable will hold
 * after it, or, when no variable changes, which line runs next.
 */
export function questionAt(trace: Trace, i: number, source?: string[]): Question | null {
  const cur = trace.steps[i];
  if (!cur || cur.event !== "line" || !trace.steps[i + 1]) return null;
  // A line that calls a function: ask about the moment the line is done, after the call returns.
  let j = i + 1;
  const viaCall = trace.steps[j].event === "call";
  while (viaCall && j < trace.steps.length && trace.steps[j].depth > cur.depth) j++;
  const next = trace.steps[j];
  if (!next || next.event === "exception") return null;

  const sameScope = scopeName(cur) === scopeName(next) && cur.stack.length === next.stack.length;
  if (sameScope) {
    const before = new Map(scopeVars(cur).map(([n, v]) => [n, formatValue(v, cur.heap)]));
    const nextVars = scopeVars(next);
    const allChanged = nextVars.filter(([n, v]) => before.get(n) !== formatValue(v, next.heap));
    // Prefer a name the line never mentions: it changed through another name, which is the surprise worth asking about.
    const text = source?.[cur.line - 1] ?? "";
    const unseen = allChanged.find(([n]) => !new RegExp(`\\b${n.replace(/[^\w]/g, "")}\\b`).test(text));
    const changed = (text && unseen) || allChanged[0];
    const old = changed ? before.get(changed[0]) : undefined;
    // A brand-new name for a list or object is just its literal: ask about control flow instead.
    if (changed && !(old === undefined && changed[1].t === "ref")) {
      const [name, value] = changed;
      const answer = formatValue(value, next.heap);
      // Most tempting wrong answers first: the shared-object blind spot, the old value, one-off numbers.
      const ranked: string[] = [];
      const naive = formatNaive(value, next.heap, cur.heap);
      if (naive) ranked.push(naive);
      if (old) ranked.push(old);
      if (value.t === "num" && /^-?\d+$/.test(value.v)) ranked.push(String(Number(value.v) + 1), String(Number(value.v) - 1));
      const others = nextVars
        .filter(([n]) => n !== name)
        .map(([, v]) => formatValue(v, next.heap))
        .filter((v) => !/^(function|class) /.test(v));
      ranked.push(...shuffle(others, i), "None");
      const distractors = [...new Set(ranked)].filter((c) => c !== answer && c.length <= 160).slice(0, 3);
      const oldValue = scopeVars(cur).find(([n]) => n === name)?.[1];
      return {
        step: i,
        reveal: j,
        subject: name,
        prompt: `After line ${cur.line} runs, what will ${name} be?`,
        choices: shuffle([answer, ...distractors], i + 7),
        answer,
        concept: naive ? "aliasing" : conceptFor(trace, i, j, name, oldValue, value, viaCall),
        explain: naive
          ? `${name} holds the same inner object more than once, so one change shows up in every place that object appears.`
          : old
            ? `${name} goes from ${old} to ${answer}.`
            : `${name} is created with the value ${answer}.`,
      };
    }
  }

  // Nothing worth asking about a value: ask about control flow, but only where this run branched.
  if (next.event !== "line") return null;
  const seenNext = successors(trace).get(`${cur.func}:${cur.line}`);
  if (!seenNext || seenNext.size < 2) return null;
  const answer = `line ${next.line}`;
  const options = [...seenNext, cur.line + 1].filter((l) => l !== next.line && l > 0).map((l) => `line ${l}`);
  return {
    step: i,
    reveal: j,
    subject: `line ${cur.line}`,
    prompt: `After line ${cur.line}, which line runs next?`,
    choices: shuffle([answer, ...new Set(options)].slice(0, 4), i + 3),
    answer,
    concept: "control-flow",
    explain: `This time Python continues at line ${next.line}.`,
  };
}

const successorCache = new WeakMap<Trace, Map<string, Set<number>>>();

/** For each line, every line that ran right after it somewhere in this run (same function). */
function successors(trace: Trace): Map<string, Set<number>> {
  const hit = successorCache.get(trace);
  if (hit) return hit;
  const map = new Map<string, Set<number>>();
  trace.steps.forEach((s, i) => {
    const n = trace.steps[i + 1];
    if (s.event !== "line" || !n || n.event !== "line" || n.depth !== s.depth) return;
    const key = `${s.func}:${s.line}`;
    if (!map.has(key)) map.set(key, new Set());
    map.get(key)!.add(n.line);
  });
  successorCache.set(trace, map);
  return map;
}

// ---------------------------------------------------------------------------
// A compact trace for the AI tutor: one short line of facts per step.

export interface CompactStep {
  i: number;
  line: number;
  ev: string;
  fn: string;
  depth: number;
  vars: Record<string, string>;
  changed: string[];
  out?: string;
  exc?: string;
}

const clip = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function compactTrace(trace: Trace): CompactStep[] {
  return trace.steps.map((s, i) => {
    const prev = trace.steps[i - 1];
    const vars: Record<string, string> = {};
    for (const [n, v] of scopeVars(s)) {
      const val = formatValue(v, s.heap);
      if (!val.startsWith("function ") && !val.startsWith("class ")) vars[n] = clip(val);
    }
    const prevVars = prev && scopeName(prev) === scopeName(s) ? new Map(scopeVars(prev).map(([n, v]) => [n, formatValue(v, prev.heap)])) : null;
    const changed = Object.keys(vars).filter((n) => !prevVars || clip(prevVars.get(n) ?? "") !== vars[n]);
    const out = prev && s.out > prev.out ? trace.stdout.slice(prev.out, s.out) : undefined;
    return {
      i,
      line: s.line,
      ev: s.event,
      fn: s.func,
      depth: s.stack.length,
      vars,
      changed,
      ...(out ? { out: clip(out, 120) } : {}),
      ...(s.exc ? { exc: `${s.exc.type}: ${s.exc.msg}` } : {}),
    };
  });
}

// ---------------------------------------------------------------------------
// A first hint that needs no AI: read straight from the trace.

export interface RuleHint {
  text: string;
  step: number | null;
  concept: Concept | null;
}

/**
 * For a run that finished but printed the wrong thing: the last print, and the
 * values returned by the calls that fed it, so the student can check each one.
 */
function lastPrintTrail(trace: Trace) {
  const steps = trace.steps;
  let j = -1;
  for (let i = steps.length - 2; i >= 0; i--) {
    if (steps[i + 1].out > steps[i].out) {
      j = i;
      break;
    }
  }
  if (j < 0) return null;
  const base = steps[j + 1].depth;
  let k = j;
  while (k > 0 && !(steps[k].event === "line" && steps[k].depth === base)) k--;
  const printed = trace.stdout.slice(steps[k].out, steps[j + 1].out).trimEnd();
  const returnsIn = (from: number, to: number) => {
    const out: { step: number; func: string; value: string; printedInside: boolean }[] = [];
    for (let i = from; i <= to; i++) {
      const s = steps[i];
      if (s.event !== "return" || s.depth !== base + 1) continue;
      const f = s.stack[s.stack.length - 1];
      if (!f?.ret) continue;
      let start = i;
      while (start > 0 && !(steps[start].event === "call" && steps[start].stack[steps[start].stack.length - 1]?.id === f.id)) start--;
      out.push({ step: i, func: f.func, value: formatValue(f.ret, s.heap), printedInside: steps[i].out > steps[start].out });
    }
    return out;
  };
  // Calls made on the print line itself; if there were none, the last two calls before it.
  let returns = returnsIn(k + 1, j);
  const onLine = returns.length > 0;
  if (!onLine) returns = returnsIn(0, k).slice(-2);
  return { line: steps[k].line, printed, returns, onLine };
}

export function ruleHint(trace: Trace, expected = ""): RuleHint {
  const err = trace.error;
  if (err?.type === "SyntaxError") {
    return { text: `Python could not read line ${err.line}: ${err.msg}. Nothing ran yet. Check brackets, colons and indentation on that line and the one above.`, step: null, concept: null };
  }
  const deepest = trace.steps.reduce((m, s) => Math.max(m, s.depth), 0);
  if ((trace.limit || err?.type === "RecursionError") && deepest > 30) {
    const top = trace.steps[trace.steps.length - 1];
    const fn = top.stack[top.stack.length - 1]?.func ?? "a function";
    const args = top.stack[top.stack.length - 1]?.vars.slice(0, 3).map(([n, v]) => `${n} = ${formatValue(v, top.heap, 1)}`).join(", ");
    return {
      text: `${fn} kept calling itself: the stack reached ${deepest} calls deep before Python gave up.${args ? ` In the deepest call, ${args}.` : ""} Look at the first few calls: is the argument moving towards the case that returns without calling ${fn} again?`,
      step: trace.steps.length - 1,
      concept: "recursion",
    };
  }
  if (trace.limit) {
    const tail = trace.steps.slice(-200);
    const counts = new Map<number, number>();
    for (const s of tail) if (s.event === "line") counts.set(s.line, (counts.get(s.line) ?? 0) + 1);
    const hot = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const first = tail[0];
    const last = tail[tail.length - 1];
    const stuck = first && last ? scopeVars(last).filter(([n, v]) => formatValue(scopeVars(first).find(([m]) => m === n)?.[1], first.heap) === formatValue(v, last.heap)).map(([n]) => n) : [];
    return {
      text: `The program ran ${trace.maxSteps} steps without finishing, mostly around line ${hot}. ${stuck.length ? `Over the last 200 steps, ${stuck.slice(0, 3).join(", ")} never changed. ` : ""}Which value should change each time round so the loop can stop?`,
      step: trace.steps.length - 1,
      concept: "infinite-loop",
    };
  }
  if (err) {
    const at = errorStep(trace);
    const s = at !== null ? trace.steps[at] : null;
    let concept: Concept | null = null;
    let extra = "";
    if (s && /NoneType/.test(err.msg)) {
      concept = "none-handling";
      const nones = scopeVars(s).filter(([, v]) => v.t === "none").map(([n]) => n);
      if (nones.length) extra = ` At that moment ${nones.join(", ")} ${nones.length === 1 ? "is" : "are"} None.`;
    } else if (err.type === "IndexError") {
      concept = "off-by-one";
      if (s) {
        const vars = scopeVars(s);
        const ints = vars.filter(([, v]) => v.t === "num" && /^-?\d+$/.test(v.v)).map(([n, v]) => `${n} = ${v.t === "num" ? v.v : ""}`);
        const seqs = vars.flatMap(([n, v]) => {
          const o = v.t === "ref" ? s.heap[v.id] : undefined;
          if (!o || (o.k !== "list" && o.k !== "tuple")) return [];
          const len = o.items.length + o.more;
          return [`${n} has ${len} item${len === 1 ? "" : "s"}${len ? ` (indexes 0 to ${len - 1})` : ""}`];
        });
        const facts = [...ints, ...seqs];
        if (facts.length) extra = ` At that moment ${facts.join(", ")}.`;
      }
    }
    else if (err.type === "RecursionError") concept = "recursion";
    return {
      text: `Python stopped at line ${err.line} with ${err.type}: ${err.msg}.${extra} Step to that moment and look at the values on that line: which one is not what you expected?`,
      step: at,
      concept,
    };
  }
  const trail = lastPrintTrail(trace);
  if (!trail) {
    return {
      text: "The program finished without an error and printed nothing. If it should print something, which line was meant to do it, and did that line run? Step through and watch the highlighted line.",
      step: null,
      concept: null,
    };
  }
  const goal = expected.trim() ? ` You expected: “${expected.trim()}”.` : "";
  const shown = trail.printed.length > 80 ? `${trail.printed.slice(0, 79)}…` : trail.printed;
  const calls = trail.returns.map((r) => `${r.func} returned ${r.value} (step #${r.step + 1})`);
  const silent = trail.returns.find((r) => r.value === "None" && r.printedInside);
  return {
    text:
      `The program finished. Line ${trail.line} printed “${shown}”.${goal}` +
      (calls.length ? ` ${trail.onLine ? "On the way there" : "Before that"}, ${calls.join(", then ")}. Which of those values is the first one you did not expect? Step to it and walk backwards.` : " Step back from the end and check each value that line uses."),
    step: trail.returns[0]?.step ?? null,
    concept: silent ? "return-vs-print" : null,
  };
}
