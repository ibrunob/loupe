"use client";

import Link from "next/link";
import { use, useState } from "react";
import { browser } from "react-dom";
import { examplesFor } from "@/lib/examples";
import { blindSpots, conceptStats, DEFAULT_PROFILE, LEVELS, strengths, type ConceptStat } from "@/lib/profile";
import { actions, readLoupe, useLoupe } from "@/lib/store";
import { CONCEPTS } from "@/lib/trace/analysis";
import { ProfileSheet } from "./profile-sheet";

const pct = (x: number) => `${Math.round(x * 100)}%`;

function Bar({ s, weak }: { s: ConceptStat; weak: boolean }) {
  const tested = s.asked > 0;
  const raw = tested ? s.correct / s.asked : 0;
  return (
    <div className="group relative grid grid-cols-[minmax(9rem,13rem)_1fr_auto] items-center gap-4 py-2.5">
      <div>
        <div className="font-medium">{CONCEPTS[s.concept].label}</div>
        <div className="text-xs text-graphite">{CONCEPTS[s.concept].line}</div>
      </div>
      <div className="relative h-3 rounded-full bg-rule-soft" aria-hidden>
        {tested && raw > 0 && <div className="absolute inset-y-0 left-0 rounded-full bg-ink" style={{ width: pct(raw) }} />}
        <div className="pointer-events-none absolute -top-8 left-0 z-10 hidden whitespace-nowrap rounded bg-ink px-2 py-1 text-xs text-plate group-hover:block">
          {tested ? `${s.correct} of ${s.asked} recent predictions right` : "No predictions yet"}
          {s.hints > 0 && ` · tutor explained it ${s.hints}×`}
        </div>
      </div>
      <div className="code w-28 text-right text-sm">
        {tested ? (
          <>
            {s.correct}/{s.asked}
            {weak && <span className="ml-2 rounded bg-flare-soft px-1.5 py-0.5 text-[11px] font-medium text-flare">blind spot</span>}
          </>
        ) : (
          <span className="text-graphite">not tested</span>
        )}
      </div>
    </div>
  );
}

export function BlindSpots() {
  use(browser("Your progress is stored in this browser."));
  const state = useLoupe() ?? readLoupe();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const profile = state.profile ?? DEFAULT_PROFILE;
  const spots = blindSpots(state, 3);
  const spotSet = new Set(spots.map((s) => s.concept));
  const good = strengths(state);
  const stats = conceptStats(state).sort((a, b) => {
    if (!!a.asked !== !!b.asked) return a.asked ? -1 : 1;
    return b.weakness - a.weakness;
  });
  const total = state.answers.length;
  const right = state.answers.filter((a) => a.correct).length;

  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <p className="etch">Your blind spots</p>
      <h1 className="mt-2 font-display text-4xl font-bold tracking-tight">What trips you up, from your own predictions</h1>
      <p className="mt-3 max-w-2xl text-ink-2">
        Every time you predict a step in the workbench, Loupe notes which idea the question tested. Only your latest 12 answers per idea count, so this changes as you improve. It is stored in this browser and nowhere else.
      </p>

      {total === 0 ? (
        <div className="mt-8 rounded-lg border border-dashed border-rule bg-plate p-6">
          <h2 className="font-display text-xl font-semibold">Nothing to show yet</h2>
          <p className="mt-1 text-ink-2">Open an example, turn on “Predict each step”, and answer a few questions. Your blind spots appear here as soon as there is a pattern.</p>
          <Link href="/lab?example=board" className="mt-4 inline-block rounded-md bg-ink px-4 py-2 font-medium text-plate">
            Start with the tic-tac-toe bug
          </Link>
        </div>
      ) : (
        <>
          <section className="mt-8 grid gap-4 sm:grid-cols-3">
            {spots.length > 0 ? (
              spots.map((s) => (
                <div key={s.concept} className="rounded-lg border border-ink bg-plate p-4 shadow-[4px_4px_0_0_var(--color-lens)]">
                  <div className="etch">Practise next</div>
                  <h2 className="mt-1 font-display text-lg font-semibold">{CONCEPTS[s.concept].label}</h2>
                  <p className="mt-1 text-sm text-ink-2">
                    {s.asked ? `${s.correct} of ${s.asked} recent predictions right` : "No predictions yet"}
                    {s.hints ? `; the tutor explained it ${s.hints} time${s.hints > 1 ? "s" : ""}.` : "."}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link href={`/lab?drill=${s.concept}`} className="rounded-md bg-ink px-3 py-1.5 text-sm font-medium text-plate">
                      New practice program
                    </Link>
                    {examplesFor(s.concept)[0] && (
                      <Link href={`/lab?example=${examplesFor(s.concept)[0].id}`} className="rounded-md border border-rule px-3 py-1.5 text-sm hover:border-ink">
                        Built-in example
                      </Link>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <div className="rounded-lg border border-rule bg-plate p-4 sm:col-span-3">
                <h2 className="font-display text-lg font-semibold">No blind spots yet</h2>
                <p className="mt-1 text-sm text-ink-2">
                  {right} of {total} predictions right so far. Keep predicting: Loupe needs a few answers per idea before it calls something a pattern.
                </p>
              </div>
            )}
          </section>

          <section className="mt-10" aria-labelledby="by-idea">
            <div className="flex items-baseline justify-between">
              <h2 id="by-idea" className="font-display text-xl font-semibold">Recent predictions right, by idea</h2>
              <span className="code text-sm text-graphite">
                {right}/{total} overall
              </span>
            </div>
            <div className="mt-3 divide-y divide-rule-soft rounded-lg border border-rule bg-plate px-4">
              {stats.map((s) => (
                <Bar key={s.concept} s={s} weak={spotSet.has(s.concept)} />
              ))}
            </div>
            {good.length > 0 && (
              <p className="mt-3 text-sm text-ink-2">
                Solid: {good.map((g) => CONCEPTS[g.concept].label.toLowerCase()).join(", ")}. The tutor will not over-explain these.
              </p>
            )}
          </section>
        </>
      )}

      <section className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-6 text-sm">
        <p className="text-ink-2">
          Tutor tuned for <span className="font-medium text-ink">{LEVELS[profile.level].label.toLowerCase()}</span>, answering in <span className="font-medium text-ink">{profile.language}</span>.{" "}
          <button onClick={() => setEditing(true)} className="underline underline-offset-2">
            Change
          </button>
        </p>
        {confirming ? (
          <span className="flex items-center gap-3" role="alert">
            <span className="text-flare">Delete your predictions, hints and saved code from this browser? This cannot be undone.</span>
            <button
              onClick={() => {
                actions.reset();
                setConfirming(false);
              }}
              className="rounded-md bg-flare px-3 py-1 font-medium text-plate"
            >
              Delete
            </button>
            <button onClick={() => setConfirming(false)} className="text-graphite hover:text-ink">
              Keep it
            </button>
          </span>
        ) : (
          <button onClick={() => setConfirming(true)} className="text-graphite underline-offset-2 hover:text-flare hover:underline">
            Delete my data
          </button>
        )}
      </section>

      {editing && <ProfileSheet initial={state.profile} onSave={actions.setProfile} onClose={() => setEditing(false)} />}
    </div>
  );
}
