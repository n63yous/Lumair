import { useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { CurvePoint } from "../lib/types";
import { Button, NumberField } from "./ui";

const T_MIN = 20, T_MAX = 100;
const W = 640, H = 280, PL = 40, PR = 14, PT = 12, PB = 30;
const x = (t: number) => PL + ((t - T_MIN) / (T_MAX - T_MIN)) * (W - PL - PR);
const y = (p: number) => PT + (1 - p / 100) * (H - PT - PB);
const tAt = (px: number) => T_MIN + ((px - PL) / (W - PL - PR)) * (T_MAX - T_MIN);
const pAt = (py: number) => (1 - (py - PT) / (H - PT - PB)) * 100;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function evalCurve(pts: CurvePoint[], t: number) {
  if (!pts.length) return 100;
  if (t <= pts[0].temp) return pts[0].percent;
  for (let i = 1; i < pts.length; i++) {
    if (t > pts[i].temp) continue;
    const a = pts[i - 1], b = pts[i];
    const span = b.temp - a.temp;
    return span <= 0 ? b.percent : a.percent + ((b.percent - a.percent) * (t - a.temp)) / span;
  }
  return pts[pts.length - 1].percent;
}

/**
 * Drag points, double-click to add, select + Delete to remove. Values are snapped to whole degrees and percent.
 * The shaded band shows what the fan can't do (below its minimum or the hardware minimum).
 */
export function CurveEditor({ points, onChange, currentTemp, minPercent, maxPercent, hwMin, critical, fahrenheit, disabled }:
  { points: CurvePoint[]; onChange: (p: CurvePoint[]) => void; currentTemp?: number; minPercent: number; maxPercent: number; hwMin: number; critical?: number; fahrenheit?: boolean; disabled?: boolean }) {
  const svg = useRef<SVGSVGElement>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const fmtT = (t: number) => (fahrenheit ? `${Math.round(t * 9 / 5 + 32)}°F` : `${Math.round(t)}°C`);

  const toSvg = (e: React.PointerEvent | React.MouseEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { px: ((e.clientX - r.left) / r.width) * W, py: ((e.clientY - r.top) / r.height) * H };
  };

  const move = (i: number, t: number, p: number) => {
    const next = points.map((q) => ({ ...q }));
    const lo = i > 0 ? next[i - 1].temp + 1 : T_MIN;
    const hi = i < next.length - 1 ? next[i + 1].temp - 1 : T_MAX;
    next[i] = { temp: Math.round(clamp(t, lo, hi)), percent: Math.round(clamp(p, 0, 100)) };
    onChange(next);
  };

  const add = (t: number, p?: number) => {
    if (points.length >= 10) return;
    t = Math.round(clamp(t, T_MIN, T_MAX));
    if (points.some((q) => q.temp === t)) return;
    const next = [...points, { temp: t, percent: Math.round(clamp(p ?? evalCurve(points, t), 0, 100)) }].sort((a, b) => a.temp - b.temp);
    onChange(next);
    setSel(next.findIndex((q) => q.temp === t));
  };

  const remove = (i: number) => {
    if (points.length <= 2) return;
    onChange(points.filter((_, k) => k !== i));
    setSel(null);
  };

  const path = points.length
    ? `M${x(T_MIN)},${y(points[0].percent)} ` + points.map((p) => `L${x(p.temp)},${y(p.percent)}`).join(" ") + ` L${x(T_MAX)},${y(points[points.length - 1].percent)}`
    : "";
  const floor = Math.max(minPercent, hwMin);
  const live = currentTemp !== undefined ? clamp(evalCurve(points, currentTemp), floor, maxPercent) : undefined;

  return (
    <div className={disabled ? "pointer-events-none opacity-50" : ""}>
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full touch-none select-none outline-none"
        tabIndex={0}
        role="application"
        aria-label="Fan curve editor. Double-click to add a point, Delete removes the selected point, arrow keys move it."
        onDoubleClick={(e) => { const { px, py } = toSvg(e); add(tAt(px), pAt(py)); }}
        onPointerMove={(e) => { if (drag === null) return; const { px, py } = toSvg(e); move(drag, tAt(px), pAt(py)); }}
        onPointerUp={() => setDrag(null)}
        onKeyDown={(e) => {
          if (sel === null) return;
          const p = points[sel];
          if (e.key === "Delete" || e.key === "Backspace") remove(sel);
          else if (e.key === "ArrowUp") move(sel, p.temp, p.percent + 1);
          else if (e.key === "ArrowDown") move(sel, p.temp, p.percent - 1);
          else if (e.key === "ArrowLeft") move(sel, p.temp - 1, p.percent);
          else if (e.key === "ArrowRight") move(sel, p.temp + 1, p.percent);
          else return;
          e.preventDefault();
        }}
      >
        {/* grid */}
        {[0, 20, 40, 60, 80, 100].map((p) => (
          <g key={p}>
            <line x1={PL} x2={W - PR} y1={y(p)} y2={y(p)} stroke="var(--c-line)" />
            <text x={PL - 8} y={y(p) + 4} textAnchor="end" fontSize="10.5" fill="var(--c-faint)">{p}%</text>
          </g>
        ))}
        {[20, 30, 40, 50, 60, 70, 80, 90, 100].map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={PT} y2={H - PB} stroke="var(--c-line)" />
            <text x={x(t)} y={H - PB + 17} textAnchor="middle" fontSize="10.5" fill="var(--c-faint)">{fmtT(t)}</text>
          </g>
        ))}
        {/* unreachable areas */}
        {floor > 0 && <rect x={PL} y={y(floor)} width={W - PL - PR} height={y(0) - y(floor)} fill="var(--c-faint)" opacity="0.12" />}
        {maxPercent < 100 && <rect x={PL} y={y(100)} width={W - PL - PR} height={y(maxPercent) - y(100)} fill="var(--c-faint)" opacity="0.12" />}
        {critical !== undefined && critical <= T_MAX && (
          <g>
            <rect x={x(critical)} y={PT} width={x(T_MAX) - x(critical)} height={H - PT - PB} fill="var(--c-bad)" opacity="0.08" />
            <text x={x(critical) + 4} y={PT + 12} fontSize="10" fill="var(--c-bad)">100% safety override</text>
          </g>
        )}
        <path d={`${path} L${x(T_MAX)},${y(0)} L${x(T_MIN)},${y(0)} Z`} fill="var(--c-accent)" opacity="0.08" />
        <path d={path} fill="none" stroke="var(--c-accent)" strokeWidth="2.2" strokeLinejoin="round" />
        {/* live operating point */}
        {currentTemp !== undefined && live !== undefined && currentTemp >= T_MIN && currentTemp <= T_MAX && (
          <g>
            <line x1={x(currentTemp)} x2={x(currentTemp)} y1={PT} y2={H - PB} stroke="var(--c-cyan)" strokeDasharray="3 3" />
            <circle cx={x(currentTemp)} cy={y(live)} r="5" fill="var(--c-cyan)" />
            <text x={x(currentTemp) + 7} y={y(live) - 8} fontSize="11" fontWeight="600" fill="var(--c-cyan)">{fmtT(currentTemp)} → {Math.round(live)}%</text>
          </g>
        )}
        {points.map((p, i) => (
          <circle
            key={i}
            cx={x(p.temp)} cy={y(p.percent)} r={sel === i ? 8 : 6.5}
            fill={sel === i ? "var(--c-accent)" : "var(--c-card)"}
            stroke="var(--c-accent)" strokeWidth="2.5"
            className="cursor-grab"
            onPointerDown={(e) => { e.stopPropagation(); (e.target as Element).setPointerCapture(e.pointerId); setSel(i); setDrag(i); }}
            onContextMenu={(e) => { e.preventDefault(); remove(i); }}
          >
            <title>{fmtT(p.temp)} → {p.percent}%</title>
          </circle>
        ))}
      </svg>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {sel !== null && points[sel] ? (
          <>
            <span className="text-[12px] text-muted">Point {sel + 1}</span>
            <NumberField label="Temperature" className="w-24" value={points[sel].temp} min={T_MIN} max={T_MAX} unit="°C" onChange={(v) => move(sel, v, points[sel].percent)} />
            <NumberField label="Fan speed" className="w-24" value={points[sel].percent} min={0} max={100} unit="%" onChange={(v) => move(sel, points[sel].temp, v)} />
            <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} disabled={points.length <= 2} onClick={() => remove(sel)}>Delete point</Button>
          </>
        ) : (
          <span className="text-[12px] text-muted">Drag a point, double-click to add one, or select a point to type exact values.</span>
        )}
        <div className="flex-1" />
        <Button size="sm" variant="ghost" icon={<Plus size={14} />} disabled={points.length >= 10}
          onClick={() => {
            let best = 0, gap = 0;
            for (let i = 1; i < points.length; i++) if (points[i].temp - points[i - 1].temp > gap) { gap = points[i].temp - points[i - 1].temp; best = i; }
            add(points.length > 1 ? (points[best - 1].temp + points[best].temp) / 2 : 60);
          }}>Add point</Button>
      </div>
    </div>
  );
}
