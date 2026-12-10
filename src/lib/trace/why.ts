/**
 * "Why does this have this value?"
 *
 * Given a place in memory at some step (a variable, a list cell, an attribute),
 * walk the recorded run backwards: find the step that last wrote it, then the
 * values that step read (from Python's parser, see line_info in tracer.py), and
 * where those came from, through function returns and parameters, until the
 * values were created. Everything comes from the recorded run; nothing is guessed.
 */
import { formatValue, type Concept } from "./analysis";
import type { AccessPath, HeapObject, LineInfo, Step, Trace, Value } from "./types";

export type Loc =
  | { kind: "var"; frame: string; name: string } // frame: a frame id, or "g" for globals
  | { kind: "cell"; obj: string; key: string }; // key: "i:3", "a:next" or "k:<key as JSON>"

export type LinkKind = "set" | "created" | "param" | "return" | "no-return" | "start" | "alias" | "previous" | "changed";

export interface WhyLink {
  id: string;
  /** Step index to jump to (a line about to run). */
  step: number;
  line: number;
  code: string;
  label: string;
  value: string;
  kind: LinkKind;
  text: string;
  note?: string;
  children: WhyLink[];
}

export interface WhyChain {
  root: WhyLink;
  concept: Concept | null;
  /** Parent step → child step, for drawing the thread on the timeline. */
  edges: [number, number][];
}

const MAX_DEPTH = 6;
const MAX_LINKS = 16;
const MAX_CHILDREN = 3;
const MAX_CHANGES = 4;

const vkey = (v: Value | undefined) => (v === undefined ? "∅" : JSON.stringify(v));
export const locKey = (l: Loc) => (l.kind === "var" ? `v:${l.frame}:${l.name}` : `c:${l.obj}:${l.key}`);
const show = (v: Value | undefined, heap: Record<string, HeapObject>) => (v === undefined ? "nothing" : formatValue(v, heap, 1));

function cellValue(o: HeapObject, key: string): Value | undefined {
  const [kind, rest] = [key.slice(0, 1), key.slice(2)];
  if (kind === "i" && (o.k === "list" || o.k === "tuple" || o.k === "set")) return o.items[Number(rest)];
  if (kind === "a" && o.k === "obj") return o.attrs.find(([k]) => k === rest)?.[1];
  if (kind === "k" && o.k === "dict") return o.entries.find(([k]) => JSON.stringify(k) === rest)?.[1];
  return undefined;
}

/** present=false: this step cannot tell (the frame or object is not visible). */
export function valueAt(step: Step, loc: Loc): { present: boolean; value?: Value } {
  if (loc.kind === "var") {
    if (loc.frame === "g") return { present: true, value: step.globals.find(([n]) => n === loc.name)?.[1] };
    const f = step.stack.find((fr) => fr.id === loc.frame);
    return f ? { present: true, value: f.vars.find(([n]) => n === loc.name)?.[1] } : { present: false };
  }
  const o = step.heap[loc.obj];
  return o ? { present: true, value: cellValue(o, loc.key) } : { present: false };
}

interface Write {
  /** The change happened while step t ran. */
  t: number;
  kind: "changed" | "created" | "param" | "start";
}

function findWrite(trace: Trace, at: number, loc: Loc): Write {
  const steps = trace.steps;
  const now = vkey(valueAt(steps[at], loc).value);
  let firstKnown = at;
  for (let t = at - 1; t >= 0; t--) {
    const r = valueAt(steps[t], loc);
    if (!r.present) {
      // The function's frame did not exist yet: the variable arrived as a parameter.
      if (loc.kind === "var" && loc.frame !== "g") return { t: firstKnown, kind: "param" };
      continue;
    }
    if (vkey(r.value) !== now) return { t, kind: r.value === undefined ? "created" : "changed" };
    firstKnown = t;
  }
  // An object that did not exist before firstKnown was created by the step just before.
  if (loc.kind === "cell" && firstKnown > 0) return { t: firstKnown - 1, kind: "created" };
  return { t: firstKnown, kind: "start" };
}

const innermost = (s: Step) => s.stack[s.stack.length - 1];

