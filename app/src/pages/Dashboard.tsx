import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Cpu, Droplets, Eye, EyeOff, Fan, MonitorSpeaker, RotateCcw, Sparkles, Thermometer, Activity, LayoutGrid, Check } from "lucide-react";
import { HistoryChart, SERIES_COLORS } from "../components/HistoryChart";
import { activeProfile, channelName, navigate, recent, updateConfig, useStore } from "../lib/store";
import { call } from "../lib/api";
import { metric, NA, pct, rpm, temp, tempTone, ago } from "../lib/format";
import { COOLING_PRESETS, applyPreset, type CoolingPreset } from "../lib/presets";
import { effectInfo } from "../lib/effects";
import type { HistoryData, MetricValue } from "../lib/types";
import { Sparkline } from "../components/Sparkline";
import { resolveRows } from "../components/LedPreview";
import { RgbStage, useScene } from "../components/RgbStudio";
import { StageBadges, ZoneList } from "../components/StudioPanel";
import { Badge, Button, Card, cx, Dot, Empty, IconButton, PageHeader, Slider, Toggle } from "../components/ui";

const SECTIONS: Record<string, string> = { stats: "Live stats", cooling: "Cooling overview", rgb: "Lighting overview", monitor: "Live chart", activity: "Recent activity" };
const DEFAULT_ORDER = ["stats", "cooling", "rgb", "monitor", "activity"];

function Stat({ icon, label, value, sub, series, tone = "none", color, onClick }:
  { icon: React.ReactNode; label: string; value: string; sub?: string; series: (number | null)[]; tone?: "ok" | "warn" | "bad" | "none"; color?: string; onClick?: () => void }) {
  return (
    <button onClick={onClick} className="rounded-xl border border-line bg-card p-3.5 text-left shadow-card transition-colors hover:border-line-strong">
      <div className="flex items-center gap-2 text-[12px] text-muted">
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-raised">{icon}</span>
        <span className="flex-1 truncate">{label}</span>
        {tone !== "none" && <Dot tone={tone} />}
      </div>
      <div className={cx("num mt-2 text-[22px] font-semibold tracking-tight", value === NA && "text-faint")}>{value}</div>
      <div className="h-4 truncate text-[11.5px] text-faint">{sub}</div>
      <div className="mt-1"><Sparkline values={series} color={color} /></div>
    </button>
  );
}

