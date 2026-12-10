"use client";

import type { Trace } from "./types";

type Status = "idle" | "loading" | "ready" | "failed";
type Pending = { resolve: (t: Trace) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };

/** Wall-clock budget for one run; a hung program (e.g. a huge builtin call) gets its worker replaced. */
const TIMEOUT_MS = 10_000;

let worker: Worker | null = null;
let status: Status = "idle";
let seq = 0;
const pending = new Map<number, Pending>();
const listeners = new Set<(s: Status) => void>();

function setStatus(s: Status) {
  status = s;
  listeners.forEach((l) => l(s));
}

function boot(): Worker {
  if (worker) return worker;
  setStatus("loading");
  worker = new Worker("/py/worker.mjs", { type: "module" });
  worker.onmessage = (e: MessageEvent) => {
    const msg = e.data;
    if (msg.type === "ready") setStatus("ready");
    else if (msg.type === "failed") fail();
    else if (msg.type === "trace" || msg.type === "error") {
      const p = pending.get(msg.id);
      if (!p) return;
      clearTimeout(p.timer);
      pending.delete(msg.id);
      if (msg.type === "trace") p.resolve(JSON.parse(msg.json) as Trace);
      else p.reject(new Error(msg.error));
    }
  };
  worker.onerror = fail;
  return worker;
}

/** Python could not start: tell every waiting run now rather than at its timeout, and allow a retry. */
function fail() {
  setStatus("failed");
  for (const [id, p] of pending) {
    clearTimeout(p.timer);
    p.reject(new Error("Python could not load in this browser. Check your connection and reload the page."));
    pending.delete(id);
  }
  worker?.terminate();
  worker = null;
}

function restart() {
  worker?.terminate();
  worker = null;
  boot();
}

/** Start loading Python early, so the first run is quick. */
export function warmUp() {
  boot();
}

export function onStatus(l: (s: Status) => void) {
  listeners.add(l);
  l(status);
  return () => {
    listeners.delete(l);
  };
}

export class RunTimeout extends Error {}

export function runTrace(code: string, stdin: string, maxSteps = 1500): Promise<Trace> {
  const w = boot();
  const id = ++seq;
  return new Promise<Trace>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      restart();
      reject(new RunTimeout("Your program ran for more than 10 seconds without finishing a step, so it was stopped."));
    }, TIMEOUT_MS + (status === "ready" ? 0 : 30_000));
    pending.set(id, { resolve, reject, timer });
    w.postMessage({ id, code, stdin, maxSteps });
  });
}
