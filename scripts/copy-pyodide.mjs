// Serves Pyodide from this app (public/pyodide) instead of a CDN, so Loupe works when a CDN is blocked.
import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const src = join(process.cwd(), "node_modules", "pyodide");
const dest = join(process.cwd(), "public", "pyodide");
const files = ["pyodide.js", "pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"];
const version = JSON.parse(readFileSync(join(src, "package.json"), "utf8")).version;

mkdirSync(dest, { recursive: true });
for (const f of files) {
  if (!existsSync(join(src, f))) throw new Error(`pyodide ${version} has no ${f}`);
  cpSync(join(src, f), join(dest, f));
}
console.log(`copied pyodide ${version} to public/pyodide`);
