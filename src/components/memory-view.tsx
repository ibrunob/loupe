"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { formatValue } from "@/lib/trace/analysis";
import type { HeapObject, Step, Value } from "@/lib/trace/types";
import { locKey, type Loc } from "@/lib/trace/why";

type Heap = Record<string, HeapObject>;

const isInline = (o: HeapObject | undefined) => !o || o.k === "func" || o.k === "class";

function children(o: HeapObject): Value[] {
  switch (o.k) {
    case "list":
    case "tuple":
    case "set":
      return o.items;
    case "dict":
      return o.entries.flatMap(([k, v]) => [k, v]);
    case "obj":
      return o.attrs.map(([, v]) => v);
    default:
      return [];
  }
}

/**
 * Rows of heap objects: each root starts a row, an object's first unseen child
 * sits to its right (so linked lists read left to right), other children start new rows.
 */
function layoutHeap(step: Step): string[][] {
  const heap = step.heap;
  const placed = new Set<string>();
  const rows: string[][] = [];
  const place = (id: string, row: string[]) => {
    if (placed.has(id) || isInline(heap[id])) return;
    placed.add(id);
    row.push(id);
    let first = true;
    for (const v of children(heap[id])) {
      if (v.t !== "ref" || placed.has(v.id) || isInline(heap[v.id])) continue;
      if (first) {
        first = false;
        place(v.id, row);
      } else {
        const r: string[] = [];
        rows.push(r);
        place(v.id, r);
      }
    }
  };
  const roots = [...step.globals, ...step.stack.flatMap((f) => [...f.vars, ...(f.ret ? [["", f.ret] as [string, Value]] : [])])];
  for (const [, v] of roots) {
    if (v.t !== "ref" || placed.has(v.id) || isInline(heap[v.id])) continue;
    const r: string[] = [];
    rows.push(r);
    place(v.id, r);
  }
  return rows.filter((r) => r.length);
}

// ---------------------------------------------------------------------------

interface Ctx {
  heap: Heap;
  changed: Set<string>;
  stepIndex: number;
  focus: string | null;
  /** When set, every value is a button that asks why it has that value. */
  onWhy?: (loc: Loc) => void;
  /** locKey of the value being explained. */
  picked: string | null;
}

/** Functions and classes are code, not data, so there is nothing to trace. */
const traceable = (v: Value, heap: Heap) => !(v.t === "ref" && isInline(heap[v.id]));
const WHY_HOVER = "cursor-help hover:bg-lens-wash focus-visible:bg-lens-wash";
const WHY_PICKED = "bg-lens-soft! outline-2 -outline-offset-2 outline-lens-deep";

function Prim({ v }: { v: Exclude<Value, { t: "ref" }> }) {
  switch (v.t) {
    case "none":
      return <span className="italic text-graphite">None</span>;
    case "bool":
      return <span className="text-[#6b2fb3]">{v.v ? "True" : "False"}</span>;
    case "num":
      return <span className="text-[#a3470f]">{v.v}</span>;
    case "str":
      return <span className="text-[#1d6b45] whitespace-pre">&apos;{v.v}&apos;</span>;
  }
}

function Val({ v, src, ctx, down = false }: { v: Value; src: string; ctx: Ctx; down?: boolean }) {
  if (v.t !== "ref") return <Prim v={v} />;
  const o = ctx.heap[v.id];
  if (v.cut || !o) return <span className="text-graphite">…</span>;
  if (o.k === "func") return <span className="text-graphite">function {o.name}</span>;
  if (o.k === "class") return <span className="text-graphite">class {o.name}</span>;
  return (
    <span
      data-src={src}
      data-target={v.id}
      data-hot={ctx.changed.has(src) ? "1" : undefined}
      data-down={down ? "1" : undefined}
      className="inline-block size-2.5 rounded-full bg-ink align-middle ring-2 ring-plate"
      aria-label="points to an object"
    />
  );
}

