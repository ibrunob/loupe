"use client";

import { useState } from "react";
import type { Answer, Hint } from "@/lib/ai/shared";
import { LEVELS, type Profile } from "@/lib/profile";
import { actions } from "@/lib/store";
import { traceForAI } from "@/lib/trace/ai-context";
import { CONCEPTS, ruleHint, type Concept } from "@/lib/trace/analysis";
import type { Trace } from "@/lib/trace/types";

type Req = { code: string; stdin: string; expected: string; trace: Trace; index: number; profile: Profile; blindSpots: Concept[] };

async function ask<T>(mode: "hint" | "ask", r: Req, question?: string): Promise<T | { offline: true } | { error: string }> {
  try {
    const res = await fetch("/api/tutor", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mode,
        code: r.code,
        stdin: r.stdin,
        expected: r.expected,
        trace: traceForAI(r.trace, r.index),
        step: r.index + 1,
        question,
        profile: r.profile,
        blindSpots: r.blindSpots,
      }),
    });
    if (res.status === 503) return { offline: true };
    const body = await res.json();
    if (!res.ok) return { error: body.error ?? "The tutor could not answer." };
    return body as T;
  } catch {
    return { error: "Could not reach the tutor. Check your connection." };
  }
}

const StepLink = ({ step, onJump }: { step: number; onJump: (i: number) => void }) => (
  <button onClick={() => onJump(step - 1)} className="code rounded border border-rule bg-plate px-1.5 py-0.5 text-xs hover:border-ink">
    Go to step #{step}
  </button>
);

export function TutorPanel({
  req,
  onJump,
  onPoint,
  onSettings,
}: {
  req: Req;
  onJump: (i: number) => void;
  onPoint: (p: { step: number; variable: string | null } | null) => void;
  onSettings: () => void;
}) {
  const [hint, setHint] = useState<Hint | null>(null);
  const [offline, setOffline] = useState(false);
  const [revealed, setRevealed] = useState(0);
  const [busy, setBusy] = useState<"hint" | "ask" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [answers, setAnswers] = useState<(Answer & { q: string; at: number })[]>([]);
  const n = req.trace.steps.length;
  const clampStep = (s: number | null) => (s == null ? null : Math.max(1, Math.min(n, s)));

  async function findBug() {
    setBusy("hint");
    setError(null);
    const r = await ask<Hint>("hint", req);
    setBusy(null);
    if ("offline" in r) {
      const h = ruleHint(req.trace, req.expected);
      setOffline(true);
      setHint({ nudge: h.text, step: h.step == null ? null : h.step + 1, variable: null, where: "", concept: h.concept, explanation: h.concept ? CONCEPTS[h.concept].line : "", connection: null });
      setRevealed(1);
      return;
    }
    if ("error" in r) return setError(r.error);
    setHint({ ...r, step: clampStep(r.step) });
    setRevealed(1);
  }

  function reveal(level: number) {
    setRevealed(level);
    if (level === 2 && hint) {
      if (hint.concept) actions.hinted({ concept: hint.concept, at: Date.now() });
      if (hint.step) {
        onJump(hint.step - 1);
        onPoint({ step: hint.step - 1, variable: hint.variable });
      }
    }
  }

  async function askNow() {
    const q = question.trim();
    if (!q) return;
    setBusy("ask");
    setError(null);
    const r = await ask<Answer>("ask", req, q);
    setBusy(null);
    if ("offline" in r) return setError("Questions need the AI tutor, which is not connected here. The built-in hint under “Find my bug” still works.");
    if ("error" in r) return setError(r.error);
    setAnswers((a) => [{ ...r, step: clampStep(r.step), q, at: req.index + 1 }, ...a].slice(0, 4));
    setQuestion("");
  }

  return (
    <div className="flex h-full flex-col overflow-auto px-4 py-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-graphite">
          Answers for <button onClick={onSettings} className="font-medium text-ink underline decoration-rule underline-offset-2 hover:decoration-ink">{LEVELS[req.profile.level].label.toLowerCase()} · {req.profile.language}</button>
        </p>
        {!hint && (
          <button onClick={findBug} disabled={busy != null} className="shrink-0 rounded-md bg-ink px-3 py-1.5 font-medium text-plate disabled:opacity-60">
            {busy === "hint" ? "Reading the run…" : "Find my bug"}
          </button>
        )}
      </div>

      {hint && (
        <ol className="mt-3 space-y-3">
          <li className="animate-rise">
            <div className="etch">{offline ? "Built-in hint · AI tutor not connected" : "1 · Where to look"}</div>
            <p className="mt-1 leading-relaxed">{hint.nudge}</p>
            {offline && hint.step && <div className="mt-1.5"><StepLink step={hint.step} onJump={onJump} /></div>}
          </li>
          {!offline && revealed < 2 && hint.step && (
            <li><button onClick={() => reveal(2)} className="rounded-md border border-ink px-3 py-1 font-medium hover:bg-lens-wash">Show me the step</button></li>
          )}
          {!offline && revealed >= 2 && (
            <li className="animate-rise">
              <div className="etch">2 · What happens there</div>
              <p className="mt-1 leading-relaxed">{hint.where}</p>
              {hint.step && <div className="mt-1.5"><StepLink step={hint.step} onJump={onJump} /></div>}
            </li>
          )}
          {!offline && revealed === 2 && hint.concept && (
            <li><button onClick={() => reveal(3)} className="rounded-md border border-ink px-3 py-1 font-medium hover:bg-lens-wash">Explain the idea</button></li>
          )}
          {!offline && revealed >= 3 && hint.concept && (
            <li className="animate-rise">
              <div className="etch">3 · The idea · {CONCEPTS[hint.concept].label}</div>
              <p className="mt-1 whitespace-pre-line leading-relaxed">{hint.explanation}</p>
              {hint.connection && <p className="mt-2 border-l-[3px] border-lens pl-2.5 text-ink-2">{hint.connection}</p>}
            </li>
          )}
          {!offline && !hint.concept && <li className="text-graphite">The tutor did not find a bug in this run.</li>}
        </ol>
      )}

      <form
        className="mt-4 border-t border-rule-soft pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          askNow();
        }}
      >
        <label htmlFor="ask" className="etch">Ask about step #{req.index + 1}</label>
        <div className="mt-1.5 flex gap-2">
          <input
            id="ask"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. Why does this line run again?"
            maxLength={600}
            className="min-w-0 flex-1 rounded-md border border-rule bg-plate px-2.5 py-1.5 placeholder:text-graphite/70 focus:border-ink focus:outline-none"
          />
          <button disabled={busy != null || !question.trim()} className="rounded-md border border-ink px-3 font-medium disabled:opacity-50">
            {busy === "ask" ? "…" : "Ask"}
          </button>
        </div>
      </form>
      {error && <p className="mt-2 text-flare" role="alert">{error}</p>}
      {answers.map((a) => (
        <div key={`${a.at}-${a.q}`} className="mt-3 animate-rise">
          <p className="text-graphite">
            <span className="code text-xs">#{a.at}</span> {a.q}
          </p>
          <p className="mt-1 whitespace-pre-line leading-relaxed">{a.answer}</p>
          {a.step && a.step !== a.at && <div className="mt-1.5"><StepLink step={a.step} onJump={onJump} /></div>}
        </div>
      ))}
    </div>
  );
}
