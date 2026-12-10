"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";

const H = 84;
const PAD = 36;
const BASE = 58; // baseline of the depth ribbon
const RIBBON = 40; // height of the deepest point
const LENS_R = 31;
const MID = BASE - RIBBON / 2 - 2;

export interface TimelineStep {
  depth: number;
  line: number;
  func: string;
}

/** A "why" chain drawn over the run: dots on the steps involved, arcs from each value back to its causes. */
export interface TimelineChain {
  steps: number[];
  edges: [number, number][];
  /** The step the question was asked at. */
  at: number;
}

/**
 * The whole run as a silhouette of call depth (taller = deeper in function calls),
 * with a loupe over the current step that magnifies the steps around it. Drag it to travel in time.
 */
export function LensTimeline({
  steps,
  index,
  onChange,
  errorAt,
  printedAt,
  hintAt,
  chain = null,
}: {
  steps: TimelineStep[];
  index: number;
  onChange: (i: number) => void;
  errorAt: number | null;
  printedAt: number[];
  hintAt: number | null;
  chain?: TimelineChain | null;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const dragging = useRef(false);
  const clipId = `lens-${useId().replace(/:/g, "")}`;

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const n = steps.length;
  const maxDepth = Math.max(1, ...steps.map((s) => s.depth));
  const span = Math.max(1, w - PAD * 2);
  const stepW = span / Math.max(1, n);
  const x = (i: number) => PAD + i * stepW;
  const y = (d: number) => BASE - 3 - (d / maxDepth) * (RIBBON - 3);
  const cx = x(index) + stepW / 2;
  // Zoom so roughly 13 steps fill the lens, never less than 1x.
  const zoom = Math.min(40, Math.max(1, (LENS_R * 2) / (13 * stepW)));

  const ribbon = useMemo(() => {
    if (!n || !w) return "";
    let d = `M${x(0)},${BASE}`;
    steps.forEach((s, i) => {
      d += ` L${x(i)},${y(s.depth)} L${x(i + 1)},${y(s.depth)}`;
    });
    return `${d} L${x(n)},${BASE} Z`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steps, w, maxDepth]);

  const fromEvent = (clientX: number) => {
    const rect = boxRef.current!.getBoundingClientRect();
    return Math.max(0, Math.min(n - 1, Math.floor((clientX - rect.left - PAD) / stepW)));
  };

  if (!n) return <div ref={boxRef} className="h-[84px]" />;

  const inChain = new Set(chain?.steps ?? []);
  const mx = (i: number) => x(i) + stepW / 2;
  const top = (i: number) => y(steps[i]?.depth ?? 0);
  const arcs = (chain?.edges ?? [])
    .filter(([a, b]) => a !== b && steps[a] && steps[b])
    .map(([a, b]) => {
      const [x1, y1, x2, y2] = [mx(a), top(a), mx(b), top(b)];
      const peak = Math.max(4, Math.min(y1, y2) - Math.min(44, 10 + Math.abs(x1 - x2) * 0.3));
      return { key: `${a}-${b}`, d: `M${x1},${y1} C${x1},${peak} ${x2},${peak} ${x2},${y2}` };
    });

  const lensSteps: number[] = [];
  for (let i = Math.max(0, index - 10); i <= Math.min(n - 1, index + 10); i++) lensSteps.push(i);
  const tip = hover ?? null;

  return (
    <div ref={boxRef} className="relative select-none">
      <svg
        width={w}
        height={H}
        role="slider"
        tabIndex={0}
        aria-label="Execution timeline"
        aria-valuemin={1}
        aria-valuemax={n}
        aria-valuenow={index + 1}
        aria-valuetext={`Step ${index + 1} of ${n}, line ${steps[index]?.line}, in ${steps[index]?.func === "<module>" ? "the main program" : steps[index]?.func}`}
        className="block cursor-ew-resize touch-none rounded-md"
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          onChange(fromEvent(e.clientX));
        }}
        onPointerMove={(e) => {
          const i = fromEvent(e.clientX);
          setHover(i);
          if (dragging.current) onChange(i);
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          const go: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, PageDown: 10, PageUp: -10 };
          if (e.key in go) onChange(Math.max(0, Math.min(n - 1, index + go[e.key])));
          else if (e.key === "Home") onChange(0);
          else if (e.key === "End") onChange(n - 1);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <defs>
          <clipPath id={clipId}>
            <circle cx={cx} cy={MID} r={LENS_R - 1.5} />
          </clipPath>
        </defs>

        {/* baseline and the ribbon */}
        <line x1={PAD} x2={w - PAD} y1={BASE + 0.5} y2={BASE + 0.5} stroke="var(--color-rule)" />
        <path d={ribbon} fill="var(--color-ink)" fillOpacity={0.16} />

        {/* output ticks below the baseline */}
        {printedAt.map((i) => (
          <line key={i} x1={x(i) + stepW / 2} x2={x(i) + stepW / 2} y1={BASE + 4} y2={BASE + 9} stroke="var(--color-ink-2)" strokeWidth={1.5} />
        ))}
        {hintAt != null && <circle cx={x(hintAt) + stepW / 2} cy={BASE + 15} r={3.5} fill="#1b4fb8" />}
        {errorAt != null && (
          <g>
            <line x1={x(errorAt) + stepW / 2} x2={x(errorAt) + stepW / 2} y1={BASE - RIBBON - 2} y2={BASE + 10} stroke="var(--color-flare)" strokeWidth={2} />
            <path d={`M${x(errorAt) + stepW / 2 - 4},${BASE + 16} l4,-6 l4,6 z`} fill="var(--color-flare)" />
          </g>
        )}

        {/* the why-chain: arcs from each value back to what caused it */}
        {chain && (
          <g aria-hidden>
            <line x1={mx(chain.at)} x2={mx(chain.at)} y1={top(chain.at) - 6} y2={BASE + 10} stroke="var(--color-lens-deep)" strokeWidth={1.5} strokeDasharray="2 2" />
            {arcs.map((a) => (
              <path key={a.key} d={a.d} fill="none" stroke="var(--color-lens-deep)" strokeWidth={1.5} strokeOpacity={0.85} />
            ))}
            {chain.steps.map((i) => (
              <circle key={i} cx={mx(i)} cy={top(i)} r={3.5} fill="var(--color-lens-deep)" stroke="var(--color-plate)" strokeWidth={1.5} />
            ))}
            <path d={`M${mx(chain.at) - 4},${BASE + 16} l4,-6 l4,6 z`} fill="var(--color-lens-deep)" />
          </g>
        )}

        {/* the lens: the same ribbon magnified around the current step */}
        <g clipPath={`url(#${clipId})`}>
          <rect x={cx - LENS_R} y={MID - LENS_R} width={LENS_R * 2} height={LENS_R * 2} fill="var(--color-plate)" />
          <g transform={`translate(${cx},0) scale(${zoom},1) translate(${-cx},0)`}>
            <path d={ribbon} fill="var(--color-ink)" fillOpacity={0.22} />
            {lensSteps.map((i) => (
              <rect
                key={i}
                x={x(i) + stepW * 0.12}
                y={y(steps[i].depth)}
                width={stepW * 0.76}
                height={BASE - y(steps[i].depth)}
                fill={i === index ? "var(--color-lens)" : i === errorAt ? "var(--color-flare)" : inChain.has(i) ? "var(--color-lens-deep)" : "var(--color-ink)"}
                fillOpacity={i === index ? 1 : i === errorAt ? 0.9 : inChain.has(i) ? 0.85 : 0.35}
              />
            ))}
          </g>
          <line x1={cx - LENS_R} x2={cx + LENS_R} y1={BASE + 0.5} y2={BASE + 0.5} stroke="var(--color-rule)" />
        </g>
        <circle cx={cx} cy={MID} r={LENS_R} fill="none" stroke="var(--color-lens)" strokeWidth={3} />
        <circle cx={cx} cy={MID} r={LENS_R + 2} fill="none" stroke="var(--color-ink)" strokeOpacity={0.6} strokeWidth={1} />
      </svg>

      {tip != null && steps[tip] && (
        <div
          className="pointer-events-none absolute -top-9 z-10 -translate-x-1/2 whitespace-nowrap rounded bg-ink px-2 py-1 text-xs text-plate"
          style={{ left: Math.min(Math.max(x(tip) + stepW / 2, 90), w - 90) }}
        >
          <span className="code">#{tip + 1}</span> · line {steps[tip].line} · {steps[tip].func === "<module>" ? "main program" : `in ${steps[tip].func}`}
          {steps[tip].depth > 0 && ` · ${steps[tip].depth} deep`}
          {inChain.has(tip) && " · part of the why-chain"}
        </div>
      )}
    </div>
  );
}
