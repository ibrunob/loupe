"use client";

import { useState } from "react";
import type { Answer } from "@/lib/ai/shared";
import type { Profile } from "@/lib/profile";
import { traceForAI } from "@/lib/trace/ai-context";
import { CONCEPTS, formatValue, type Concept } from "@/lib/trace/analysis";
import type { Trace, Value } from "@/lib/trace/types";
import { chainText, valueAt, type Loc, type WhyChain, type WhyLink } from "@/lib/trace/why";

export interface Asked {
  at: number;
  loc: Loc;
}

/** Follow single-child links so a straight chain reads as one thread, and branch only where a line had several causes. */
function strand(link: WhyLink): WhyLink[] {
  const out = [link];
  let cur = link;
  while (cur.children.length === 1) {
    cur = cur.children[0];
    out.push(cur);
  }
  return out;
}

function Thread({ link, index, onJump, nested = false }: { link: WhyLink; index: number; onJump: (i: number) => void; nested?: boolean }) {
  const links = strand(link);
  const tail = links[links.length - 1];
  return (
    <ol className={nested ? "" : "mt-3"}>
      {links.map((l, k) => {
        const last = k === links.length - 1 && tail.children.length === 0;
        const here = l.step === index;
        const warn = l.kind === "no-return";
        return (
          <li key={l.id} className="relative pb-3 pl-6">
            {!last && <span aria-hidden className="absolute bottom-0 left-[6px] top-4 w-0.5 bg-lens" />}
            <span
              aria-hidden
              className={`absolute left-0 top-1 size-3.5 rounded-full border-2 ${warn ? "border-flare" : "border-lens-deep"} ${here ? (warn ? "bg-flare" : "bg-lens") : "bg-plate"}`}
            />
            <button type="button" onClick={() => onJump(l.step)} className="group block w-full text-left" aria-current={here ? "step" : undefined}>
              <span className="flex min-w-0 items-baseline gap-2">
                <span className={`code shrink-0 text-xs font-semibold ${here ? "text-lens-deep" : "text-ink"} group-hover:underline`}>#{l.step + 1}</span>
                <span className="code shrink-0 text-[11px] text-graphite">line {l.line}</span>
                {l.kind !== "previous" && <span className="code min-w-0 truncate text-[13px] text-ink-2">{l.code}</span>}
              </span>
              <span className={`mt-0.5 block leading-snug ${warn ? "text-flare" : ""}`}>{l.text}</span>
            </button>
            {l.note && <p className="mt-1.5 border-l-[3px] border-lens bg-lens-wash px-2.5 py-1 leading-snug text-lens-deep">{l.note}</p>}
          </li>
        );
      })}
      {tail.children.length > 1 && (
        <li className="relative pl-6">
          <span aria-hidden className="absolute left-[6px] top-0 h-3 w-0.5 bg-lens" />
          <p className="etch mb-1.5 normal-case tracking-normal">{tail.children.length} things led here:</p>
          <div className="grid gap-1 border-l-2 border-dashed border-lens/70 pl-3">
            {tail.children.map((c) => (
              <Thread key={c.id} link={c} index={index} onJump={onJump} nested />
            ))}
          </div>
        </li>
      )}
    </ol>
  );
}

type AIReq = { code: string; stdin: string; expected: string; profile: Profile; blindSpots: Concept[] };

