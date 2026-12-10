"use client";

import { python } from "@codemirror/lang-python";
import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import CodeMirror, { type ReactCodeMirrorRef } from "@uiw/react-codemirror";
import { useEffect, useMemo, useRef } from "react";

export interface LineMarks {
  /** The line about to run. */
  now: number | null;
  /** The line that just ran. */
  was: number | null;
  error: number | null;
  /** A line the tutor pointed at. */
  hint: number | null;
  /** Lines in the current why-chain. */
  why?: number[];
}

const setMarks = StateEffect.define<LineMarks>();

const marksField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const e of tr.effects) if (e.is(setMarks)) return build(tr.state.doc, e.value);
    return tr.docChanged ? Decoration.none : deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

function build(doc: EditorView["state"]["doc"], m: LineMarks): DecorationSet {
  const byLine = new Map<number, string[]>();
  const add = (line: number | null, cls: string) => {
    if (line == null || line < 1 || line > doc.lines) return;
    byLine.set(line, [...(byLine.get(line) ?? []), cls]);
  };
  for (const l of m.why ?? []) add(l, "cm-why");
  add(m.was, "cm-was");
  add(m.hint, "cm-hint");
  add(m.error, "cm-err");
  add(m.now, "cm-now");
  const b = new RangeSetBuilder<Decoration>();
  for (const line of [...byLine.keys()].sort((a, c) => a - c)) {
    b.add(doc.line(line).from, doc.line(line).from, Decoration.line({ class: byLine.get(line)!.join(" ") }));
  }
  return b.finish();
}

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.operatorKeyword], color: "#6b2fb3", fontWeight: "500" },
  { tag: [t.string, t.special(t.string)], color: "#1d6b45" },
  { tag: [t.number, t.bool, t.null], color: "#a3470f" },
  { tag: t.comment, color: "#7c8698", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.definition(t.variableName))], color: "#1b4fb8" },
  { tag: t.definition(t.className), color: "#1b4fb8", fontWeight: "600" },
  { tag: t.self, color: "#a3470f" },
]);

const theme = EditorView.theme({
  "&": { backgroundColor: "transparent", color: "var(--color-ink)", height: "100%", fontSize: "14px" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.65", fontVariantLigatures: "none" },
  ".cm-content": { padding: "12px 0", caretColor: "var(--color-ink)" },
  ".cm-gutters": { backgroundColor: "transparent", border: "none", color: "#9aa3b2" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 10px 0 14px", minWidth: "40px" },
  ".cm-activeLine": { backgroundColor: "transparent" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--color-ink)" },
  ".cm-line": { padding: "0 16px 0 6px", borderLeft: "3px solid transparent" },
  ".cm-line.cm-why": { borderLeft: "3px dotted var(--color-lens-deep)" },
  ".cm-line.cm-was": { backgroundColor: "#eef1f5", borderLeftColor: "#b7c0cd" },
  ".cm-line.cm-hint": { backgroundImage: "linear-gradient(90deg, #dbe6ff, transparent)", borderLeftColor: "#1b4fb8" },
  ".cm-line.cm-err": { backgroundColor: "var(--color-flare-soft)", borderLeftColor: "var(--color-flare)" },
  ".cm-line.cm-now": { backgroundColor: "var(--color-lens-wash)", borderLeftColor: "var(--color-lens)" },
  "&.cm-focused": { outline: "none" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": { backgroundColor: "#cdd9f0 !important" },
  ".cm-cursor": { borderLeftColor: "var(--color-ink)", borderLeftWidth: "2px" },
});

export function CodeEditor({
  value,
  onChange,
  marks,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  marks: LineMarks;
  label: string;
}) {
  const ref = useRef<ReactCodeMirrorRef>(null);
  const extensions = useMemo(
    () => [python(), indentUnit.of("    "), syntaxHighlighting(highlight), marksField, theme, EditorView.contentAttributes.of({ "aria-label": label })],
    [label],
  );

  const { now, was, error, hint } = marks;
  const whyKey = (marks.why ?? []).join(",");
  useEffect(() => {
    const view = ref.current?.view;
    if (!view) return;
    const why = whyKey ? whyKey.split(",").map(Number) : [];
    view.dispatch({ effects: setMarks.of({ now, was, error, hint, why }) });
    if (now) {
      const line = view.state.doc.line(Math.min(now, view.state.doc.lines));
      view.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: "nearest", yMargin: 48 }) });
    }
  }, [now, was, error, hint, whyKey, value]);

  return (
    <CodeMirror
      ref={ref}
      value={value}
      onChange={onChange}
      height="100%"
      theme="none"
      extensions={extensions}
      basicSetup={{
        foldGutter: false,
        autocompletion: false,
        highlightActiveLine: false,
        highlightSelectionMatches: false,
        searchKeymap: false,
        tabSize: 4,
      }}
      className="h-full"
    />
  );
}
