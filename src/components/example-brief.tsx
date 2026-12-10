import { kindOf, type Example } from "@/lib/examples";

const STEP_THROUGH = (
  <>
    Step through with <kbd className="code">▶</kbd> or <kbd className="code">→</kbd>, or drag the timeline.
  </>
);

/** Tells someone who just opened an example what kind of program it is and what to do with it. */
export function ExampleBrief({ example }: { example: Example }) {
  const kind = kindOf(example);
  const tag = { bug: "Bug hunt", watch: "No bug", practice: "Practice" }[kind];
  const title = {
    bug: "This program has a bug on purpose.",
    watch: "This program works. Watch it run.",
    practice: "Predict each step before it runs.",
  }[kind];

  return (
    <section aria-label={tag} className="grid gap-1.5 rounded-lg border border-lens bg-lens-wash p-3 text-sm">
      <p className="etch text-lens-deep">{tag}</p>
      <h2 className="font-display text-base font-semibold leading-snug tracking-tight">{title}</h2>
      {kind === "practice" ? (
        <p className="text-ink-2">{example.expected} Each answer updates your blind spots.</p>
      ) : (
        <p className="text-ink-2">
          <span className="font-medium text-ink">{kind === "bug" ? "It should: " : "It does: "}</span>
          {example.expected}
        </p>
      )}
      {kind === "bug" && (
        <ol className="mt-0.5 grid list-decimal gap-0.5 pl-5 text-ink-2 marker:text-lens-deep">
          <li>{STEP_THROUGH}</li>
          <li>Stop where a value or the output stops matching that.</li>
          <li>Click that value to see why it has it.</li>
        </ol>
      )}
      {kind === "watch" && <p className="text-ink-2">{STEP_THROUGH} Click any value to see where it came from.</p>}
    </section>
  );
}
