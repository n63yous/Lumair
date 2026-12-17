import { useState } from "react";
import { Download, Pause, Play } from "lucide-react";
import { pickSave, saveText } from "../lib/api";
import { toast, updateConfig, useStore } from "../lib/store";
import { metric } from "../lib/format";
import type { MetricValue } from "../lib/types";
import { chartMeta, useHistory } from "./Dashboard";
import { HistoryChart, SERIES_COLORS } from "../components/HistoryChart";
import { Badge, Button, Card, cx, Empty, PageHeader, Segmented } from "../components/ui";

const RANGES = { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "24h": 86400 } as const;
type Range = keyof typeof RANGES;
const KIND_ORDER = ["temp", "load", "clock", "rpm", "power"] as const;
const KIND_TITLE: Record<string, string> = { temp: "Temperatures", load: "Load", clock: "Clocks", rpm: "Fan speeds", power: "Power" };

export default function Monitoring() {
  const status = useStore((s) => s.status);
  const config = useStore((s) => s.config);
  const [range, setRange] = useState<Range>("5m");
  const [paused, setPaused] = useState(false);
  const [selected, setSelected] = useState<string[] | null>(null);
  const secs = RANGES[range];
  const h = useHistory(secs, secs <= 300 ? 3000 : secs <= 3600 ? 10000 : 60000, paused);
  if (!status || !config) return null;

  const metrics = status.metrics;
  const sel = selected ?? [status.cpuTempId, status.gpuTempId, status.cpuLoadId, status.gpuLoadId].filter((x): x is string => !!x);
  const toggle = (id: string) => setSelected(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  const byId = (id: string) => metrics.find((m) => m.id === id);
  const meta = chartMeta(metrics);

  const stats = (id: string) => {
    const s = h?.series.find((x) => x.id === id);
    const vals = (s?.values ?? []).filter((v): v is number => v !== null);
    if (!vals.length) return null;
    return { min: Math.min(...vals), max: Math.max(...vals), avg: vals.reduce((a, b) => a + b, 0) / vals.length };
  };

  const exportCsv = async () => {
    if (!h || !h.times.length) { toast("warning", "No history to export yet"); return; }
    const path = await pickSave(`lumair-history-${range}.csv`, "CSV", ["csv"]);
    if (!path) return;
    const ids = h.series.map((s) => s.id);
    const header = ["time", ...ids.map((id) => { const m = byId(id); return `"${(m?.name ?? id).replace(/"/g, "'")} (${m?.unit ?? ""})"`; })].join(",");
    const lines = h.times.map((t, i) => [new Date(t).toISOString(), ...h.series.map((s) => (s.values[i] === null ? "" : String(s.values[i])))].join(","));
    try { await saveText(path, [header, ...lines].join("\r\n")); toast("success", "History exported", path); }
    catch (e) { toast("error", "Export failed", String(e)); }
  };

  const groupMap = new Map<string, MetricValue[]>();
  for (const m of metrics) { if (!groupMap.has(m.group)) groupMap.set(m.group, []); groupMap.get(m.group)!.push(m); }
  const groups = [...groupMap.entries()];

  return (
    <div>
      <PageHeader title="Monitoring" subtitle={config.monitoring.historyEnabled ? `History is kept for 24 hours, sampled every ${config.monitoring.historyIntervalSec} s in the background and every second while this window is open.` : "History recording is off (Settings → Monitoring)."}
        actions={<>
          <Segmented value={range} onChange={setRange} options={(Object.keys(RANGES) as Range[]).map((r) => ({ value: r, label: r }))} />
          <Button icon={paused ? <Play size={14} /> : <Pause size={14} />} onClick={() => setPaused(!paused)}>{paused ? "Resume" : "Pause"}</Button>
          <Button icon={<Download size={14} />} onClick={exportCsv}>Export CSV</Button>
        </>} />

      <div className="grid grid-cols-[320px_1fr] gap-4">
        <Card title="Sensors" subtitle="Pick what to chart" pad={false}>
          <div className="max-h-[calc(100vh-230px)] overflow-auto px-2 pb-2">
            {groups.map(([group, list]) => (
              <div key={group} className="mt-2">
                <div className="px-2 py-1 text-[11px] font-semibold tracking-wide text-faint uppercase">{group}</div>
                {list.map((m) => {
                  const on = sel.includes(m.id);
                  const i = sel.indexOf(m.id);
                  const st = stats(m.id);
                  return (
                    <button key={m.id} onClick={() => toggle(m.id)} className={cx("flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-raised", on && "bg-raised/60")}>
                      <span className="h-2.5 w-2.5 shrink-0 rounded-sm border border-line-strong" style={on ? { background: SERIES_COLORS[i % SERIES_COLORS.length], borderColor: "transparent" } : {}} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px]">{m.name}</span>
                        {st && <span className="num block text-[10.5px] text-faint">min {fmt(m, st.min, config)} · max {fmt(m, st.max, config)}</span>}
                      </span>
                      <span className={cx("num text-[12.5px] font-medium", m.value === undefined && "text-faint")}>{m.value === undefined ? "Unavailable" : metric(m, config)}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </Card>

        <div className="flex min-w-0 flex-col gap-4">
          {KIND_ORDER.map((kind) => {
            const ids = sel.filter((id) => byId(id)?.kind === kind);
            if (!ids.length) return null;
            return (
              <Card key={kind} title={KIND_TITLE[kind]} actions={paused ? <Badge tone="warn">Paused</Badge> : undefined}>
                <div className="h-[220px]">
                  {(h?.times.length ?? 0) < 2 ? <Empty title={config.monitoring.historyEnabled ? "Collecting data…" : "History is off"} /> : (
                    <HistoryChart history={h} ids={ids} colors={ids.map((id) => SERIES_COLORS[sel.indexOf(id) % SERIES_COLORS.length])}
                      {...meta} fahrenheit={config.appearance.useFahrenheit} longRange={secs > 3600}
                      yDomain={kind === "load" ? [0, 100] : undefined} />
                  )}
                </div>
              </Card>
            );
          })}
          {sel.length === 0 && <Card><Empty title="Pick sensors on the left to chart them" /></Card>}
          {!config.monitoring.historyEnabled && (
            <Button className="self-start" onClick={() => updateConfig((c) => { c.monitoring.historyEnabled = true; })}>Turn history on</Button>
          )}
        </div>
      </div>
    </div>
  );
}

function fmt(m: MetricValue, v: number, cfg: Parameters<typeof metric>[1]) {
  return metric({ ...m, value: v }, cfg);
}
