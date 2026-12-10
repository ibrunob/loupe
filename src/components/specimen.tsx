"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import demo from "@/lib/demo-trace.json";
import { changedKeys } from "@/lib/trace/analysis";
import type { Trace } from "@/lib/trace/types";
import { LensTimeline } from "./lens-timeline";
import { MemoryView } from "./memory-view";

const trace = demo.trace as unknown as Trace;
const lines = demo.code.trimEnd().split("\n");
const START = trace.steps.findIndex((s) => s.func === "reverse" && s.line === 9);

const reducedQuery = () => window.matchMedia("(prefers-reduced-motion: reduce)");
function useReducedMotion() {
  return useSyncExternalStore(
    (cb) => {
      const q = reducedQuery();
      q.addEventListener("change", cb);
      return () => q.removeEventListener("change", cb);
    },
    () => reducedQuery().matches,
    () => true,
  );
}

/** A real recorded run of a linked-list reversal, playing on a loop like a specimen under the lens. */
export function Specimen() {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(Math.max(0, START));
  const [held, setHeld] = useState(false);
  const playing = !reduced && !held;

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setIndex((i) => (i + 1 >= trace.steps.length ? Math.max(0, START) : i + 1)), 950);
    return () => clearInterval(t);
  }, [playing]);

  const step = trace.steps[index];
  const prev = trace.steps[index - 1];
  const changed = useMemo(() => changedKeys(prev, step), [prev, step]);
  const timeline = useMemo(() => trace.steps.map((s) => ({ depth: s.depth, line: s.line, func: s.func })), []);

  return (
    <figure
      className="overflow-hidden rounded-xl border border-ink bg-plate shadow-[8px_8px_0_0_var(--color-lens)]"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <div className="grid md:grid-cols-[auto_1fr]">
        <pre className="code overflow-x-auto border-b border-rule-soft py-3 text-[12px] leading-[1.6] md:border-b-0 md:border-r" aria-label="Program being traced">
          {lines.map((l, i) => (
            <div key={i} className={`border-l-[3px] pr-3 pl-2 ${step.line === i + 1 ? "border-lens bg-lens-wash" : prev?.line === i + 1 ? "border-[#b7c0cd] bg-[#eef1f5]" : "border-transparent"}`}>
              <span className="mr-3 inline-block w-4 text-right text-[#9aa3b2]">{i + 1}</span>
              {l || " "}
            </div>
          ))}
        </pre>
        <div className="h-80 overflow-auto bg-slide/40">
          <MemoryView step={step} stepIndex={index} changed={changed} hideDefs />
        </div>
      </div>
      <div className="border-t border-rule-soft px-2 pt-2">
        <LensTimeline steps={timeline} index={index} onChange={setIndex} errorAt={null} printedAt={[]} hintAt={null} />
      </div>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2 border-t border-rule-soft px-4 py-2.5 text-xs text-graphite">
        <span>
          A real run, step <span className="code text-ink">#{index + 1}</span> of {trace.steps.length}. Watch <span className="code text-ink">cur</span> walk off the end of the list.
        </span>
        <span>{playing ? "Hover to hold still" : "Drag the lens to scrub"}</span>
      </figcaption>
    </figure>
  );
}
