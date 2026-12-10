"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { use, useEffect, useMemo, useRef, useState } from "react";
import { browser } from "react-dom";
import type { Drill } from "@/lib/ai/shared";
import { EXAMPLES, exampleById, kindOf, practiceFor } from "@/lib/examples";
import { blindSpots, DEFAULT_PROFILE, type Draft } from "@/lib/profile";
import { actions, readLoupe, useLoupe } from "@/lib/store";
import { changedKeys, CONCEPT_KEYS, CONCEPTS, errorStep, questionAt, type Concept, type Question } from "@/lib/trace/analysis";
import { onStatus, runTrace, warmUp } from "@/lib/trace/runner";
import type { Step, Trace } from "@/lib/trace/types";
import { labelFor, locKey, why, type Loc, type WhyChain, type WhyLink } from "@/lib/trace/why";
import { CodeEditor } from "./code-editor";
import { ExampleBrief } from "./example-brief";
import { LensTimeline } from "./lens-timeline";
import { MemoryView } from "./memory-view";
import { OutputPanel } from "./output-panel";
import { PredictCard } from "./predict-card";
import { ProfileSheet } from "./profile-sheet";
import { Wordmark } from "./wordmark";
import { TutorPanel } from "./tutor-panel";
import { WhyPanel, type Asked } from "./why-panel";

type PyStatus = "idle" | "loading" | "ready" | "failed";
interface Run {
  id: number;
  trace: Trace;
  code: string;
  stdin: string;
}

const START = EXAMPLES[0];
const PICKER = [
  ["Find the bug", EXAMPLES.filter((e) => kindOf(e) === "bug")],
  ["No bug: just watch", EXAMPLES.filter((e) => kindOf(e) === "watch")],
] as const;

function draftFrom(id: string | null, saved: Draft | null): Draft {
  const ex = id ? exampleById(id) : undefined;
  if (ex) return { code: ex.code, stdin: ex.stdin ?? "", expected: ex.expected, exampleId: ex.id };
  return saved ?? { code: START.code, stdin: START.stdin ?? "", expected: START.expected, exampleId: START.id };
}

function describe(step: Step | undefined, trace: Trace, index: number): string {
  if (!step) return "";
  const inFn = step.func === "<module>" ? "" : ` in ${step.func}`;
  switch (step.event) {
    case "call":
      return `Calling ${step.func}`;
    case "return":
      return `${step.func} is returning`;
    case "exception":
      return `${step.exc?.type ?? "An error"} raised on line ${step.line}${inFn}`;
    case "end":
      return trace.error ? "The program stopped with an error" : "The program finished";
    default:
      return index === trace.steps.length - 1 && trace.limit ? `Stopped here: step limit reached` : `About to run line ${step.line}${inFn}`;
  }
}

const TABS = [
  ["output", "Output"],
  ["why", "Why?"],
  ["tutor", "Tutor"],
] as const;
type Tab = (typeof TABS)[number][0];

const allLinks = (l: WhyLink): WhyLink[] => [l, ...l.children.flatMap(allLinks)];

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest(".cm-editor, input, textarea, select, [role=slider]");

