import { generateText, Output } from "ai";
import { z } from "zod";
import { aiConfigured, DRILL_MODEL, unavailable } from "@/lib/ai/server";
import { ConceptEnum, Drill, ProfileInput } from "@/lib/ai/shared";
import { CONCEPTS } from "@/lib/trace/analysis";
import { LEVELS } from "@/lib/profile";

const Input = z.object({
  concept: ConceptEnum,
  profile: ProfileInput,
  /** Titles of drills already done, so the next one is different. */
  avoid: z.array(z.string().max(80)).max(10),
});

export async function POST(req: Request) {
  if (!aiConfigured()) return unavailable();
  const parsed = Input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "The request was not in the expected shape." }, { status: 400 });
  const { concept, profile, avoid } = parsed.data;
  const c = CONCEPTS[concept];

  try {
    const { output } = await generateText({
      model: DRILL_MODEL,
      system: `You write short Python practice programs for Loupe. The student will step through your program and,
before each step, predict what a variable will hold. Loupe runs the program for real and checks their answers
against the actual execution, so the program must run cleanly.

Rules:
- Python 3 standard library only, no input(), no randomness, no imports unless needed, no file or network access.
- 6 to 18 lines, plain names, a realistic student-sized task (grades, playlists, a queue at a shop, a tiny game board).
- It must exercise this idea, so predictions about it are tricky but fair: ${c.label}. ${c.line}
- Make the tricky moment happen at least twice, so the student can get it wrong once and right the second time.
- It must finish in under 300 executed lines and print its result at the end.
- Pitch it at ${LEVELS[profile.level].forAI}.
- Write the title and focus in ${profile.language}; keep the code and its names in English.`,
      prompt: avoid.length ? `Write a new one. Already done: ${avoid.join("; ")}.` : "Write one.",
      output: Output.object({ schema: Drill }),
      maxOutputTokens: 900,
      timeout: 25_000,
    });
    return Response.json(output);
  } catch (error) {
    console.error("drill failed", error);
    return Response.json({ error: "Could not write a practice program just now." }, { status: 502 });
  }
}
