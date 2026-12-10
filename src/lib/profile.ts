import { CONCEPT_KEYS, type Concept } from "./trace/analysis";

export type Level = "new" | "ds" | "comfortable";

export const LEVELS: Record<Level, { label: string; detail: string; forAI: string }> = {
  new: {
    label: "First course",
    detail: "Variables, loops and functions are still new.",
    forAI: "a first-year student in their first programming course; avoid jargon and define any term you use",
  },
  ds: {
    label: "Data structures",
    detail: "Comfortable with basics, learning lists, trees and recursion.",
    forAI: "a student taking a data structures course; terms like reference, stack frame and base case are fine",
  },
  comfortable: {
    label: "Comfortable",
    detail: "Just want to see what my code is doing.",
    forAI: "a confident programmer; be brief and technical",
  },
};

export interface Profile {
  level: Level;
  /** Language the tutor answers in, e.g. "English" or "Español". */
  language: string;
}

export interface Answer {
  concept: Concept;
  correct: boolean;
  at: number;
  source: "predict" | "drill";
}

export interface HintLog {
  concept: Concept | null;
  at: number;
}

export interface Draft {
  code: string;
  stdin: string;
  expected: string;
  exampleId: string | null;
}

export interface LoupeState {
  version: 1;
  profile: Profile | null;
  answers: Answer[];
  hints: HintLog[];
  draft: Draft | null;
}

export const emptyState = (): LoupeState => ({ version: 1, profile: null, answers: [], hints: [], draft: null });

export const DEFAULT_PROFILE: Profile = { level: "ds", language: "English" };

export interface ConceptStat {
  concept: Concept;
  asked: number;
  correct: number;
  hints: number;
  /** Share of recent predictions that were right, shrunk towards 70% when there is little data. */
  accuracy: number;
  /** 0 = solid, 1 = a clear blind spot. */
  weakness: number;
}

/** Only the latest predictions per concept count, so improvement shows up. */
const RECENT = 12;
const PRIOR_N = 3;
const PRIOR_ACC = 0.7;

export function conceptStats(state: Pick<LoupeState, "answers" | "hints">): ConceptStat[] {
  return CONCEPT_KEYS.map((concept) => {
    const recent = state.answers.filter((a) => a.concept === concept).slice(-RECENT);
    const correct = recent.filter((a) => a.correct).length;
    const hints = state.hints.filter((h) => h.concept === concept).length;
    const accuracy = (correct + PRIOR_ACC * PRIOR_N) / (recent.length + PRIOR_N);
    // Each time the tutor had to explain this concept counts like a missed prediction, fading after three.
    const weakness = Math.min(1, (1 - accuracy) * 1.6 + Math.min(hints, 3) * 0.12);
    return { concept, asked: recent.length, correct, hints, accuracy, weakness };
  });
}

/** Concepts worth practising, weakest first; empty until there is evidence. */
export function blindSpots(state: Pick<LoupeState, "answers" | "hints">, n = 3): ConceptStat[] {
  return conceptStats(state)
    .filter((s) => (s.asked >= 2 || s.hints >= 1) && s.weakness >= 0.4)
    .sort((a, b) => b.weakness - a.weakness)
    .slice(0, n);
}

export function strengths(state: Pick<LoupeState, "answers" | "hints">): ConceptStat[] {
  return conceptStats(state)
    .filter((s) => s.asked >= 4 && s.accuracy >= 0.8 && s.hints === 0)
    .sort((a, b) => b.accuracy - a.accuracy);
}
