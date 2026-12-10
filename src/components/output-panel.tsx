"use client";

import { useEffect, useRef } from "react";
import type { Trace } from "@/lib/trace/types";

/**
 * What the program has printed up to the current step, plus how the run ended once you reach it.
 * At the end it repeats what the program should do, so the two can be compared, and in a bug-hunt
 * example it says that a crash or a runaway loop is the bug to find.
 */
export function OutputPanel({ trace, index, expected = "", bug = false }: { trace: Trace; index: number; expected?: string; bug?: boolean }) {
  const step = trace.steps[index];
  const atEnd = index >= trace.steps.length - 1;
  const shown = atEnd ? trace.stdout : trace.stdout.slice(0, step?.out ?? 0);
  const boxRef = useRef<HTMLDivElement>(null);
  // Keep the newest output in view without scrolling the page around it.
  useEffect(() => {
    const box = boxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [shown.length, atEnd]);

  return (
    <div ref={boxRef} className="code h-full overflow-auto px-4 py-3 text-[13px] leading-relaxed">
      {shown ? <pre className="whitespace-pre-wrap break-words">{shown}</pre> : <p className="text-graphite">Nothing printed yet.</p>}
      {atEnd && trace.error && (
        <p className="mt-2 rounded border-l-[3px] border-flare bg-flare-soft px-2.5 py-1.5 text-flare">
          {trace.error.type}: {trace.error.msg}
          {trace.error.line && <span className="text-ink-2"> (line {trace.error.line})</span>}
        </p>
      )}
      {atEnd && trace.limit && (
        <p className="mt-2 rounded border-l-[3px] border-lens bg-lens-wash px-2.5 py-1.5 text-lens-deep">
          Stopped after {trace.maxSteps} steps: the program was still running. Loupe stops long runs so you can look at them.
        </p>
      )}
      {atEnd && !trace.error && !trace.limit && <p className="mt-2 text-graphite">Program finished.</p>}
      {atEnd && bug && (trace.error || trace.limit) && (
        <p className="mt-1.5 font-sans text-ink-2">This is the bug this example is about. Step back from here to see how it happened.</p>
      )}
      {atEnd && expected.trim() && (
        <p className="mt-1.5 font-sans text-ink-2">
          <span className="font-medium text-ink">It should: </span>
          {expected.trim()}
        </p>
      )}
    </div>
  );
}