/** The line (in the right frame) that was running when the write at step t happened. */
function writerLine(trace: Trace, w: Write, loc: Loc): number {
  const steps = trace.steps;
  if (w.kind === "param") {
    const d = steps[w.t].depth - 1;
    for (let s = w.t - 1; s >= 0; s--) if (steps[s].event === "line" && steps[s].depth === d) return s;
    return Math.max(0, w.t - 1);
  }
  const match =
    loc.kind === "var"
      ? (s: Step) => (loc.frame === "g" ? s.depth === 0 : innermost(s)?.id === loc.frame)
      : (s: Step) => s.depth === (steps[w.t + 1]?.depth ?? steps[w.t].depth);
  for (let s = w.t; s >= 0; s--) if (steps[s].event === "line" && match(steps[s])) return s;
  return w.t;
}

// ---------------------------------------------------------------------------
// Following access paths like cur.next or items[mid] at a given step.

function pathLabel(p: AccessPath): string {
  return (
    p.n +
    p.ops
      .map((op) => ("a" in op ? `.${op.a}` : "i" in op ? `[${op.i}]` : "k" in op ? `["${op.k}"]` : "v" in op ? `[${op.v}]` : "[…]"))
      .join("")
  );
}

function lookup(step: Step, name: string): { loc: Loc; value: Value } | null {
  const f = innermost(step);
  const local = f?.vars.find(([n]) => n === name);
  if (f && local) return { loc: { kind: "var", frame: f.id, name }, value: local[1] };
  const g = step.globals.find(([n]) => n === name);
  return g ? { loc: { kind: "var", frame: "g", name }, value: g[1] } : null;
}

interface Resolved {
  loc: Loc;
  label: string;
  value: Value | undefined;
}

/** Follow a path as far as the recorded memory allows. */
function resolve(step: Step, p: AccessPath): Resolved | null {
  const start = lookup(step, p.n);
  if (!start) return null;
  let loc = start.loc;
  let value: Value | undefined = start.value;
  for (const op of p.ops) {
    if (!value || value.t !== "ref") break;
    const o = step.heap[value.id];
    if (!o) break;
    let key: string | null = null;
    if ("a" in op && o.k === "obj") key = `a:${op.a}`;
    else if (("i" in op || "v" in op) && (o.k === "list" || o.k === "tuple")) {
      let idx: number | null = null;
      if ("i" in op) idx = op.i;
      else {
        const iv = lookup(step, op.v)?.value;
        if (iv?.t === "num" && /^-?\d+$/.test(iv.v)) idx = Number(iv.v);
      }
      if (idx === null) break;
      if (idx < 0) idx += o.items.length + o.more;
      key = `i:${idx}`;
    } else if (o.k === "dict" && ("k" in op || "v" in op)) {
      const kv: Value | undefined = "k" in op ? { t: "str", v: op.k } : lookup(step, op.v)?.value;
      const hit = kv && o.entries.find(([k]) => JSON.stringify(k) === JSON.stringify(kv));
      if (hit) key = `k:${JSON.stringify(hit[0])}`;
    }
    if (!key) break;
    loc = { kind: "cell", obj: value.id, key };
    value = cellValue(o, key);
  }
  return { loc, label: pathLabel(p), value };
}

/** Functions, classes and modules are code, not data: a chain never explains them. */
function isCode(v: Value | undefined, heap: Record<string, HeapObject>): boolean {
  if (v?.t !== "ref") return false;
  const o = heap[v.id];
  return !!o && (o.k === "func" || o.k === "class" || (o.k === "other" && o.type === "module"));
}

