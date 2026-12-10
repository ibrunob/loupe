/* Runs student code in Pyodide, off the main thread. Pyodide is served by the app itself (scripts/copy-pyodide.mjs). */
import { loadPyodide } from "/pyodide/pyodide.mjs";

const ready = (async () => {
  const py = await loadPyodide({ indexURL: "/pyodide/" });
  const src = await (await fetch("/py/tracer.py")).text();
  py.runPython(src);
  return py;
})();

ready.then(
  () => self.postMessage({ type: "ready" }),
  (err) => self.postMessage({ type: "failed", error: String(err) }),
);

self.onmessage = async (e) => {
  const { id, code, stdin, maxSteps } = e.data;
  try {
    const py = await ready;
    const run = py.globals.get("run_trace");
    const json = run(code, stdin || "", maxSteps || 1500);
    run.destroy();
    self.postMessage({ type: "trace", id, json });
  } catch (err) {
    self.postMessage({ type: "error", id, error: String(err) });
  }
};
