# Loupe

**Watch your Python run, step by step, and find the moment it stops doing what you meant.**

Loupe is a workbench for students learning to program. You paste your own Python, and Loupe:

1. **Runs it in your browser** and records every step: the line, the call stack, every variable, and every list, dict and object in memory.
2. **Draws memory as boxes and arrows** you can scrub forwards and backwards. The timeline at the bottom is the whole run drawn as call depth, with a lens that magnifies the steps around the current one.
3. **Answers "why does this have this value?"** Click any value, such as a `None` you did not expect, and Loupe walks the recorded run backwards: the line that wrote it, the values that line read, where each of those came from, through function returns, parameters and shared lists, back to where it started. The chain is drawn as a thread on the timeline, and every link opens that step. It is computed from the run, not guessed, so it works without AI.
4. **Asks you to predict** what the next line will do. Questions are generated from the real run, so the answer is always right, and the wrong options are the mistakes students really make. For a list that holds the same row three times, one option is the answer you would give if you did not know the rows are shared.
5. **Tutors you towards the bug without giving you the fix.** The tutor reads the recorded run and replies in three steps: a nudge, then the exact step and values, then the general idea. It never writes corrected code.
6. **Remembers your blind spots.** Each prediction is tagged with the idea it tests (shared references, loop bounds, recursion, None, and so on). Loupe shows which ideas trip you up and builds practice programs that target them.

Built for [Ryze Hacks 2026](https://ryzehacks.devpost.com), track **AI in Education**.

## Run it locally

Requires Node.js 22 or later.

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # runs the real tracer under Pyodide in Node
```

`npm run dev` and `npm run build` first copy Pyodide from `node_modules` into `public/pyodide`, so the app serves its own Python and works when a CDN is blocked.

### The AI tutor (optional)

Without a key, Loupe still works fully. It runs code, draws memory, asks prediction questions and tracks blind spots. "Find my bug" then gives a built-in hint read straight from the run, and practice uses built-in programs.

To turn on the AI tutor and generated practice programs, copy `.env.example` to `.env.local` and add a [Vercel AI Gateway](https://vercel.com/ai-gateway) key:

```
AI_GATEWAY_API_KEY=...
```

On Vercel no key is needed: deployments authenticate to the gateway with OIDC.

### Deploy on AWS Amplify

`amplify.jsonc` holds the build settings: it copies Pyodide into `public/pyodide`, then builds with the Amplify Next.js adapter. With the AWS CLI v2 signed in (`aws login`):

```bash
aws amplifygen3 deploy --env production
```

To turn on the AI tutor there, store the key as a secret and deploy again:

```bash
aws amplifygen3 var set AI_GATEWAY_API_KEY --secret --env production
```

## How it works

```
browser                                                         server (Next.js route handlers)
┌──────────────────────────────────────────────────────┐        ┌──────────────────────────────┐
│ Web Worker: Pyodide (CPython compiled to WebAssembly)│        │ /api/tutor  Claude Sonnet 5.5│
│   tracer.py  sys.settrace → one snapshot per step    │        │   hint ladder or answer       │
│        │ JSON trace                                   │        │ /api/drill  Claude Haiku 5.5 │
│        ▼                                              │  POST  │   a short practice program    │
│ analysis.ts  questions · changes · offline hints ─────┼───────▶│ zod-validated in and out     │
│ why.ts       backward chain of causes for a value    │        └──────────────────────────────┘
│ memory view · lens timeline · predict · tutor panel  │
│ localStorage: profile, predictions, saved code       │
└──────────────────────────────────────────────────────┘
```

- **`public/py/tracer.py`**: runs the student's program under `sys.settrace`. For each step it records the line, the event (line, call, return, exception), the user's frames, and every heap object reachable from them, with stable ids so the same list keeps the same box. Limits keep it safe: 1,500 steps, 160 objects a step, recursion depth 400, deep stacks shown as the first 4 and last 20 frames. `input()` reads from the input box, and each run starts with fresh globals.
  It also parses the program with Python's `ast` module and records, for every line, which names, attributes and list items it reads and writes (`cur.next`, `items[mid]`), which method calls change an object in place, how `a, b = x, y` pairs up, and which parameters have defaults.
- **`public/py/worker.mjs`**: a module worker that loads Pyodide and runs the tracer off the main thread. If the host serves `.wasm` without the `application/wasm` type, it compiles Python from the downloaded bytes instead of streaming. If a run hangs inside a builtin, `runner.ts` terminates the worker after 10 seconds and starts a new one.
- **`src/lib/trace/analysis.ts`**:
  - **Prediction questions**: what a variable will hold after a line, or, only where the run actually branched, which line runs next.
  - **Distractors**: the old value, off-by-one numbers, and the shared-object answer for aliased structures.
  - **Concept tagging and change detection** for the highlights.
  - **Offline hints**: a deterministic first hint for syntax errors, crashes, loops that never end, runaway recursion and wrong output. For wrong output it walks back from the last print through the values each call returned.
- **`src/lib/trace/why.ts`**: the "why does this have this value?" chain, a backward dynamic slice over the recorded run. Given a place in memory at a step (a variable, a list item, an attribute or a dict value), it finds the step where that place last changed and the line that changed it. From that line's reads it repeats the search for each value read. It follows a value into a function's `return` (or says the function had none), a parameter back to the argument at the call site (or to its default), `a, b = x, y` to the matching side, and `x += 1` to the value just before. For a list or object it says what it held when it was made, then lists every in-place change and the name it went through. When that name is not the one you clicked, it points out that they are the same object. Depth, branching and length are capped, and repeated causes are merged.
- **`src/lib/trace/ai-context.ts`**: compresses a run of up to 1,500 steps into about 100 numbered lines, so the model can cite them. It keeps the start, the moment the student is looking at, the error and the end.
- **`src/app/api/tutor/route.ts`**: the tutor prompt. It forbids corrected code, requires every claim to cite a step, and adapts to the student's level, language and recorded blind spots.
- **`src/lib/profile.ts`**: blind-spot scoring from the last 12 predictions per idea. Each answer is shrunk towards a 70% prior, so two answers are not yet a pattern.

## Privacy

There are no accounts. Code, predictions and settings stay in the browser's localStorage. Code leaves the browser only when the student presses "Find my bug", asks a question or asks for a why-chain "in plain words". Then the program and its trace go to the tutor route and, through the AI Gateway, to the model.

## How AI was used to build this

The project was built during the hackathon with Claude Code (Anthropic) as a pair programmer. It helped write the code, tests and docs, under the author's direction and review. The author chose the problem, the features and the teaching rules, and checked every feature by hand in the browser. At runtime the app calls Claude Sonnet 5.5 and Claude Haiku 5.5 through the Vercel AI Gateway, as described above.

## Stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Pyodide 314 (CPython on WebAssembly), CodeMirror 6, Vercel AI SDK 7 with the AI Gateway, zod, Vitest.