export function WhyPanel({
  trace,
  asked,
  chain,
  label,
  index,
  onJump,
  onAsk,
  onClear,
  onPractise,
  ai,
}: {
  trace: Trace;
  asked: Asked | null;
  chain: WhyChain | null;
  label: string;
  index: number;
  onJump: (i: number) => void;
  onAsk: (loc: Loc) => void;
  onClear: () => void;
  onPractise: (c: Concept) => void;
  ai: AIReq;
}) {
  const [words, setWords] = useState<{ key: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  if (!asked) return <Suggestions trace={trace} index={index} onAsk={onAsk} />;
  if (!chain) {
    return (
      <div className="px-4 py-3 text-sm">
        <p>Loupe could not trace this value back. Try a value in the frame that is running now.</p>
        <button onClick={onClear} className="mt-2 text-graphite underline underline-offset-2 hover:text-ink">Clear</button>
      </div>
    );
  }

  const step = trace.steps[asked.at];
  const value = formatValue(valueAt(step, asked.loc).value ?? { t: "none" }, step.heap, 1);
  const key = `${asked.at}:${JSON.stringify(asked.loc)}`;

  async function putInWords() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/tutor", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "why",
          code: ai.code,
          stdin: ai.stdin,
          expected: ai.expected,
          trace: traceForAI(trace, asked!.at),
          step: asked!.at + 1,
          question: `Why is ${label} ${value} at step #${asked!.at + 1}?`.slice(0, 600),
          chain: chainText(chain!).slice(0, 4_000),
          profile: ai.profile,
          blindSpots: ai.blindSpots,
        }),
      });
      if (res.status === 503) {
        setOffline(true);
        setNote("The AI tutor is not connected here. The chain above is the full answer: every link is a step you can open.");
      }
      else if (!res.ok) setNote("The tutor could not answer just now. Try again in a moment.");
      else setWords({ key, text: ((await res.json()) as Answer).answer });
    } catch {
      setNote("Could not reach the tutor. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  const concept = chain.concept && chain.concept !== "state" ? chain.concept : null;

  return (
    <div className="flex h-full flex-col overflow-auto px-4 py-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-[15px] font-semibold leading-tight">
            Why is <span className="code rounded bg-lens-wash px-1 text-[14px]">{label}</span>{" "}
            <span className="code rounded bg-lens-wash px-1 text-[14px]">{value}</span>?
          </h3>
          <p className="mt-0.5 text-xs text-graphite">
            Traced back from{" "}
            <button onClick={() => onJump(asked.at)} className="code underline decoration-rule underline-offset-2 hover:text-ink hover:decoration-ink">
              step #{asked.at + 1}
            </button>{" "}
            through the recorded run. Click a link to open that step.
          </p>
        </div>
        <button onClick={onClear} aria-label="Clear this question" className="shrink-0 rounded px-1.5 text-lg leading-none text-graphite hover:text-ink">
          ×
        </button>
      </div>

      <Thread link={chain.root} index={index} onJump={onJump} />

      <div className="mt-1 flex flex-wrap items-center gap-2 border-t border-rule-soft pt-3">
        {words?.key !== key && !offline && (
          <button onClick={putInWords} disabled={busy} className="rounded-md bg-ink px-3 py-1 font-medium text-plate disabled:opacity-60">
            {busy ? "Reading the chain…" : "Put it in plain words"}
          </button>
        )}
        {concept && (
          <button onClick={() => onPractise(concept)} className="rounded-md border border-ink px-3 py-1 font-medium hover:bg-lens-wash">
            Practise {CONCEPTS[concept].label.replace(/^(?!None)./, (c) => c.toLowerCase())}
          </button>
        )}
      </div>
      {note && <p className="mt-2 text-graphite">{note}</p>}
      {words?.key === key && <p className="mt-2 animate-rise whitespace-pre-line border-l-[3px] border-ink pl-2.5 leading-relaxed">{words.text}</p>}
    </div>
  );
}

/** Before anything is asked: explain the gesture and offer the values in scope right now. */
function Suggestions({ trace, index, onAsk }: { trace: Trace; index: number; onAsk: (loc: Loc) => void }) {
  const step = trace.steps[index];
  const frame = step.stack[step.stack.length - 1];
  const isData = (v: Value) => !(v.t === "ref" && ["func", "class"].includes(step.heap[v.id]?.k ?? ""));
  const vars: { loc: Loc; name: string; v: Value }[] = (
    frame
      ? frame.vars.map(([name, v]) => ({ loc: { kind: "var", frame: frame.id, name } as Loc, name, v }))
      : step.globals.map(([name, v]) => ({ loc: { kind: "var", frame: "g", name } as Loc, name, v }))
  ).filter((x) => isData(x.v));
  return (
    <div className="h-full overflow-auto px-4 py-3 text-sm">
      <p className="leading-relaxed">
        Click any value in memory, a variable, a list item or an attribute, and Loupe walks the run backwards to show which line gave it that value,
        where that came from, and so on to the start.
      </p>
      {vars.length > 0 && (
        <>
          <p className="etch mt-3">Values at step #{index + 1}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {vars.slice(0, 8).map((x) => (
              <button
                key={x.name}
                onClick={() => onAsk(x.loc)}
                className="code max-w-56 truncate rounded-md border border-rule px-2 py-1 text-[13px] hover:border-lens-deep hover:bg-lens-wash"
              >
                Why is {x.name} {formatValue(x.v, step.heap, 0)}?
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
