import Link from "next/link";
import { Specimen } from "@/components/specimen";
import { WhySpecimen } from "@/components/why-specimen";
import { Wordmark } from "@/components/wordmark";

const LOOP = [
  {
    title: "Watch",
    body: "Step through your own program forwards and backwards. Every variable, list and object is drawn, with an arrow from each name to what it points at. Click any value to see why it has it.",
  },
  {
    title: "Predict",
    body: "Before a line runs, guess what it will do. The questions come from your actual run, so the right answer is always right, and the wrong ones are the mistakes students really make.",
  },
  {
    title: "Get a hint, not the answer",
    body: "The tutor reads the whole execution and points to the step where your program stopped doing what you meant. First a nudge, then the step, then the idea. Never the fixed code.",
  },
  {
    title: "Practise your blind spot",
    body: "Loupe remembers which ideas trip you up, like shared references or base cases, and writes short new programs that drill exactly those.",
  },
];

export default function Home() {
  return (
    <div className="flex-1">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Wordmark className="text-2xl" />
        <Link href="/lab" className="rounded-md border border-ink px-3.5 py-1.5 text-sm font-medium hover:bg-plate">
          Open the workbench
        </Link>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-5 pt-6 pb-16 lg:pt-12">
          <div className="grid items-end gap-8 lg:grid-cols-[7fr_5fr]">
            <div>
              <p className="etch">For students learning Python</p>
              <h1 className="mt-3 font-display text-[2.6rem] leading-[1.02] font-bold tracking-[-0.03em] text-balance sm:text-6xl lg:text-7xl">
                See the step where your code stops doing what you meant.
              </h1>
            </div>
            <div>
              <p className="max-w-md text-lg leading-relaxed text-ink-2">
                Loupe runs your Python one step at a time in the browser, draws what is in memory, and tutors you towards the bug without handing you the answer.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link href="/lab" className="rounded-md bg-ink px-5 py-2.5 font-semibold text-plate shadow-[3px_3px_0_0_var(--color-lens)] hover:shadow-[1px_1px_0_0_var(--color-lens)]">
                  Open the workbench
                </Link>
                <Link href="/lab?example=board" className="rounded-md border border-ink px-5 py-2.5 font-medium hover:bg-plate">
                  Try the tic-tac-toe bug
                </Link>
              </div>
            </div>
          </div>
          <div className="mt-10">
            <Specimen />
          </div>
          <p className="mt-5 text-sm text-graphite">Free, nothing to install, no account. Your code stays in your browser unless you ask the tutor.</p>
        </section>

        <section className="border-t border-rule">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-14 lg:grid-cols-[5fr_6fr]">
            <div>
              <p className="etch">Ask any value why</p>
              <h2 className="mt-3 max-w-md font-display text-4xl font-semibold leading-[1.05] tracking-tight">
                A wrong value is the end of a story. Loupe tells it backwards.
              </h2>
              <p className="mt-4 max-w-md leading-relaxed text-ink-2">
                Click a value you did not expect. Loupe finds the line that wrote it, the values that line read, and where each of those came from,
                through function calls, returns and shared lists, back to where it started. Every link is a step of your run that you can open.
              </p>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-graphite">
                It is worked out from the recorded run and Python&apos;s own parser, not guessed by AI, so it works offline and every link points at something that really happened.
              </p>
              <Link href="/lab?example=reverse-list" className="mt-6 inline-block rounded-md border border-ink px-5 py-2.5 font-medium hover:bg-plate">
                Try it on the linked-list bug
              </Link>
            </div>
            <WhySpecimen />
          </div>
        </section>

        <section className="border-y border-rule bg-plate">
          <div className="mx-auto max-w-6xl px-5 py-14">
            <h2 className="max-w-xl font-display text-3xl font-semibold tracking-tight">One loop, built around how you actually get stuck</h2>
            <ol className="mt-8 grid gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:grid-cols-2 lg:grid-cols-4">
              {LOOP.map((item, i) => (
                <li key={item.title} className="bg-plate p-5">
                  <div className="flex items-center gap-2">
                    <span className="code grid size-6 place-items-center rounded-full border border-ink text-xs">{i + 1}</span>
                    <h3 className="font-semibold">{item.title}</h3>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-ink-2">{item.body}</p>
                </li>
              ))}
            </ol>
            <p className="mt-3 text-sm text-graphite">Then back to step 1 with your next program, and the tutor knows a little more about you.</p>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-14">
          <h2 className="max-w-xl font-display text-3xl font-semibold tracking-tight">Why not just paste it into a chatbot?</h2>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            <div>
              <h3 className="etch">A debugger</h3>
              <p className="mt-2 leading-relaxed text-ink-2">Shows you the state at one moment. You still have to know which moment matters, and it cannot go backwards.</p>
            </div>
            <div>
              <h3 className="etch">A chatbot</h3>
              <p className="mt-2 leading-relaxed text-ink-2">Guesses what your program does from reading it, and usually hands back fixed code. You get a working assignment and the same blind spot next week.</p>
            </div>
            <div className="rounded-lg border border-ink bg-plate p-4 shadow-[4px_4px_0_0_var(--color-lens)]">
              <h3 className="etch text-ink">Loupe</h3>
              <p className="mt-2 leading-relaxed">Records the real run first, so it can answer why any value is what it is. The tutor cites the exact step and values, holds back the fix, and answers at your level, in your language.</p>
            </div>
          </div>
        </section>

        <section className="border-t border-rule">
          <div className="mx-auto grid max-w-6xl gap-6 px-5 py-12 text-sm sm:grid-cols-3">
            <p>
              <span className="font-semibold">Runs on what you have.</span> <span className="text-ink-2">Python runs inside your browser through WebAssembly, so a school Chromebook is enough.</span>
            </p>
            <p>
              <span className="font-semibold">Private by default.</span> <span className="text-ink-2">No account. Your code and progress are saved in this browser only.</span>
            </p>
            <p>
              <span className="font-semibold">In your language.</span> <span className="text-ink-2">The tutor explains in English, Español, Português, हिन्दी, 中文 and more. Code stays as written.</span>
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-sm text-graphite">
          <Wordmark className="text-base" />
          <span>Made for Ryze Hacks 2026 · AI in Education</span>
        </div>
      </footer>
    </div>
  );
}
