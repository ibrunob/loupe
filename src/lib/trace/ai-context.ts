import { compactTrace, errorStep, type CompactStep } from "./analysis";
import type { Trace } from "./types";

const HEAD = 25;
const AROUND = 25;
const TAIL = 40;

function stepLine(s: CompactStep): string {
  const vars = Object.entries(s.vars)
    .map(([k, v]) => `${k}=${v}`)
    .join(" ");
  const where = s.fn === "<module>" ? "top level" : `in ${s.fn}`;
  const parts = [`#${s.i + 1} L${s.line} ${s.ev} ${where} (depth ${s.depth})`];
  if (vars) parts.push(vars);
  if (s.changed.length && s.i > 0) parts.push(`changed: ${s.changed.join(", ")}`);
  let line = parts.join(" | ");
  if (s.out) line += `\n    printed: ${JSON.stringify(s.out)}`;
  if (s.exc) line += `\n    raised ${s.exc}`;
  return line;
}

/**
 * The execution as numbered lines a model can cite ("#41", counted from 1 like
 * the timeline), cut to a few hundred lines: the start, the moment in question and the end.
 * `focus` is a 0-based step index.
 */
export function traceForAI(trace: Trace, focus: number | null = null): string {
  const steps = compactTrace(trace);
  const n = steps.length;
  const keep = new Set<number>();
  for (let i = 0; i < Math.min(HEAD, n); i++) keep.add(i);
  for (let i = Math.max(0, n - TAIL); i < n; i++) keep.add(i);
  for (const f of [focus, errorStep(trace)]) {
    if (f == null) continue;
    for (let i = Math.max(0, f - AROUND); i <= Math.min(n - 1, f + AROUND); i++) keep.add(i);
  }

  const out: string[] = [];
  let skipped: CompactStep[] = [];
  const flush = () => {
    if (!skipped.length) return;
    const lines = [...new Set(skipped.map((s) => s.line))].sort((a, b) => a - b);
    out.push(`… ${skipped.length} steps skipped (#${skipped[0].i + 1}–#${skipped[skipped.length - 1].i + 1}, lines ${lines.slice(0, 8).join(", ")}${lines.length > 8 ? ", …" : ""})`);
    skipped = [];
  };
  for (const s of steps) {
    if (keep.has(s.i)) {
      flush();
      out.push(stepLine(s));
    } else skipped.push(s);
  }
  flush();

  const summary = [
    `Steps recorded: ${n}${trace.limit ? ` (stopped at the ${trace.maxSteps}-step limit; the program did not finish)` : ""}`,
    trace.error ? `Uncaught ${trace.error.type} at line ${trace.error.line}: ${trace.error.msg}` : "No uncaught error.",
    `Full output: ${JSON.stringify(trace.stdout.slice(0, 1500))}`,
  ];
  return `${summary.join("\n")}\n\n${out.join("\n")}`;
}

/** Source with line numbers, so the model and the trace agree on "line 7". */
export function numberedSource(code: string): string {
  return code
    .split("\n")
    .map((l, i) => `${String(i + 1).padStart(3)}| ${l}`)
    .join("\n");
}