/** Every short path from the names in scope to an object: board[0], board[1], board[2]. */
function aliasesOf(step: Step, obj: string): { label: string; loc: Loc }[] {
  const out: { label: string; loc: Loc }[] = [];
  const f = innermost(step);
  const roots: { label: string; loc: Loc; value: Value }[] = [
    ...(f ? f.vars.map(([n, v]) => ({ label: n, loc: { kind: "var", frame: f.id, name: n } as Loc, value: v })) : []),
    ...step.globals.filter(([n]) => !f?.vars.some(([m]) => m === n)).map(([n, v]) => ({ label: n, loc: { kind: "var", frame: "g", name: n } as Loc, value: v })),
  ];
  const queue = roots.map((r) => ({ ...r, depth: 0 }));
  while (queue.length && out.length < 5) {
    const cur = queue.shift()!;
    if (cur.value.t !== "ref") continue;
    if (cur.value.id === obj) {
      out.push({ label: cur.label, loc: cur.loc });
      continue;
    }
    if (cur.depth >= 3) continue;
    const o = step.heap[cur.value.id];
    if (!o) continue;
    const id = cur.value.id;
    if (o.k === "list" || o.k === "tuple")
      o.items.forEach((v, i) => queue.push({ label: `${cur.label}[${i}]`, loc: { kind: "cell", obj: id, key: `i:${i}` }, value: v, depth: cur.depth + 1 }));
    else if (o.k === "obj")
      o.attrs.forEach(([k, v]) => queue.push({ label: `${cur.label}.${k}`, loc: { kind: "cell", obj: id, key: `a:${k}` }, value: v, depth: cur.depth + 1 }));
    else if (o.k === "dict")
      o.entries.forEach(([k, v]) => queue.push({ label: `${cur.label}[${formatValue(k, step.heap, 0)}]`, loc: { kind: "cell", obj: id, key: `k:${JSON.stringify(k)}` }, value: v, depth: cur.depth + 1 }));
  }
  return out;
}

const KIND_NAME: Record<string, string> = { list: "list", tuple: "tuple", set: "set", dict: "dictionary", obj: "object" };
const kindName = (o: HeapObject | undefined) => (o?.k === "obj" ? o.cls : (KIND_NAME[o?.k ?? ""] ?? "object"));

const isContainer = (o: HeapObject | undefined) => !!o && (o.k === "list" || o.k === "set" || o.k === "dict" || o.k === "obj");

interface Change {
  /** Step of the line that made the change. */
  step: number;
  line: number;
  through: string | null;
  before: string;
  after: string;
  /** How many changes this groups (consecutive changes by the same line). */
  times: number;
}

/** Every in-place change to an object between two steps, grouped by the line that made it. */
function objectChanges(trace: Trace, id: string, from: number, to: number): Change[] {
  const steps = trace.steps;
  const out: Change[] = [];
  let prev = JSON.stringify(steps[from]?.heap[id] ?? null);
  for (let k = from; k < to; k++) {
    const next = JSON.stringify(steps[k + 1].heap[id] ?? null);
    if (next === prev || !steps[k].heap[id] || !steps[k + 1].heap[id]) {
      prev = next;
      continue;
    }
    let ls = k;
    while (ls > 0 && steps[ls].event !== "line") ls--;
    const s = steps[ls];
    const writes = trace.lines?.[String(s.line)]?.w ?? [];
    let through: string | null = null;
    for (const p of writes) {
      for (let j = p.ops.length; j >= 0 && !through; j--) {
        const r = resolve(s, { n: p.n, ops: p.ops.slice(0, j) });
        if (r?.value?.t === "ref" && r.value.id === id) through = pathLabel({ n: p.n, ops: p.ops.slice(0, j) });
      }
      if (through) break;
    }
    const before = show({ t: "ref", id }, steps[k].heap);
    const after = show({ t: "ref", id }, steps[k + 1].heap);
    const last = out[out.length - 1];
    if (last && last.line === s.line && last.through === through) {
      last.after = after;
      last.times++;
    } else out.push({ step: ls, line: s.line, through, before, after, times: 1 });
    prev = next;
  }
  return out;
}

