"use client";

import { useSyncExternalStore } from "react";
import { emptyState, type Answer, type Draft, type HintLog, type LoupeState, type Profile } from "./profile";

const KEY = "loupe:v1";
const MAX_ANSWERS = 600;
const listeners = new Set<() => void>();
let cache: LoupeState | null = null;

function read(): LoupeState {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as LoupeState) : null;
    cache = parsed?.version === 1 ? { ...emptyState(), ...parsed } : emptyState();
  } catch {
    cache = emptyState();
  }
  return cache;
}

function write(next: LoupeState) {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: keep working in memory for this visit.
  }
  listeners.forEach((l) => l());
}

function update(fn: (s: LoupeState) => LoupeState) {
  write(fn(read()));
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null;
      l();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}

/** The student's saved data, or null during server render. */
export function useLoupe(): LoupeState | null {
  return useSyncExternalStore(subscribe, read, () => null);
}

/** Synchronous read for components that only render in the browser. */
export const readLoupe = read;

export const actions = {
  setProfile: (profile: Profile) => update((s) => ({ ...s, profile })),
  answer: (a: Answer) => update((s) => ({ ...s, answers: [...s.answers, a].slice(-MAX_ANSWERS) })),
  hinted: (h: HintLog) => update((s) => ({ ...s, hints: [...s.hints, h].slice(-200) })),
  saveDraft: (draft: Draft) => update((s) => ({ ...s, draft })),
  reset: () => write(emptyState()),
};
