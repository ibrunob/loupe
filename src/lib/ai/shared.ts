import { z } from "zod";
import { CONCEPTS, CONCEPT_KEYS, type Concept } from "../trace/analysis";

export const ConceptEnum = z.enum(CONCEPT_KEYS as [Concept, ...Concept[]]);

export const ProfileInput = z.object({
  level: z.enum(["new", "ds", "comfortable"]),
  language: z.string().trim().min(2).max(40),
});

export const conceptList = () =>
  CONCEPT_KEYS.map((k) => `- ${k}: ${CONCEPTS[k].label}. ${CONCEPTS[k].line}`).join("\n");

export const Hint = z.object({
  nudge: z
    .string()
    .describe("One or two sentences: a question that turns the student's attention to the right place without revealing the bug."),
  step: z
    .number()
    .int()
    .nullable()
    .describe("The # of the FIRST step where the program starts doing something the student did not intend. Not the crash step, unless they are the same. Null only if the program is correct."),
  variable: z.string().nullable().describe("The variable or expression to watch at that step, exactly as it appears in the code, or null."),
  where: z
    .string()
    .describe("Two or three sentences: what happens at that step, citing the actual values from the trace, and why it differs from the goal. Do not say how to fix it."),
  concept: ConceptEnum.nullable().describe("The idea behind the mistake, from the list. Null only if the program is correct."),
  explanation: z
    .string()
    .describe("The general idea behind the mistake, at the student's level, with a tiny separate example that is NOT the student's code and NOT the fix. Up to 120 words."),
  connection: z
    .string()
    .nullable()
    .describe("If the concept is one of the student's blind spots, one sentence linking this bug to it. Otherwise null."),
});
export type Hint = z.infer<typeof Hint>;

export const Answer = z.object({
  answer: z.string().describe("A direct answer to the student's question, grounded in the trace, at most 120 words. No corrected code."),
  step: z.number().int().nullable().describe("The # of the step the answer is about, if one specific step, else null."),
  concept: ConceptEnum.nullable().describe("The idea the question is about, from the list, or null."),
});
export type Answer = z.infer<typeof Answer>;

export const Drill = z.object({
  title: z.string().describe("Three to six words naming what the program does, sentence case."),
  code: z
    .string()
    .describe("A complete Python 3 program, 6 to 18 lines, that runs without errors and without input(), and prints its result."),
  focus: z.string().describe("One sentence telling the student what to watch for while predicting, without giving the answers away."),
});
export type Drill = z.infer<typeof Drill>;
