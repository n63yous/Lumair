import { memo, useMemo } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { HistoryData } from "../lib/types";

export const SERIES_COLORS = ["#8B5CF6", "#06B6D4", "#F59E0B", "#22C55E", "#EF4444", "#EC4899"];

interface Props {
  history: HistoryData | null;
  ids: string[];
  colors: string[];
  names: Record<string, string>;
  units: Record<string, string>;
  /** ids whose values are temperatures (converted to °F when asked) */
  temps: string[];
  fahrenheit: boolean;
  longRange?: boolean;
  yDomain?: [number, number];
}

/**
 * Recharts is the most expensive thing in the window, so this only redraws when the history data or the
 * chosen series change, never on the once-a-second status updates.
 */
function Chart({ history, ids, colors, names, units, temps, fahrenheit, longRange, yDomain }: Props) {
  // Put the unit on the axis when every line shares one, so a °F reading can't be mistaken for °C.
  const unitOf = (id: string) => (temps.includes(id) ? (fahrenheit ? "°F" : "°C") : units[id] ?? "");
  const shared = ids.length > 0 && ids.every((id) => unitOf(id) === unitOf(ids[0])) ? unitOf(ids[0]) : "";
  const rows = useMemo(() => {
    if (!history) return [];
    const idx = ids.map((id) => history.series.find((s) => s.id === id));
    return history.times.map((t, i) => {
      const row: Record<string, number | null> = { t };
      ids.forEach((id, k) => {
        const v = idx[k]?.values[i];
        row[id] = v === null || v === undefined ? null : temps.includes(id) && fahrenheit ? Math.round((v * 9 / 5 + 32) * 10) / 10 : v;
      });
      return row;
    });
  }, [history, ids.join("|"), fahrenheit]);

  if (rows.length < 2) return null;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={rows} margin={{ top: 6, right: 8, left: -10, bottom: 0 }}>
        <CartesianGrid stroke="var(--c-line)" vertical={false} />
        <XAxis dataKey="t" stroke="var(--c-faint)" fontSize={11} tickLine={false} axisLine={false} minTickGap={50}
          tickFormatter={(t) => new Date(t).toLocaleTimeString([], longRange ? { hour: "2-digit", minute: "2-digit" } : { minute: "2-digit", second: "2-digit" })} />
        <YAxis stroke="var(--c-faint)" fontSize={11} tickLine={false} axisLine={false} width={shared.length > 2 ? 66 : 50} domain={yDomain ?? ["auto", "auto"]}
          tickFormatter={(v) => (shared ? `${v} ${shared}` : String(v))} />
        <Tooltip contentStyle={{ background: "var(--c-panel)", border: "1px solid var(--c-line-strong)", borderRadius: 10, fontSize: 12 }}
          labelFormatter={(t) => new Date(Number(t)).toLocaleString()}
          formatter={(v, id) => [v === null || v === undefined ? "—" : `${v} ${temps.includes(String(id)) ? (fahrenheit ? "°F" : "°C") : units[String(id)] ?? ""}`, names[String(id)] ?? id]} />
        {ids.map((id, i) => (
          <Line key={id} dataKey={id} stroke={colors[i]} strokeWidth={1.7} dot={false} isAnimationActive={false} connectNulls={false} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

export const HistoryChart = memo(Chart, (a, b) =>
  a.history === b.history && a.ids.join("|") === b.ids.join("|") && a.colors.join() === b.colors.join() &&
  a.fahrenheit === b.fahrenheit && a.longRange === b.longRange && a.yDomain?.join() === b.yDomain?.join());