export function Workbench() {
  use(browser("Loupe keeps your code and progress in this browser and runs Python in a web worker."));
  const params = useSearchParams();
  const router = useRouter();
  const loupe = useLoupe() ?? readLoupe();
  const profile = loupe.profile ?? DEFAULT_PROFILE;
  const spots = useMemo(() => blindSpots(loupe).map((s) => s.concept), [loupe]);

  const [draft, setDraft] = useState<Draft>(() => draftFrom(params.get("example"), readLoupe().draft));
  const [run, setRun] = useState<Run | null>(null);
  const [index, setIndex] = useState(0);
  const [py, setPy] = useState<PyStatus>("idle");
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [predict, setPredict] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [point, setPoint] = useState<{ step: number; variable: string | null } | null>(null);
  const [tab, setTab] = useState<Tab>("output");
  /** The value the student asked "why?" about, and the step they asked at. */
  const [asked, setAsked] = useState<Asked | null>(null);
  const [sheet, setSheet] = useState(false);
  /** Set while the student works through a practice program, so their answers are tagged as drills. */
  const [practice, setPractice] = useState<Concept | null>(null);
  const answered = useRef(new Set<number>());
  const runSeq = useRef(0);

  const trace = run?.trace ?? null;
  const stale = !!run && (run.code !== draft.code || run.stdin !== draft.stdin);
  const step = trace?.steps[index];
  const prev = trace?.steps[index - 1];
  const changed = useMemo(() => (step ? changedKeys(prev, step) : new Set<string>()), [prev, step]);
  const errAt = trace ? errorStep(trace) : null;
  const chain = useMemo((): { chain: WhyChain | null; label: string } | null => {
    if (!run || !asked || !run.trace.steps[asked.at]) return null;
    const label = labelFor(run.trace.steps[asked.at], asked.loc);
    try {
      return { chain: why(run.trace, run.code, asked.at, asked.loc, label), label };
    } catch (e) {
      console.error("why failed", e);
      return { chain: null, label };
    }
  }, [run, asked]);
  const chainLinks = useMemo(() => (chain?.chain ? allLinks(chain.chain.root) : []), [chain]);
  const showTab = (t: Tab) => {
    setTab(t);
    // Ask for level and language when the tutor is first opened, not before the student has seen anything.
    if (t === "tutor" && !readLoupe().profile) setSheet(true);
  };
  const askWhy = (loc: Loc) => {
    setAsked({ at: index, loc });
    setTab("why");
  };

  useEffect(() => onStatus(setPy), []);
  useEffect(() => {
    const t = setTimeout(() => actions.saveDraft(draft), 400);
    return () => clearTimeout(t);
  }, [draft]);

  async function execute(code: string, stdin: string, opts: { predict?: boolean } = {}): Promise<Trace | null> {
    setRunning(true);
    setNotice(null);
    try {
      const t = await runTrace(code, stdin);
      answered.current = new Set();
      setRun({ id: ++runSeq.current, trace: t, code, stdin });
      setIndex(0);
      setQuestion(null);
      setPicked(null);
      setPoint(null);
      setAsked(null);
      if (opts.predict !== undefined) setPredict(opts.predict);
      return t;
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "The program could not run.");
      return null;
    } finally {
      setRunning(false);
    }
  }

  function loadExample(id: string) {
    const ex = exampleById(id);
    if (!ex) return;
    const d = { code: ex.code, stdin: ex.stdin ?? "", expected: ex.expected, exampleId: ex.id };
    setDraft(d);
    setPractice(null);
    execute(d.code, d.stdin);
  }

  async function startDrill(concept: Concept) {
    router.replace("/lab");
    setPractice(concept);
    setRunning(true);
    setNotice(`Writing a practice program about ${CONCEPTS[concept].label.toLowerCase()}…`);
    let drill: Drill | null = null;
    try {
      const res = await fetch("/api/drill", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ concept, profile, avoid: [] }),
      });
      if (res.ok) drill = (await res.json()) as Drill;
    } catch {
      drill = null;
    }
    if (drill) {
      const d = { code: drill.code.trimEnd() + "\n", stdin: "", expected: drill.focus, exampleId: null };
      setDraft(d);
      const t = await execute(d.code, d.stdin, { predict: true });
      const questions = t ? t.steps.filter((_, i) => questionAt(t, i, d.code.split("\n"))).length : 0;
      if (t && !t.error && !t.limit && questions >= 3) {
        setNotice(`Practice: ${drill.title}. Predict each step before it runs.`);
        return;
      }
    }
    // No AI, or the program it wrote did not run cleanly: use a built-in one for the same idea.
    const options = practiceFor(concept).filter((e) => e.code !== draft.code);
    const fallback = options[readLoupe().answers.length % Math.max(1, options.length)] ?? EXAMPLES[0];
    const d = { code: fallback.code, stdin: fallback.stdin ?? "", expected: fallback.expected, exampleId: fallback.id };
    setDraft(d);
    await execute(d.code, d.stdin, { predict: true });
    setNotice(`Practice with “${fallback.title}”: predict each step before it runs.`);
  }

  // Run once on arrival, or start a drill when the URL asks for one. Deferred a tick so a
  // Strict Mode remount cancels the first attempt instead of running twice.
  useEffect(() => {
    warmUp();
    const t = setTimeout(() => {
      const drill = params.get("drill") as Concept | null;
      if (drill && CONCEPT_KEYS.includes(drill)) startDrill(drill);
      else execute(draft.code, draft.stdin);
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- stepping ------------------------------------------------------------

  const n = trace?.steps.length ?? 0;
  const go = (i: number) => {
    setIndex(Math.max(0, Math.min(n - 1, i)));
    setQuestion(null);
    setPicked(null);
  };
  const next = () => {
    if (!trace || question) return;
    if (predict && !answered.current.has(index)) {
      const q = questionAt(trace, index, run?.code.split("\n"));
      if (q) {
        setQuestion(q);
        setPicked(null);
        return;
      }
    }
    go(index + 1);
  };
  const pick = (c: string) => {
    if (!question) return;
    setPicked(c);
    answered.current.add(index);
    actions.answer({ concept: question.concept, correct: c === question.answer, at: Date.now(), source: practice ? "drill" : "predict" });
  };
  const skip = () => {
    answered.current.add(index);
    setQuestion(null);
    go(index + 1);
  };

  const keys = useRef({ next, go, index, run: () => execute(draft.code, draft.stdin) });
  useEffect(() => {
    keys.current = { next, go, index, run: () => execute(draft.code, draft.stdin) };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        keys.current.run();
        return;
      }
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight") keys.current.next();
      else if (e.key === "ArrowLeft") keys.current.go(keys.current.index - 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // --- derived view data ---------------------------------------------------

  const marks = {
    now: trace && !stale && step ? step.line : null,
    was: trace && !stale && prev && prev.line !== step?.line ? prev.line : null,
    error:
      trace && !stale && trace.error?.line && (trace.error.type === "SyntaxError" || (errAt != null && index >= errAt)) ? trace.error.line : null,
    hint: trace && !stale && point ? trace.steps[point.step]?.line ?? null : null,
    why: !stale ? chainLinks.map((l) => l.line) : [],
  };
  const timelineChain = useMemo(
    () =>
      chain?.chain && asked
        ? { steps: [...new Set(chainLinks.map((l) => l.step))], edges: [[asked.at, chain.chain.root.step] as [number, number], ...chain.chain.edges], at: asked.at }
        : null,
    [chain, chainLinks, asked],
  );
  const timeline = useMemo(() => trace?.steps.map((s) => ({ depth: s.depth, line: s.line, func: s.func })) ?? [], [trace]);
  const printedAt = useMemo(() => (trace ? trace.steps.flatMap((s, i) => (i > 0 && s.out > trace.steps[i - 1].out ? [i - 1] : [])) : []), [trace]);
  const current = draft.exampleId ? exampleById(draft.exampleId) : undefined;
  const usesInput = /\binput\s*\(/.test(draft.code) || draft.stdin !== "";
  const runLabel = running ? (py === "ready" ? "Running…" : "Loading Python…") : stale || !run ? "Run" : "Run again";

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      {/* ── top bar ── */}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule bg-plate px-4 py-2.5">
        <Link href="/" aria-label="Loupe home">
          <Wordmark />
        </Link>
        <select
          aria-label="Open an example"
          value={draft.exampleId ?? ""}
          onChange={(e) => e.target.value && loadExample(e.target.value)}
          className="max-w-64 rounded-md border border-rule bg-plate px-2 py-1.5 text-sm"
        >
          <option value="">{draft.exampleId ? "Examples" : "Your code"}</option>
          {PICKER.map(([label, list]) => (
            <optgroup key={label} label={label}>
              {list.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title}: {ex.blurb}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button
          onClick={() => execute(draft.code, draft.stdin)}
          disabled={running}
          className={`rounded-md px-4 py-1.5 text-sm font-semibold transition-colors disabled:opacity-70 ${stale || !run ? "bg-lens text-ink shadow-[0_0_0_2px_var(--color-ink)]" : "bg-ink text-plate"}`}
        >
          {runLabel} <span className="ml-1 hidden font-normal opacity-70 sm:inline">⌘↵</span>
        </button>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <button
            role="switch"
            aria-checked={predict}
            onClick={() => {
              setPredict((p) => !p);
              setQuestion(null);
            }}
            className={`relative h-5 w-9 rounded-full border border-ink transition-colors ${predict ? "bg-lens" : "bg-plate"}`}
          >
            <span className={`absolute top-0.5 size-3.5 rounded-full bg-ink transition-all ${predict ? "left-[18px]" : "left-0.5"}`} />
          </button>
          Predict each step
        </label>
        <nav className="ml-auto flex items-center gap-3 text-sm">
          <button onClick={() => setSheet(true)} className="text-graphite hover:text-ink">
            Tutor settings
          </button>
          <Link href="/you" className="rounded-md border border-rule px-3 py-1.5 font-medium hover:border-ink">
            Your blind spots{spots.length ? ` · ${spots.length}` : ""}
          </Link>
        </nav>
      </header>

      {notice && (
        <div className="border-b border-lens bg-lens-wash px-4 py-2 text-sm text-lens-deep" role="status">
          {notice}
        </div>
      )}

      {/* ── main ── */}
      <main className="grid flex-1 gap-3 p-3 lg:min-h-0 lg:grid-cols-[minmax(340px,5fr)_7fr]">
        <section className="flex min-h-0 flex-col gap-3">
          <div className="relative h-72 overflow-hidden rounded-lg border border-rule bg-plate lg:h-auto lg:min-h-0 lg:flex-1">
            <CodeEditor
              value={draft.code}
              onChange={(code) => {
                setDraft((d) => ({ ...d, code, exampleId: null }));
                setPractice(null);
              }}
              marks={marks}
              label="Your Python code"
            />
          </div>
          {question ? (
            <PredictCard q={question} picked={picked} onPick={pick} onContinue={() => go(question.reveal)} onSkip={skip} />
          ) : current ? (
            <ExampleBrief example={current} />
          ) : (
            <div className="grid gap-2 rounded-lg border border-rule bg-plate p-3">
              <label htmlFor="expected" className="etch">What should it do?</label>
              <textarea
                id="expected"
                rows={2}
                value={draft.expected}
                onChange={(e) => setDraft((d) => ({ ...d, expected: e.target.value }))}
                placeholder="e.g. Print the list reversed: [3, 2, 1]"
                className="resize-none rounded-md border border-rule-soft bg-slide/40 px-2.5 py-1.5 text-sm focus:border-ink focus:outline-none"
              />
              {usesInput && (
                <>
                  <label htmlFor="stdin" className="etch mt-1">Typed input, one line per input()</label>
                  <textarea
                    id="stdin"
                    rows={2}
                    value={draft.stdin}
                    onChange={(e) => setDraft((d) => ({ ...d, stdin: e.target.value }))}
                    className="code resize-none rounded-md border border-rule-soft bg-slide/40 px-2.5 py-1.5 text-[13px] focus:border-ink focus:outline-none"
                  />
                </>
              )}
            </div>
          )}
        </section>

        <section className="flex min-h-0 flex-col gap-3">
          <div className="relative h-96 overflow-auto rounded-lg border border-rule bg-plate/70 lg:h-auto lg:min-h-0 lg:flex-1">
            {trace && step && !stale ? (
              <MemoryView
                step={step}
                stepIndex={index}
                changed={changed}
                focus={point?.step === index ? point.variable : null}
                onWhy={askWhy}
                picked={asked && asked.at === index ? locKey(asked.loc) : null}
              />
            ) : (
              <EmptyMemory trace={trace} stale={stale} running={running} py={py} />
            )}
          </div>
          <div className={`flex shrink-0 flex-col overflow-hidden rounded-lg border border-rule bg-plate transition-[height] ${tab === "why" && asked ? "h-80 lg:h-[22rem]" : "h-64"}`}>
            <div role="tablist" className="flex border-b border-rule-soft px-2">
              {TABS.map(([t, name]) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => showTab(t)}
                  className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === t ? "border-lens text-ink" : "border-transparent text-graphite hover:text-ink"}`}
                >
                  {name}
                  {t === "output" && trace?.error && <span className="ml-1.5 inline-block size-1.5 rounded-full bg-flare align-middle" />}
                  {t === "why" && asked && <span className="ml-1.5 inline-block size-1.5 rounded-full bg-lens-deep align-middle" />}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1" role="tabpanel">
              {tab === "output" && trace && !stale && (
                <OutputPanel
                  trace={trace}
                  index={index}
                  expected={practice || (current && kindOf(current) !== "bug") ? "" : draft.expected}
                  bug={!!current && kindOf(current) === "bug"}
                />
              )}
              {tab === "output" && (!trace || stale) && <p className="px-4 py-3 text-sm text-graphite">Run the program to see what it prints.</p>}
              {tab === "why" && trace && !stale && run && (
                <WhyPanel
                  trace={trace}
                  asked={asked}
                  chain={chain?.chain ?? null}
                  label={chain?.label ?? ""}
                  index={index}
                  onJump={go}
                  onAsk={askWhy}
                  onClear={() => setAsked(null)}
                  onPractise={startDrill}
                  ai={{ code: run.code, stdin: run.stdin, expected: draft.expected, profile, blindSpots: spots }}
                />
              )}
              {tab === "why" && (!trace || stale) && <p className="px-4 py-3 text-sm text-graphite">Run the program, then click any value in memory to see why it has it.</p>}
              {tab === "tutor" && trace && !stale && run && (
                <TutorPanel
                  key={run.id}
                  req={{ code: run.code, stdin: run.stdin, expected: draft.expected, trace, index, profile, blindSpots: spots }}
                  onJump={go}
                  onPoint={setPoint}
                  onSettings={() => setSheet(true)}
                />
              )}
              {tab === "tutor" && (!trace || stale) && <p className="px-4 py-3 text-sm text-graphite">The tutor reads your latest run. Run the program first.</p>}
            </div>
          </div>
        </section>
      </main>

      {/* ── timeline ── */}
      <footer className="sticky bottom-0 z-20 border-t border-rule bg-plate px-3 pb-2 pt-2.5 lg:static lg:px-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <div className="flex items-center gap-1" role="group" aria-label="Step controls">
            <StepButton label="First step" glyph="⏮" disabled={!trace || stale} onClick={() => go(0)} />
            <StepButton label="Previous step" glyph="◀" disabled={!trace || stale} onClick={() => go(index - 1)} />
            <StepButton label={predict ? "Predict, then next step" : "Next step"} glyph="▶" disabled={!trace || stale} onClick={() => next()} />
            <StepButton label="Last step" glyph="⏭" disabled={!trace || stale} onClick={() => go(n - 1)} />
          </div>
          <p className="code text-sm">
            {trace && n > 0 && !stale ? (
              <>
                <span className="font-semibold">#{index + 1}</span>
                <span className="text-graphite"> / {n}</span>
              </>
            ) : (
              <span className="text-graphite">—</span>
            )}
          </p>
          <p className="min-w-0 flex-1 truncate text-sm text-ink-2" aria-live="polite">
            {trace && !stale ? describe(step, trace, index) : stale ? "Code changed since the last run." : ""}
          </p>
          {errAt != null && !stale && index !== errAt && (
            <button onClick={() => go(errAt)} className="text-sm font-medium text-flare underline-offset-2 hover:underline">
              Jump to the error
            </button>
          )}
          <button
            onClick={() => showTab("tutor")}
            disabled={!trace || stale}
            className="rounded-md border border-ink px-3 py-1 text-sm font-medium hover:bg-lens-wash disabled:opacity-40"
          >
            Ask the tutor
          </button>
        </div>
        <div className="mt-2">
          {trace && !stale && n > 0 ? (
            <LensTimeline
              steps={timeline}
              index={index}
              onChange={go}
              errorAt={errAt}
              printedAt={printedAt}
              hintAt={point?.step ?? null}
              chain={stale ? null : timelineChain}
            />
          ) : (
            <div className="h-[84px] rounded-md border border-dashed border-rule" />
          )}
        </div>
      </footer>

      {sheet && (
        <ProfileSheet
          initial={loupe.profile}
          onSave={(p) => actions.setProfile(p)}
          onClose={() => {
            if (!readLoupe().profile) actions.setProfile(DEFAULT_PROFILE);
            setSheet(false);
          }}
        />
      )}
    </div>
  );
}

function StepButton({ label, glyph, disabled, onClick }: { label: string; glyph: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-8 place-items-center rounded-md border border-rule text-sm hover:border-ink disabled:opacity-40"
    >
      {glyph}
    </button>
  );
}

function EmptyMemory({ trace, stale, running, py }: { trace: Trace | null; stale: boolean; running: boolean; py: PyStatus }) {
  let title = "Press Run to watch your program";
  let body = "Every variable, list and object appears here, step by step, with arrows showing what points to what.";
  if (running && py !== "ready") {
    title = "Loading Python into your browser…";
    body = "The first run downloads a Python interpreter (about 10 MB). After that, runs are instant and nothing leaves your computer.";
  } else if (running) title = "Running…";
  else if (py === "failed") {
    title = "Python could not load";
    body = "Loupe needs to download its Python interpreter once. Check your connection and reload the page.";
  } else if (stale) {
    title = "Your code changed";
    body = "Run it again to see the new run.";
  } else if (trace?.error?.type === "SyntaxError") {
    title = `Python could not read line ${trace.error.line}`;
    body = `${trace.error.msg}. Nothing ran yet: fix that line (and check the one above it), then run again.`;
  }
  return (
    <div className="grid h-full min-h-80 place-items-center p-8 text-center">
      <div className="max-w-sm">
        <svg viewBox="0 0 64 64" className="mx-auto mb-4 size-14" aria-hidden>
          <circle cx="32" cy="32" r="22" fill="var(--color-plate)" stroke="var(--color-lens)" strokeWidth="4" />
          <circle cx="32" cy="32" r="25" fill="none" stroke="var(--color-ink)" strokeWidth="1.5" />
          {running && <circle cx="32" cy="32" r="8" fill="var(--color-lens)" className="origin-center animate-ping" />}
        </svg>
        <h2 className="font-display text-xl font-semibold tracking-tight">{title}</h2>
        <p className="mt-1.5 text-sm text-graphite">{body}</p>
      </div>
    </div>
  );
}
