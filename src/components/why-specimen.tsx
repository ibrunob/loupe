import demo from "@/lib/demo-trace.json";
import type { Trace } from "@/lib/trace/types";
import { why, type WhyLink } from "@/lib/trace/why";

const trace = demo.trace as unknown as Trace;

/** The real chain for the landing page's linked-list run, computed at build time from the recorded trace. */
function demoChain(): WhyLink[] {
  const chain = why(trace, demo.code, trace.steps.length - 1, { kind: "var", frame: "g", name: "new_head" });
  const out: WhyLink[] = [];
  let cur: WhyLink | undefined = chain.root;
  while (cur) {
    out.push(cur);
    cur = cur.children[0];
  }
  return out;
}

export function WhySpecimen() {
  const links = demoChain();
  return (
    <figure className="rounded-lg border border-ink bg-plate p-4 shadow-[4px_4px_0_0_var(--color-lens)] sm:p-5">
      <figcaption className="font-display text-lg font-semibold leading-tight">
        Why is <span className="code rounded bg-lens-wash px-1 text-base">new_head</span>{" "}
        <span className="code rounded bg-lens-wash px-1 text-base">None</span>?
      </figcaption>
      <p className="mt-1 text-xs text-graphite">Traced back from the last step of the run above.</p>
      <ol className="mt-4">
        {links.map((l, i) => (
          <li key={l.id} className="relative pb-3.5 pl-6 text-sm last:pb-0">
            {i < links.length - 1 && <span aria-hidden className="absolute bottom-0 left-[6px] top-4 w-0.5 bg-lens" />}
            <span aria-hidden className="absolute left-0 top-1 size-3.5 rounded-full border-2 border-lens-deep bg-plate" />
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="code shrink-0 text-xs font-semibold">#{l.step + 1}</span>
              <span className="code min-w-0 truncate text-[13px] text-ink-2">{l.code}</span>
            </span>
            <span className="mt-0.5 block leading-snug">{l.text}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
}
