/** A value as the tracer encodes it: primitives inline, everything else a reference into the heap. */
export type Value =
  | { t: "none" }
  | { t: "bool"; v: boolean }
  | { t: "num"; v: string }
  | { t: "str"; v: string }
  | { t: "ref"; id: string; cut?: boolean };

export type HeapObject =
  | { k: "list" | "tuple" | "set"; items: Value[]; more: number }
  | { k: "dict"; entries: [Value, Value][]; more: number }
  | { k: "obj"; cls: string; attrs: [string, Value][] }
  | { k: "func"; name: string; params: string[] }
  | { k: "class"; name: string }
  | { k: "other"; type: string; repr: string };

export interface Frame {
  id: string;
  func: string;
  line: number;
  vars: [string, Value][];
  /** Present on the step where this frame returns. */
  ret?: Value;
}

export type StepEvent = "call" | "line" | "return" | "exception" | "end";

export interface Step {
  line: number;
  event: StepEvent;
  func: string;
  globals: [string, Value][];
  /** Outermost function first; the module level lives in `globals`. */
  stack: Frame[];
  heap: Record<string, HeapObject>;
  /** Characters of stdout printed before this step. */
  out: number;
  /** Real number of function calls on the stack (frames beyond the shown ones are hidden). */
  depth: number;
  /** In a deep stack, `count` frames after the first `after` ones are left out of `stack`. */
  hidden?: { after: number; count: number };
  exc?: { type: string; msg: string };
}

export interface TraceError {
  type: string;
  msg: string;
  line: number | null;
  col: number;
  /** Step where the uncaught error surfaced; null for syntax errors. */
  step: number | null;
}

/** One step of an access path: .attr, [3], ["key"], [name], or an index Loupe cannot follow. */
export type PathOp = { a: string } | { i: number } | { k: string } | { v: string } | { x: 1 };

/** A name followed by attribute, index or key steps, e.g. cur.next or items[mid]. */
export interface AccessPath {
  n: string;
  ops: PathOp[];
}

/** What a source line reads and writes, from Python's parser. */
export interface LineInfo {
  k: "assign" | "aug" | "for" | "test" | "return" | "expr" | "def" | "del" | "other";
  r: AccessPath[];
  w: AccessPath[];
  /** For a, b = x, y: what each target reads. */
  p?: [AccessPath, AccessPath[]][];
  /** For a def: the parameters that have default values. */
  d?: string[];
}

export interface Trace {
  steps: Step[];
  stdout: string;
  error: TraceError | null;
  /** True when the program was stopped for running too many steps. */
  limit: boolean;
  maxSteps: number;
  /** Keyed by line number. */
  lines: Record<string, LineInfo>;
}