function joinAnd(xs: string[]): string {
  return xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

/** A readable name for a place in memory at a step, e.g. board[0][0]. */
export function labelFor(step: Step, loc: Loc): string {
  if (loc.kind === "var") return loc.name;
  const holders = aliasesOf(step, loc.obj);
  const base = holders[0]?.label ?? "this object";
  const [k, rest] = [loc.key.slice(0, 1), loc.key.slice(2)];
  if (k === "i") return `${base}[${rest}]`;
  if (k === "a") return `${base}.${rest}`;
  try {
    return `${base}[${formatValue(JSON.parse(rest) as Value, step.heap, 0)}]`;
  } catch {
    return base;
  }
}

// ---------------------------------------------------------------------------

export function why(trace: Trace, source: string, at: number, loc: Loc, label = labelFor(trace.steps[at], loc)): WhyChain {
  const steps = trace.steps;
  const lines = source.split("\n");
  const codeAt = (line: number) => (lines[line - 1] ?? "").trim();
  const info = (line: number): LineInfo | undefined => trace.lines?.[String(line)];
  const seen = new Set<string>();
  const edges: [number, number][] = [];
  let count = 0;
  let aliasing = false;
  let noReturn = false;
  let recursiveParam = false;
  let changedWhileLooping = false;
  const indent = (line: number) => (lines[line - 1] ?? "").search(/\S/);

  /** Is this line inside the body of a for loop that walks over the given object? */
  function insideLoopOver(line: number, at: number, obj: string): boolean {
    for (const [key, li] of Object.entries(trace.lines ?? {})) {
      const fl = Number(key);
      if (li.k !== "for" || fl >= line || indent(line) <= indent(fl)) continue;
      let inBody = true;
      for (let l = fl + 1; l < line; l++) if ((lines[l - 1] ?? "").trim() && indent(l) <= indent(fl)) inBody = false;
      if (inBody && li.r.some((p) => { const r = resolve(steps[at], p); return r?.value?.t === "ref" && r.value.id === obj; })) return true;
    }
    return false;
  }

  const link = (partial: Omit<WhyLink, "id" | "children" | "code"> & { children?: WhyLink[] }): WhyLink => ({
    id: `${partial.kind}-${partial.step}-${partial.label}-${count++}`,
    code: codeAt(partial.line),
    children: [],
    ...partial,
  });

  const guardFor = (at: number, loc: Loc) => `${locKey(loc)}@${writerLine(trace, findWrite(trace, at, loc), loc)}`;

  /**
   * Explain several causes of one step. All of them are claimed before any is
   * explored, so a direct cause is never hidden because a deeper branch reached it first.
   */
  function causes(at: number, items: Resolved[], depth: number, from: number): WhyLink[] {
    const fresh = items
      .map((r) => ({ r, guard: guardFor(at, r.loc) }))
      .filter((c, i, all) => !seen.has(c.guard) && all.findIndex((d) => d.guard === c.guard) === i)
      .slice(0, MAX_CHILDREN);
    fresh.forEach((c) => seen.add(c.guard));
    const out: WhyLink[] = [];
    for (const c of fresh) {
      if (count >= MAX_LINKS) break;
      const child = explain(at, c.r.loc, c.r.label, depth);
      out.push(child);
      edges.push([from, child.step]);
    }
    return out;
  }

  /** What a function handed back to its caller, and why. */
  function returnLink(r: number, depth: number): WhyLink {
    const rs = steps[r];
    const fr = innermost(rs);
    const retText = show(fr?.ret, rs.heap);
    if (info(rs.line)?.k === "return") {
      const node = link({ step: r, line: rs.line, label: `${rs.func}(…)`, value: retText, kind: "return", text: `${rs.func} returned ${retText} from line ${rs.line}.` });
      if (count < MAX_LINKS && depth + 1 < MAX_DEPTH) {
        const reads = (info(rs.line)?.r ?? []).map((p) => resolve(rs, p)).filter((x): x is Resolved => !!x && !isCode(x.value, rs.heap));
        node.children.push(...causes(r, reads, depth + 2, r));
      }
      return node;
    }
    noReturn = true;
    return link({
      step: r,
      line: rs.line,
      label: `${rs.func}(…)`,
      value: retText,
      kind: "no-return",
      text: `${rs.func} reached its last line (${rs.line}) without a return statement, so it gave back None.`,
    });
  }

  /** Returns from functions called directly by the line at step ws, before step end. */
  const returnsOf = (ws: number, end: number) => {
    const out: number[] = [];
    // __init__ always returns None; calling a class hands back the new object, so constructors are not returns.
    for (let r = ws + 1; r <= end; r++) if (steps[r].event === "return" && steps[r].depth === steps[ws].depth + 1 && steps[r].func !== "__init__") out.push(r);
    return out;
  };

  function explain(at: number, loc: Loc, label: string, depth: number): WhyLink {
    const atStep = steps[at];
    const value = valueAt(atStep, loc).value;
    const valueText = show(value, atStep.heap);
    const w = findWrite(trace, at, loc);
    const ws = writerLine(trace, w, loc);
    const wStep = steps[ws];
    const L = wStep.line;
    seen.add(`${locKey(loc)}@${ws}`);
    const deeper = depth < MAX_DEPTH && count < MAX_LINKS;

    if (w.kind === "start") {
      return link({ step: 0, line: steps[0].line, label, value: valueText, kind: "start", text: `${label} has held ${valueText} since the program started.` });
    }

    if (w.kind === "param") {
      const callee = steps[w.t].func;
      const defLine = steps[w.t].line;
      const reads = (info(L)?.r ?? []).map((p) => resolve(wStep, p)).filter((r): r is Resolved => !!r && !isCode(r.value, wStep.heap));
      const same = reads.filter((r) => vkey(r.value) === vkey(value));
      // Nothing on the calling line holds this value and the parameter has a default: the call left it out.
      const usedDefault = loc.kind === "var" && !same.length && value?.t !== "ref" && (info(defLine)?.d ?? []).includes(loc.name);
      const node = link({
        step: ws,
        line: L,
        label,
        value: valueText,
        kind: "param",
        text: usedDefault
          ? `The call to ${callee} on line ${L} did not pass ${label}, so it took its default, ${valueText}, from line ${defLine}.`
          : `${label} came in as ${valueText} when ${callee} was called on line ${L}.`,
      });
      if (wStep.func === callee) recursiveParam = true;
      if (deeper && !usedDefault) {
        // f(g(x)): the argument is what g handed back.
        const from = returnsOf(ws, w.t).filter((r) => vkey(innermost(steps[r])?.ret) === vkey(value));
        if (!same.length && from.length) {
          const r = from[from.length - 1];
          node.children.push(returnLink(r, depth));
          edges.push([ws, r]);
        } else node.children.push(...causes(ws, same.length ? same : reads, depth + 1, ws));
      }
      return node;
    }

    // Changed or created by the line at ws.
    const li = info(L);
    const verb = w.kind === "created" && loc.kind === "var" ? "created" : li?.k === "aug" ? "changed" : "set";
    // A name for a list or object: say what it held then; later in-place changes are listed below.
    const obj = value?.t === "ref" && isContainer(atStep.heap[value.id]) ? value.id : null;
    const objKind = obj ? kindName(atStep.heap[obj]) : "";
    const then = obj ? show(value, steps[Math.min(w.t + 1, at)].heap) : valueText;
    let text =
      li?.k === "for"
        ? `The for loop on line ${L} set ${label} to ${then}.`
        : obj && !wStep.heap[obj]
          ? `Line ${L} ${verb === "created" ? "created" : "set"} ${label} as a new ${objKind}: ${then}.`
          : obj
            ? `Line ${L} pointed ${label} at a ${objKind} that already existed. It held ${then} then.`
            : `Line ${L} ${verb} ${label}${verb === "created" ? " as" : " to"} ${valueText}.`;
    let note: string | undefined;
    const children: WhyLink[] = [];

    if (obj && loc.kind === "var") {
      const holders = aliasesOf(atStep, obj);
      if (holders.length >= 2 && holders.some((h) => h.label === label)) {
        aliasing = true;
        const others = holders.filter((h) => h.label !== label).map((h) => h.label);
        note = `${label} and ${joinAnd(others)} are the same ${objKind} in memory, so a change through one shows up in the other${others.length > 1 ? "s" : ""}.`;
      }
    }

    if (loc.kind === "cell") {
      // Did the line write this exact place under another name, or change its container in place?
      const targets = (li?.w ?? []).map((p) => resolve(wStep, p)).filter((r): r is Resolved => !!r);
      const exact = targets.find((r) => locKey(r.loc) === locKey(loc));
      const container = targets.find((r) => r.value?.t === "ref" && r.value.id === loc.obj);
      if (exact && exact.label !== label) text = `Line ${L} set ${exact.label} to ${valueText}, which is the same place as ${label}.`;
      else if (!exact && container) text = `Line ${L} changed ${container.label} in place, so ${label} became ${valueText}.`;

      const holders = aliasesOf(wStep, loc.obj);
      if (holders.length >= 2) {
        aliasing = true;
        const kind = kindName(wStep.heap[loc.obj]);
        note =
          holders.length === 2
            ? `${holders[0].label} and ${holders[1].label} are the same ${kind} in memory, so a change through one shows up in the other.`
            : `${joinAnd(holders.map((h) => h.label))} are all one ${kind} in memory, so a change through one shows up in every one.`;
        const second = holders[1];
        if (count < MAX_LINKS) {
          const aw = findWrite(trace, ws, second.loc);
          const as = writerLine(trace, aw, second.loc);
          const al = steps[as].line;
          children.push(
            link({ step: as, line: al, label: second.label, value: "", kind: "alias", text: `${second.label} has pointed at that same ${kind} since line ${al}.` }),
          );
          edges.push([ws, as]);
        }
      }
    }

    // Values handed back by functions called on this line.
    const rets = returnsOf(ws, w.t);
    if (deeper) {
      for (const r of rets.slice(-2)) {
        children.push(returnLink(r, depth));
        edges.push([ws, r]);
      }

      // Values the line read, when no function call explains it.
      if (!rets.length) {
        // In a, b = x, y only the matching side counts.
        const pair = li?.p?.find(([t]) => {
          if (loc.kind === "var") return t.n === loc.name && !t.ops.length;
          const r = t.ops.length ? resolve(wStep, t) : null;
          return !!r && locKey(r.loc) === locKey(loc);
        });
        const reads = (pair ? pair[1] : (li?.r ?? []))
          .map((p) => resolve(wStep, p))
          .filter((r): r is Resolved => !!r && !isCode(r.value, wStep.heap))
          // When a list changed in place, the list itself is what we are explaining, not a cause.
          .filter((r) => !(loc.kind === "cell" && r.value?.t === "ref" && r.value.id === loc.obj));
        const self = reads.find((r) => locKey(r.loc) === locKey(loc));
        if (self) {
          // x += 1 reads x itself: say what it was, without walking every earlier iteration.
          const before = show(self.value, wStep.heap);
          children.push(link({ step: ws, line: L, label: self.label, value: before, kind: "previous", text: `Just before, ${self.label} was ${before}.` }));
        }
        children.push(...causes(ws, reads.filter((r) => r !== self && locKey(r.loc) !== locKey(loc)), depth + 1, ws));
      }
    }

    // Then every in-place change to that list or object, up to the moment asked about.
    if (obj && loc.kind === "var" && count < MAX_LINKS) {
      const changes = objectChanges(trace, obj, w.t + 1, at);
      const shown = changes.slice(-MAX_CHANGES);
      if (changes.length > shown.length) {
        const first = changes[0];
        children.push(
          link({ step: first.step, line: first.line, label, value: "", kind: "previous", text: `${changes.length - shown.length} earlier change${changes.length - shown.length > 1 ? "s" : ""} to this ${objKind} are not shown.` }),
        );
      }
      for (const c of shown) {
        const via = c.through ? ` through ${c.through}` : "";
        const aliasNote =
          c.through && c.through.split(/[.[]/)[0] !== label.split(/[.[]/)[0]
            ? `${c.through} and ${label} are the same ${objKind} in memory, so changing one changed the other.`
            : undefined;
        if (aliasNote) aliasing = true;
        if (insideLoopOver(c.line, c.step, obj)) changedWhileLooping = true;
        children.push(
          link({
            step: c.step,
            line: c.line,
            label,
            value: c.after,
            kind: "changed",
            text: c.times > 1 ? `Line ${c.line} changed it ${c.times} times${via}, from ${c.before} to ${c.after}.` : `Line ${c.line} changed it${via}: ${c.before} became ${c.after}.`,
            note: aliasNote,
          }),
        );
        edges.push([ws, c.step]);
      }
    }

    return link({ step: ws, line: L, label, value: valueText, kind: w.kind === "created" ? "created" : "set", text, note, children });
  }

  const root = explain(at, loc, label, 0);
  const rootValue = valueAt(steps[at], loc).value;
  const concept: Concept | null = aliasing
    ? "aliasing"
    : noReturn
      ? "return-vs-print"
      : recursiveParam
        ? "recursion"
        : rootValue?.t === "none"
          ? "none-handling"
          : changedWhileLooping
            ? "mutation"
            : "state";
  return { root, concept, edges };
}

/** The chain as plain text, for asking the tutor to put it in words. */
export function chainText(chain: WhyChain): string {
  const out: string[] = [];
  const walk = (l: WhyLink, depth: number) => {
    out.push(`${"  ".repeat(depth)}- step #${l.step + 1}, line ${l.line} \`${l.code}\`: ${l.text}${l.note ? ` ${l.note}` : ""}`);
    l.children.forEach((c) => walk(c, depth + 1));
  };
  walk(chain.root, 0);
  return out.join("\n");
}
