// Test helper: runs public/py/tracer.py under Pyodide in Node, the same code the browser worker runs.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadPyodide, type PyodideInterface } from "pyodide";
import type { Trace } from "./types";

let py: PyodideInterface | null = null;

export async function loadTracer() {
  if (py) return;
  py = await loadPyodide();
  py.runPython(readFileSync(join(process.cwd(), "public/py/tracer.py"), "utf8"));
}

export function trace(code: string, stdin = "", maxSteps = 1500): Trace {
  if (!py) throw new Error("call loadTracer() in beforeAll");
  const run = py.globals.get("run_trace");
  const json = run(code, stdin, maxSteps) as string;
  run.destroy();
  return JSON.parse(json) as Trace;
}
