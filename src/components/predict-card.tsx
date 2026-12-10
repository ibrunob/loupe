"use client";

import { CONCEPTS, type Question } from "@/lib/trace/analysis";

export function PredictCard({
  q,
  picked,
  onPick,
  onContinue,
  onSkip,
}: {
  q: Question;
  picked: string | null;
  onPick: (choice: string) => void;
  onContinue: () => void;
  onSkip: () => void;
}) {
  const done = picked != null;
  const right = picked === q.answer;
  const long = q.choices.some((c) => c.length > 24);
  return (
    <div className="animate-rise rounded-lg border border-ink bg-plate p-4 shadow-[4px_4px_0_0_var(--color-lens)]" role="group" aria-label="Predict the next step">
      <div className="flex items-baseline justify-between gap-3">
        <span className="etch">Predict · {CONCEPTS[q.concept].label}</span>
        {!done && (
          <button onClick={onSkip} className="text-xs text-graphite underline-offset-2 hover:underline">
            Skip
          </button>
        )}
      </div>
      <p className="mt-1.5 font-medium">{q.prompt}</p>
      <div className={`mt-3 grid gap-2 ${long ? "grid-cols-1" : "grid-cols-2"}`}>
        {q.choices.map((c) => {
          const isAnswer = c === q.answer;
          const isPicked = c === picked;
          const tone = !done
            ? "border-rule bg-plate hover:border-ink"
            : isAnswer
              ? "border-sure bg-sure-soft"
              : isPicked
                ? "border-flare bg-flare-soft"
                : "border-rule-soft opacity-60";
          return (
            <button
              key={c}
              disabled={done}
              onClick={() => onPick(c)}
              className={`code min-w-0 break-all rounded-md border px-3 py-2 text-left text-[13px] transition-colors ${tone}`}
            >
              {done && isAnswer && <span aria-label="correct answer">✓ </span>}
              {done && isPicked && !isAnswer && <span aria-label="your answer">✗ </span>}
              {c}
            </button>
          );
        })}
      </div>
      {done && (
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-sm" aria-live="polite">
            <span className={`font-semibold ${right ? "text-sure" : "text-flare"}`}>{right ? "Right." : "Not quite."}</span> {q.explain}
          </p>
          <button autoFocus onClick={onContinue} className="shrink-0 rounded-md bg-ink px-3 py-1.5 text-sm font-medium text-plate">
            Run the line →
          </button>
        </div>
      )}
    </div>
  );
}