export default function Dashboard() {
  const status = useStore((s) => s.status);
  const config = useStore((s) => s.config);
  const events = useStore((s) => s.events);
  const [editing, setEditing] = useState(false);
  if (!status || !config) return null;

  const m = (id?: string) => status.metrics.find((x) => x.id === id);
  const cpuT = m(status.cpuTempId), gpuT = m(status.gpuTempId), cpuL = m(status.cpuLoadId), gpuL = m(status.gpuLoadId);
  const fans = status.fans.filter((f) => !f.hidden);
  const pump = fans.find((f) => f.isPump);
  const caseFans = fans.filter((f) => !f.isPump && f.kind === "Motherboard");
  const avgRpm = caseFans.filter((f) => f.rpm !== undefined).reduce((a, f, _, arr) => a + (f.rpm ?? 0) / arr.length, 0);
  const caseFanCount = caseFans.reduce((a, f) => a + Math.max(1, f.fanCount), 0);   // fans behind a hub count one by one
  const prof = activeProfile(config)!;
  const order = [...config.dashboard.order.filter((x) => SECTIONS[x]), ...DEFAULT_ORDER.filter((x) => !config.dashboard.order.includes(x))];
  const hidden = new Set(config.dashboard.hidden);
  const compact = config.dashboard.compact;

  const move = (id: string, d: number) => updateConfig((c) => {
    const o = [...order]; const i = o.indexOf(id); const j = i + d;
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]]; c.dashboard.order = o;
  });
  const toggleHidden = (id: string) => updateConfig((c) => {
    c.dashboard.hidden = hidden.has(id) ? c.dashboard.hidden.filter((x) => x !== id) : [...c.dashboard.hidden, id];
  });

  const setAllPreset = (p: CoolingPreset) => updateConfig((c) => {
    const pr = activeProfile(c)!;
    for (const f of status.fans) {
      const fs = pr.fans.find((x) => x.id === f.id);
      if (fs && f.controllable) applyPreset(fs, f, p);
    }
  });
  const activePreset = (() => {
    const set = new Set(prof.fans.filter((f) => f.mode === "Curve").map((f) => f.preset));
    return set.size === 1 ? [...set][0] : prof.fans.every((f) => f.mode === "Auto") ? "Auto" : "Mixed";
  })();

  const sections: Record<string, React.ReactNode> = {
    stats: (
      <div className={cx("grid gap-3", compact ? "grid-cols-6" : "grid-cols-3 xl:grid-cols-6")}>
        <Stat icon={<Thermometer size={14} />} label="CPU temperature" value={temp(cpuT?.value, config)} sub={cpuT?.value === undefined ? "Needs the engine as administrator" : cpuT.name}
          series={recent(status.cpuTempId)} tone={tempTone(cpuT?.value, config.notifications.cpuWarn)} onClick={() => navigate("monitoring")} />
        <Stat icon={<Thermometer size={14} />} label="GPU temperature" value={temp(gpuT?.value, config)} sub={gpuT?.name} color="#06B6D4"
          series={recent(status.gpuTempId)} tone={tempTone(gpuT?.value, config.notifications.gpuWarn)} onClick={() => navigate("monitoring")} />
        <Stat icon={<Cpu size={14} />} label="CPU load" value={pct(cpuL?.value)} sub={metric(m("/intelcpu/0/clock/average") ?? m("/sim/cpu/clock"), config)}
          series={recent(status.cpuLoadId)} onClick={() => navigate("monitoring")} />
        <Stat icon={<MonitorSpeaker size={14} />} label="GPU load" value={pct(gpuL?.value)} sub={metric(status.metrics.find((x) => x.kind === "clock" && x.group === "GPU"), config)} color="#06B6D4"
          series={recent(status.gpuLoadId)} onClick={() => navigate("monitoring")} />
        <Stat icon={<Fan size={14} />} label="Case fans" value={caseFans.some((f) => f.rpm !== undefined) ? rpm(avgRpm) : NA} sub={`${caseFanCount} fans · average`} color="#22C55E"
          series={recent(caseFans[0] && "rpm:" + caseFans[0].id)} onClick={() => navigate("cooling")} />
        <Stat icon={<Droplets size={14} />} label={pump ? "Pump" : "Engine usage"} value={pump ? rpm(pump.rpm) : `${status.engineCpuPercent.toFixed(2)}%`}
          sub={pump ? pump.name : `${status.engineMemoryMb.toFixed(0)} MB memory`} color="#F59E0B"
          series={recent(pump ? "rpm:" + pump.id : "engine:cpu")} onClick={() => navigate(pump ? "cooling" : "settings")} />
      </div>
    ),
    cooling: (
      <Card title="Cooling" subtitle={`${fans.length} fans and pumps · profile ${prof.name}`} icon={<Fan size={16} />}
        actions={<Button size="sm" variant="ghost" onClick={() => navigate("cooling")}>Open Cooling</Button>}>
        <div className="mb-3 flex flex-wrap gap-1.5">
          {COOLING_PRESETS.map((p) => (
            <Button key={p} size="sm" variant={activePreset === p ? "primary" : "secondary"} onClick={() => setAllPreset(p)}
              disabled={!status.fans.some((f) => f.controllable)}>{p}</Button>
          ))}
          {activePreset === "Auto" && <Badge className="self-center">BIOS control</Badge>}
        </div>
        {fans.length === 0 ? <Empty title="No fans found" /> : (
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 xl:grid-cols-2">
            {fans.map((f) => (
              <div key={f.id} className="flex items-center gap-3">
                <Fan size={15} className="shrink-0 text-muted" />
                <div className="w-36 min-w-0 truncate text-[12.5px]">{channelName(config, f.id, f.name)}</div>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${f.percent ?? 0}%` }} />
                </div>
                <div className="num w-20 text-right text-[12px]">{rpm(f.rpm)}</div>
                <div className="num w-10 text-right text-[12px] text-muted">{pct(f.percent)}</div>
              </div>
            ))}
          </div>
        )}
      </Card>
    ),
    rgb: <RgbOverview />,
    monitor: <LiveChart />,
    activity: (
      <Card title="Recent activity" icon={<Activity size={16} />}>
        {events.length === 0 ? <Empty title="Nothing yet" /> : (
          <div className="divide-y divide-line">
            {[...events].reverse().slice(0, compact ? 4 : 7).map((e) => (
              <div key={e.id} className="flex items-center gap-3 py-2">
                <Dot tone={e.severity === "error" ? "bad" : e.severity === "warning" ? "warn" : e.severity === "success" ? "ok" : "accent"} />
                <div className="min-w-0 flex-1 truncate text-[12.5px]">{e.title}</div>
                <div className="shrink-0 text-[11.5px] text-faint">{ago(e.time)}</div>
              </div>
            ))}
          </div>
        )}
      </Card>
    ),
  };

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle={status.simulated ? "Simulated hardware: these readings are generated, not real." : "Live overview of your cooling, lighting and sensors."}
        actions={editing ? (
          <>
            <Toggle checked={compact} onChange={(v) => updateConfig((c) => { c.dashboard.compact = v; })} label="Compact" />
            <span className="text-[12.5px] text-muted">Compact</span>
            <Button size="sm" variant="ghost" icon={<RotateCcw size={14} />}
              onClick={() => updateConfig((c) => { c.dashboard.order = [...DEFAULT_ORDER]; c.dashboard.hidden = []; c.dashboard.compact = false; })}>Reset</Button>
            <Button size="sm" variant="primary" icon={<Check size={14} />} onClick={() => setEditing(false)}>Done</Button>
          </>
        ) : <Button size="sm" icon={<LayoutGrid size={14} />} onClick={() => setEditing(true)}>Customize</Button>}
      />
      <div className={cx("flex flex-col", compact ? "gap-3" : "gap-4")}>
        {order.map((id, i) => {
          if (!editing && hidden.has(id)) return null;
          return (
            <div key={id} className={cx(editing && "rounded-2xl border border-dashed border-line-strong p-2", editing && hidden.has(id) && "opacity-40")}>
              {editing && (
                <div className="mb-2 flex items-center gap-1 px-1">
                  <span className="flex-1 text-[12px] font-medium text-muted">{SECTIONS[id]}</span>
                  <IconButton label="Move up" disabled={i === 0} onClick={() => move(id, -1)}><ArrowUp size={14} /></IconButton>
                  <IconButton label="Move down" disabled={i === order.length - 1} onClick={() => move(id, 1)}><ArrowDown size={14} /></IconButton>
                  <IconButton label={hidden.has(id) ? "Show" : "Hide"} onClick={() => toggleHidden(id)}>{hidden.has(id) ? <EyeOff size={14} /> : <Eye size={14} />}</IconButton>
                </div>
              )}
              {sections[id]}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RgbOverview() {
  const status = useStore((s) => s.status)!;
  const config = useStore((s) => s.config)!;
  const prof = activeProfile(config)!;
  const l = prof.lighting;
  const rows = useMemo(() => resolveRows(l, config.groups, status.zones, (z) => channelName(config, z.id, z.name)), [l, config.groups, status.zones, config.channels]);
  const load = (status.metrics.find((x) => x.id === status.cpuLoadId)?.value ?? 0) / 100;
  const t = status.metrics.find((x) => x.id === l.tempSource)?.value ?? 45;
  const scene = useScene(status.zones, config.channels);
  const names = useMemo(() => Object.fromEntries(status.zones.map((z) => [z.id, channelName(config, z.id, z.name)])), [status.zones, config]);
  // Opens the RGB Studio with this zone selected.
  const openZone = (id: string) => { sessionStorage.setItem("lumair.studioZone", id); navigate("lighting"); };
  return (
    <Card title="Lighting" icon={<Sparkles size={16} />}
      subtitle={!config.lightingManaged ? "Not managed yet: your current lighting is untouched" : l.sync ? `${effectInfo(l.global.effect).name} on all devices` : "Per-group effects"}
      actions={<>
        <Toggle checked={config.lightingManaged && l.enabled} label="Lighting on"
          onChange={(v) => updateConfig((c) => { activeProfile(c)!.lighting.enabled = v; c.lightingManaged = true; })} />
        <Button size="sm" variant="ghost" onClick={() => navigate("lighting")}>Open Lighting</Button>
      </>}>
      {status.zones.length === 0 ? <Empty title="No RGB devices found" /> : (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)]">
            <div className="relative min-w-0">
              <RgbStage scene={scene} rows={rows} brightness={config.lightingManaged ? l.brightness : 100} temp={t} load={load}
                selected={null} names={names} onSelect={openZone} />
              <StageBadges status={status} config={config} l={l} />
            </div>
            <div className="min-w-0">
              <ZoneList zones={status.zones} rows={rows} names={names} selected={null} onSelect={openZone} status={status} config={config} l={l} />
              <p className="mt-2 px-1 text-[11.5px] text-faint">A preview of your lighting. Click a zone to open it in the RGB Studio.</p>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-4">
            <Slider className="max-w-sm" label="Brightness" unit="%" value={l.brightness}
              onChange={(v) => updateConfig((c) => { activeProfile(c)!.lighting.brightness = v; c.lightingManaged = true; }, 150)} />
            <div className="flex-1" />
            {status.softwareEffectsRunning && <Badge tone="cyan">Software effect running</Badge>}
          </div>
          {!config.lightingManaged && <p className="mt-2 text-[12px] text-muted">The preview shows the active profile. Nothing is sent to your lights until you change lighting or switch profile.</p>}
        </>
      )}
    </Card>
  );
}

export function useHistory(seconds: number, refreshMs: number, paused = false) {
  const [data, setData] = useState<HistoryData | null>(null);
  useEffect(() => {
    let alive = true;
    let timer: number;
    const load = async () => {
      if (!paused && document.visibilityState === "visible") {
        try { const r = await call("history", String(seconds)); if (alive) setData(r.history ?? null); } catch { /* offline */ }
      }
      if (alive) timer = window.setTimeout(load, refreshMs);
    };
    load();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [seconds, refreshMs, paused]);
  return data;
}

/** Names, units and which series are temperatures, for HistoryChart. */
export function chartMeta(metrics: MetricValue[]) {
  return {
    names: Object.fromEntries(metrics.map((m) => [m.id, m.name])),
    units: Object.fromEntries(metrics.map((m) => [m.id, m.unit])),
    temps: metrics.filter((m) => m.kind === "temp").map((m) => m.id),
  };
}

function LiveChart() {
  const status = useStore((s) => s.status)!;
  const config = useStore((s) => s.config)!;
  const ids = config.dashboard.chartMetrics.filter((id) => status.metrics.some((m) => m.id === id));
  const h = useHistory(300, 5000);
  const choices = status.metrics.filter((m) => m.kind === "temp" || m.kind === "load");
  return (
    <Card title="Live chart" subtitle="Last 5 minutes" icon={<Activity size={16} />}
      actions={
        <div className="flex flex-wrap justify-end gap-1">
          {choices.slice(0, 8).map((m) => {
            const on = ids.includes(m.id);
            return (
              <button key={m.id} onClick={() => updateConfig((c) => {
                c.dashboard.chartMetrics = on ? c.dashboard.chartMetrics.filter((x) => x !== m.id) : [...c.dashboard.chartMetrics, m.id].slice(-6);
              })} className={cx("rounded-md border px-2 py-0.5 text-[11.5px]", on ? "border-accent/40 bg-accent/15 text-text" : "border-line text-muted hover:text-text")}>{m.name}</button>
            );
          })}
        </div>
      }>
      <div className="h-[220px]">
        {ids.length === 0 ? <Empty title="Pick a sensor to chart" /> : (h?.times.length ?? 0) < 2 ? <Empty title="Collecting data…" /> : (
          <HistoryChart history={h} ids={ids} colors={ids.map((_, i) => SERIES_COLORS[i % SERIES_COLORS.length])}
            {...chartMeta(status.metrics)} fahrenheit={config.appearance.useFahrenheit} />
        )}
      </div>
    </Card>
  );
}