function Row({ name, v, src, ctx, accent, loc, what }: { name: ReactNode; v: Value; src: string; ctx: Ctx; accent?: string; loc?: Loc; what?: string }) {
  const hot = ctx.changed.has(src);
  const ask = ctx.onWhy && loc && traceable(v, ctx.heap) ? ctx.onWhy : null;
  const picked = !!loc && ctx.picked === locKey(loc);
  const className = `grid w-full grid-cols-[minmax(3.5rem,auto)_1fr] items-center gap-3 border-t border-rule-soft px-2.5 py-1 text-left first:border-t-0 ${hot ? "animate-flash" : ""} ${accent ?? ""} ${ask ? WHY_HOVER : ""} ${picked ? WHY_PICKED : ""}`;
  const body = (
    <>
      <span className="code truncate text-[13px] text-ink-2">{name}</span>
      <span className="code min-w-0 truncate text-right text-[13px]">
        <Val v={v} src={src} ctx={ctx} />
      </span>
    </>
  );
  if (!ask || !loc) return <div className={className}>{body}</div>;
  return (
    <button
      type="button"
      onClick={() => ask(loc)}
      aria-pressed={picked}
      aria-label={`Why is ${what ?? "this"} ${formatValue(v, ctx.heap, 1)}?`}
      title="Why does it have this value?"
      className={className}
    >
      {body}
    </button>
  );
}

function FrameBox({
  title,
  meta,
  vars,
  scope,
  active,
  ret,
  ctx,
}: {
  title: string;
  meta?: string;
  vars: [string, Value][];
  scope: string;
  active: boolean;
  ret?: Value;
  ctx: Ctx;
}) {
  const shown = vars;
  return (
    <section
      data-active-frame={active ? "" : undefined}
      className={`rounded-md border bg-plate ${active ? "border-ink shadow-[3px_3px_0_0_var(--color-lens)]" : "border-rule opacity-80"}`}
      aria-label={`${title} frame`}
    >
      <header className="flex items-baseline justify-between gap-2 border-b border-rule-soft px-2.5 py-1.5">
        <span className="code text-[13px] font-semibold">{title}</span>
        {meta && <span className="etch normal-case tracking-normal">{meta}</span>}
      </header>
      {shown.length === 0 && !ret && <p className="px-2.5 py-1.5 text-xs text-graphite">No variables yet</p>}
      {shown.map(([n, v]) => (
        <Row
          key={n}
          name={n}
          v={v}
          src={`${scope}:${n}`}
          ctx={ctx}
          accent={ctx.focus === n && active ? "ring-2 ring-inset ring-[#1b4fb8]" : ""}
          loc={{ kind: "var", frame: scope, name: n }}
          what={n}
        />
      ))}
      {ret && (
        <Row
          name={<span className="text-lens-deep">returns</span>}
          v={ret}
          src={`${scope}:↩`}
          ctx={{ ...ctx, changed: new Set([...ctx.changed, `${scope}:↩`]) }}
          accent="bg-lens-wash"
        />
      )}
    </section>
  );
}

function Cells({ items, more, id, ctx, kind }: { items: Value[]; more: number; id: string; ctx: Ctx; kind: string }) {
  return (
    <div className="flex">
      {items.length === 0 && <div className="code px-3 py-1.5 text-[13px] text-graphite">empty</div>}
      {items.map((v, i) => {
        const src = `h:${id}:${i}`;
        const hot = ctx.changed.has(src);
        const loc: Loc = { kind: "cell", obj: id, key: `i:${i}` };
        const ask = ctx.onWhy && kind !== "set" && traceable(v, ctx.heap) ? ctx.onWhy : null;
        const picked = ctx.picked === locKey(loc);
        const className = `flex min-w-9 flex-col items-center border-l border-rule-soft first:border-l-0 ${hot ? "animate-flash" : ""} ${ask ? WHY_HOVER : ""} ${picked ? WHY_PICKED : ""}`;
        const body = (
          <>
            <span className="code max-w-40 truncate px-2 pt-1 text-[13px]">
              <Val v={v} src={src} ctx={ctx} down />
            </span>
            {kind !== "set" && <span className="code px-2 pb-0.5 text-[10px] text-graphite">{i}</span>}
          </>
        );
        return ask ? (
          <button
            type="button"
            key={hot ? `${i}@${ctx.stepIndex}` : i}
            data-cell
            onClick={() => ask(loc)}
            aria-pressed={picked}
            aria-label={`Why is item ${i} ${formatValue(v, ctx.heap, 1)}?`}
            title="Why does it have this value?"
            className={className}
          >
            {body}
          </button>
        ) : (
          <div key={hot ? `${i}@${ctx.stepIndex}` : i} data-cell className={className}>
            {body}
          </div>
        );
      })}
      {more > 0 && <div className="code self-center px-2 text-[11px] text-graphite">+{more}</div>}
    </div>
  );
}

