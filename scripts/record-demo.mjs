// Records a real run of a built-in example with the real tracer, for the landing page's autoplay.
// Usage: node scripts/record-demo.mjs   (re-run after changing tracer.py or the example)
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadPyodide } from "pyodide";

const root = process.cwd();
const code = [
  "class Node:",
  "    def __init__(self, val, next=None):",
  "        self.val = val",
  "        self.next = next",
  "",
  "def reverse(head):",
  "    prev = None",
  "    cur = head",
  "    while cur:",
  "        nxt = cur.next",
  "        cur.next = prev",
  "        prev = cur",
  "        cur = nxt",
  "    return cur",
  "",
  "head = Node(1, Node(2, Node(3)))",
  "new_head = reverse(head)",
  "",
].join("\n");

const py = await loadPyodide();
py.runPython(readFileSync(join(root, "public/py/tracer.py"), "utf8"));
const run = py.globals.get("run_trace");
const trace = JSON.parse(run(code, "", 400));
writeFileSync(join(root, "src/lib/demo-trace.json"), JSON.stringify({ code, trace }));
console.log(`recorded ${trace.steps.length} steps`);
