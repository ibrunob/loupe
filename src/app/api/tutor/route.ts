import { generateText, Output } from "ai";
import { z } from "zod";
import { aiConfigured, TUTOR_MODEL, unavailable } from "@/lib/ai/server";
import { Answer, ConceptEnum, conceptList, Hint, ProfileInput } from "@/lib/ai/shared";
import { CONCEPTS } from "@/lib/trace/analysis";
import { numberedSource } from "@/lib/trace/ai-context";
import { LEVELS } from "@/lib/profile";

const Input = z.object({
  mode: z.enum(["hint", "ask", "why"]),
  code: z.string().min(1).max(8_000),
  stdin: z.string().max(2_000),
  expected: z.string().max(1_000),
  trace: z.string().min(1).max(40_000),
  step: z.number().int().min(0).nullable(),
  question: z.string().max(600).optional(),
  /** For "why": the chain of causes Loupe traced, one link per line. */
  chain: z.string().max(4_000).optional(),
  profile: ProfileInput,
  blindSpots: z.array(ConceptEnum).max(3),
});

const RULES = `You are the tutor inside Loupe, a tool that runs a student's Python program step by step and shows its memory.
You receive the program with line numbers, what the student says it should do, and the recorded execution:
one line per step, "#N" is the step number, "L" the line about to run, then the variables in the current
scope and which ones just changed. "printed" shows output written at that step.

How you teach:
- Never write corrected code, never quote a fixed version of a line, never say "change X to Y". The student
  learns by finding the fix. You may name lines, steps, variables and the values they hold.
- Every claim about what the program did must come from the trace. Cite steps as #N. If the part you need was
  skipped in the trace, say what you can see and reason from the code, and say so.
- Explain at the student's level, warmly and plainly, without praise or filler. No emojis.
- The concepts you may tag are:
${conceptList()}`;

function studentBlock(d: z.infer<typeof Input>) {
  const spots = d.blindSpots.map((c) => CONCEPTS[c].label).join(", ");
  return [
    `Student: ${LEVELS[d.profile.level].forAI}.`,
    `Write every field in ${d.profile.language}. Keep code, variable names and Python error names as they are.`,
    spots ? `From their past predictions, their blind spots are: ${spots}.` : "No blind spots recorded yet.",
  ].join("\n");
}

function programBlock(d: z.infer<typeof Input>) {
  return [
    "PROGRAM",
    numberedSource(d.code),
    d.stdin ? `\nINPUT GIVEN\n${d.stdin}` : "",
    `\nWHAT IT SHOULD DO (the student's words)\n${d.expected.trim() || "(not given: infer the intent from the code and names, and say what you assumed)"}`,
    `\nEXECUTION\n${d.trace}`,
    d.step != null ? `\nThe student is looking at step #${d.step}.` : "",
  ].join("\n");
}

export async function POST(req: Request) {
  if (!aiConfigured()) return unavailable();
  const parsed = Input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "The request was not in the expected shape." }, { status: 400 });
  const d = parsed.data;
  if (d.mode === "ask" && !d.question?.trim()) return Response.json({ error: "Write a question first." }, { status: 400 });
  if (d.mode === "why" && !d.chain?.trim()) return Response.json({ error: "Pick a value to explain first." }, { status: 400 });

  const system = `${RULES}\n\n${studentBlock(d)}`;
  const prompt =
    d.mode === "hint"
      ? `${programBlock(d)}\n\nFind the first step where the program stops doing what the student meant, and fill in a hint ladder: a nudge, then where, then the idea.`
      : d.mode === "why"
        ? `${programBlock(d)}\n\nThe student clicked a value and asked: "${d.question}"\nLoupe traced the answer back through the recorded run. Each link is exact; children are the causes of their parent:\n${d.chain}\n\nTell it as one short story from the first cause to the value they clicked, citing steps as #N, in at most 120 words. Use only the causes in the chain. If the chain shows where the program stops doing what the student meant, end with one question that points there without giving the fix.`
        : `${programBlock(d)}\n\nThe student asks about this moment of the run:\n"""${d.question}"""\nAnswer it. If answering fully would hand over the fix, answer the part that builds understanding and end with a question that leads them to the rest.`;

  try {
    const { output } = await generateText({
      model: TUTOR_MODEL,
      system,
      prompt,
      output: Output.object({ schema: d.mode === "hint" ? Hint : Answer }),
      maxOutputTokens: 1_200,
      timeout: 45_000,
    });
    return Response.json(output);
  } catch (error) {
    console.error("tutor failed", error);
    return Response.json({ error: "The tutor could not answer just now. Try again in a moment." }, { status: 502 });
  }
}