function ObjectBox({ id, ctx }: { id: string; ctx: Ctx }) {
  const o = ctx.heap[id];
  const isNew = ctx.changed.has(`h:${id}`);
  const label = o.k === "obj" ? o.cls : o.k === "other" ? o.type : o.k;
  return (
    <div data-obj={id} className={`shrink-0 ${isNew ? "animate-rise" : ""}`}>
      <div className="etch mb-0.5 normal-case tracking-normal">{label}</div>
      <div className={`rounded-md border bg-plate ${isNew ? "border-lens" : "border-rule"}`}>
        {(o.k === "list" || o.k === "tuple" || o.k === "set") && <Cells items={o.items} more={o.more} id={id} ctx={ctx} kind={o.k} />}
        {o.k === "dict" && (
          <div className="min-w-32">
            {o.entries.length === 0 && <div className="code px-3 py-1.5 text-[13px] text-graphite">empty</div>}
            {o.entries.map(([k, v], i) => (
              <Row
                key={i}
                name={<Val v={k} src={`h:${id}:k${i}`} ctx={ctx} />}
                v={v}
                src={`h:${id}:${JSON.stringify(k)}`}
                ctx={ctx}
                loc={{ kind: "cell", obj: id, key: `k:${JSON.stringify(k)}` }}
                what={`the value for ${formatValue(k, ctx.heap, 0)}`}
              />
            ))}
            {o.more > 0 && <div className="code px-2.5 py-1 text-[11px] text-graphite">+{o.more} more</div>}
          </div>
        )}
        {o.k === "obj" && (
          <div className="min-w-32">
            {o.attrs.length === 0 && <div className="code px-3 py-1.5 text-[13px] text-graphite">no attributes</div>}
            {o.attrs.map(([k, v]) => (
              <Row key={k} name={k} v={v} src={`h:${id}:${k}`} ctx={ctx} loc={{ kind: "cell", obj: id, key: `a:${k}` }} what={`.${k}`} />
            ))}
          </div>
        )}
        {o.k === "other" && <div className="code max-w-64 truncate px-3 py-1.5 text-[13px]">{o.repr}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

interface Arrow {
  d: string;
  hot: boolean;
  key: string;
}

function useArrows(wrapRef: React.RefObject<HTMLDivElement | null>, deps: unknown[]) {
  const [arrows, setArrows] = useState<Arrow[]>([]);
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const measure = () => {
      const base = wrap.getBoundingClientRect();
      const out: Arrow[] = [];
      wrap.querySelectorAll<HTMLElement>("[data-src]").forEach((el) => {
        const target = wrap.querySelector<HTMLElement>(`[data-obj="${el.dataset.target}"]`);
        if (!target) return;
        const a = el.getBoundingClientRect();
        const b = target.getBoundingClientRect();
        const x1 = a.left + a.width / 2 - base.left;
        const y1 = a.top + a.height / 2 - base.top;
        const x2 = b.left - base.left - 1;
        const y2 = b.top - base.top + 26;
        let d: string;
        if (el.dataset.down) {
          // From a list cell: drop out of the bottom of the cell so the arrow does not cross its neighbours.
          const cell = el.closest("[data-cell]")?.getBoundingClientRect();
          const drop = Math.max(y2, (cell ? cell.bottom - base.top : y1) + 22);
          d = `M${x1},${y1 + 4} C${x1},${drop} ${x2 - 48},${drop} ${x2},${y2}`;
        } else if (x2 > x1 + 12) {
          const dx = Math.max(24, (x2 - x1) * 0.45);
          d = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
        } else {
          // Pointing back to the left (or straight down): swing out below and come in from the left.
          const dip = Math.max(y1, y2) + 28;
          d = `M${x1},${y1} C${x1 + 40},${dip} ${x2 - 60},${dip} ${x2},${y2}`;
        }
        out.push({ d, hot: el.dataset.hot === "1", key: el.dataset.src! });
      });
      setArrows(out);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return arrows;
}

export function MemoryView({
  step,
  stepIndex,
  changed,
  focus = null,
  hideDefs = false,
  onWhy,
  picked = null,
}: {
  step: Step;
  stepIndex: number;
  changed: Set<string>;
  focus?: string | null;
  onWhy?: (loc: Loc) => void;
  picked?: string | null;
  /** Leave classes and functions out of the global frame, to save room. */
  hideDefs?: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const ctx: Ctx = { heap: step.heap, changed, stepIndex, focus, onWhy, picked };
  const rows = layoutHeap(step);
  const arrows = useArrows(wrapRef, [step, changed]);

  // Keep the running frame in view when a deep stack pushes it below the fold.
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const scroller = wrap?.parentElement;
    const active = wrap?.querySelector<HTMLElement>("[data-active-frame]");
    if (!scroller || !active) return;
    const s = scroller.getBoundingClientRect();
    const a = active.getBoundingClientRect();
    if (a.bottom > s.bottom) scroller.scrollBy({ top: a.bottom - s.bottom + 16 });
    else if (a.top < s.top) scroller.scrollBy({ top: a.top - s.top - 16 });
  }, [stepIndex]);
  const frames = step.stack;
  const hidden = step.hidden;

  return (
    <div ref={wrapRef} className="relative grid min-h-full min-w-max grid-cols-[minmax(13rem,16rem)_auto] content-start gap-x-14 p-4">
      {onWhy && (
        <p className="col-span-2 mb-2 text-xs text-graphite">
          <span aria-hidden className="mr-1.5 inline-block size-2 rounded-full border-2 border-lens-deep align-middle" />
          Click any value to trace back why it has it.
        </p>
      )}
      <div className="flex flex-col gap-3">
        <div className="etch">Frames</div>
        <FrameBox
          title="global"
          vars={hideDefs ? step.globals.filter(([, v]) => !(v.t === "ref" && isInline(step.heap[v.id]))) : step.globals}
          scope="g"
          active={frames.length === 0}
          ctx={ctx}
        />
        {frames.map((f, i) => (
          <div key={f.id} className="contents">
            {hidden && i === hidden.after && (
              <div className="rounded-md border border-dashed border-rule px-2.5 py-2 text-xs text-graphite">
                … {hidden.count} more calls of <span className="code">{frames[i].func}</span>
              </div>
            )}
            <FrameBox
              title={f.func}
              meta={`line ${f.line}`}
              vars={f.vars}
              scope={f.id}
              active={i === frames.length - 1}
              ret={f.ret}
              ctx={ctx}
            />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-3">
        <div className="etch">Objects</div>
        {rows.length === 0 && <p className="max-w-56 text-sm text-graphite">Lists, dictionaries and objects you create appear here, with arrows from every name that points to them.</p>}
        {rows.map((r, i) => (
          <div key={i} className="flex items-start gap-12">
            {r.map((id) => (
              <ObjectBox key={id} id={id} ctx={ctx} />
            ))}
          </div>
        ))}
      </div>
      <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden>
        <defs>
          <marker id="tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L8,4 L0,8 z" fill="var(--color-ink-2)" />
          </marker>
          <marker id="tip-hot" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L8,4 L0,8 z" fill="var(--color-lens-deep)" />
          </marker>
        </defs>
        {arrows.map((a) => (
          <path
            key={a.key}
            d={a.d}
            fill="none"
            stroke={a.hot ? "var(--color-lens-deep)" : "var(--color-ink-2)"}
            strokeOpacity={a.hot ? 1 : 0.55}
            strokeWidth={a.hot ? 2 : 1.5}
            markerEnd={`url(#${a.hot ? "tip-hot" : "tip"})`}
          />
        ))}
      </svg>
    </div>
  );
}
