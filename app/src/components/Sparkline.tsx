import { useId } from "react";

/** Tiny dependency-free line chart. Gaps (null) break the line instead of drawing zeros. */
export function Sparkline({ values, color = "var(--c-accent)", height = 36, min, max }:
  { values: (number | null | undefined)[]; color?: string; height?: number; min?: number; max?: number }) {
  const id = useId();
  const w = 120;
  const nums = values.filter((v): v is number => typeof v === "number");
  if (nums.length < 2) return <svg viewBox={`0 0 ${w} ${height}`} className="w-full" style={{ height }} aria-hidden />;
  const lo = min ?? Math.min(...nums);
  const hi = max ?? Math.max(...nums);
  const span = hi - lo || 1;
  const step = w / Math.max(1, values.length - 1);
  let line = "";
  let area = "";
  let segStart = -1;
  values.forEach((v, i) => {
    if (typeof v !== "number") {
      if (segStart >= 0) area += `L${(i - 1) * step},${height} L${segStart * step},${height} Z `;
      segStart = -1;
      return;
    }
    const x = i * step;
    const y = height - 2 - ((v - lo) / span) * (height - 4);
    if (segStart < 0) { line += `M${x},${y} `; area += `M${x},${y} `; segStart = i; }
    else { line += `L${x},${y} `; area += `L${x},${y} `; }
  });
  if (segStart >= 0) area += `L${(values.length - 1) * step},${height} L${segStart * step},${height} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.28" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${CSS.escape(id)})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}
