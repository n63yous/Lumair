import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Copy, Crosshair, Droplets, Fan, Gauge, Network, Pencil, RotateCcw, Save, ShieldAlert, Wrench, X } from "lucide-react";
import { headerLabels, isPumpLabel } from "../lib/headers";
import { activeProfile, channelName, channelOf, command, updateConfig, useStore } from "../lib/store";
import { COOLING_PRESETS, PRESET_INFO, applyPreset, cpuCurve, gpuCurve, type CoolingPreset } from "../lib/presets";
import { pct, rpm, temp, NA } from "../lib/format";
import type { CurvePoint, FanMode, FanSettings, FanStatus } from "../lib/types";
import { CurveEditor } from "../components/CurveEditor";
import { Badge, Button, Card, Confirm, cx, Empty, Field, IconButton, Modal, Notice, NumberField, PageHeader, Segmented, Select, Slider, TextInput, Toggle } from "../components/ui";

const stateText: Record<FanStatus["state"], string> = {
  ok: "Running", stopped: "Stopped", "no-signal": "No RPM signal", unavailable: "Unavailable", calibrating: "Calibrating", identifying: "Identifying",
};

export default function Cooling() {
  const status = useStore((s) => s.status);
  const config = useStore((s) => s.config);
  const [selId, setSelId] = useState<string | null>(null);
  if (!status || !config) return null;
  const fans = status.fans;
  const sel = fans.find((f) => f.id === selId) ?? fans[0];
  const prof = activeProfile(config)!;
  const anyControllable = fans.some((f) => f.controllable);

  const setAll = (p: CoolingPreset | "Auto") => updateConfig((c) => {
    const pr = activeProfile(c)!;
    for (const f of fans) {
      const fs = pr.fans.find((x) => x.id === f.id);
      if (!fs || !f.controllable) continue;
      if (p === "Auto") fs.mode = "Auto"; else applyPreset(fs, f, p);
    }
  });

  return (
    <div>
      <PageHeader title="Cooling" subtitle={<>Fan and pump control for the <b className="text-text">{prof.name}</b> profile. Changes apply right away.</>}
        actions={
          <div className="flex items-center gap-1.5">
            <span className="mr-1 text-[12px] text-muted">All fans:</span>
            {COOLING_PRESETS.map((p) => <Button key={p} size="sm" title={PRESET_INFO[p]} disabled={!anyControllable} onClick={() => setAll(p)}>{p}</Button>)}
            <Button size="sm" variant="ghost" disabled={!anyControllable} title="Give every fan back to the motherboard BIOS and graphics driver" onClick={() => setAll("Auto")}>BIOS</Button>
          </div>
        } />

      {!status.isAdmin && !status.simulated && (
        <Notice icon={<ShieldAlert size={18} />}>
          Motherboard fans can't be controlled because the engine is not running as administrator. Graphics card fans and all readings that don't need admin still work.
          Install LUMAIR with the installer so the engine starts with the right permissions.
        </Notice>
      )}

      {fans.length === 0 ? <Card><Empty icon={<Fan size={28} />} title="No fans found">No fan controller or graphics card fans were detected.</Empty></Card> : (
        <div className="mt-4 grid grid-cols-[300px_1fr] gap-4">
          <div className="flex flex-col gap-2">
            {fans.map((f) => {
              const fs = prof.fans.find((x) => x.id === f.id);
              return (
                <button key={f.id} onClick={() => setSelId(f.id)}
                  className={cx("rounded-xl border bg-card p-3 text-left shadow-card transition-colors", sel?.id === f.id ? "border-accent/60" : "border-line hover:border-line-strong", f.hidden && "opacity-60")}>
                  <div className="flex items-center gap-2">
                    {f.isPump ? <Droplets size={15} className="text-cyan" /> : <Fan size={15} className="text-muted" />}
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{channelName(config, f.id, f.name)}</span>
                    {f.fanCount > 1 && <span className="text-[11px] text-muted" title={`${f.fanCount} fans on a hub`}>×{f.fanCount}</span>}
                    <Badge tone={fs?.mode === "Auto" ? "neutral" : fs?.mode === "Manual" ? "cyan" : "accent"}>{fs?.mode === "Auto" ? "BIOS" : fs?.mode}</Badge>
                  </div>
                  <div className="mt-2 flex items-baseline gap-3">
                    <span className={cx("num text-[18px] font-semibold", f.rpm === undefined && "text-faint")}>{f.rpm === undefined ? NA : Math.round(f.rpm)}</span>
                    <span className="text-[11.5px] text-muted">RPM</span>
                    <span className="flex-1" />
                    <span className="num text-[12px] text-muted">{pct(f.percent)}</span>
                  </div>
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-accent" style={{ width: `${f.percent ?? 0}%` }} /></div>
                  {f.state !== "ok" && <div className={cx("mt-1.5 text-[11.5px]", f.state === "stopped" && fs?.mode !== "Auto" ? "text-bad" : "text-muted")}>{f.hubNoRpm && f.state === "no-signal" ? "Hub: no speed signal" : stateText[f.state]}</div>}
                </button>
              );
            })}
          </div>
          {sel && <FanDetail key={sel.id} fan={sel} />}
        </div>
      )}
      <SafetyCard />
    </div>
  );
}

function FanDetail({ fan }: { fan: FanStatus }) {
  const status = useStore((s) => s.status)!;
  const config = useStore((s) => s.config)!;
  const prof = activeProfile(config)!;
  const fs = prof.fans.find((x) => x.id === fan.id);
  const ch = config.channels.find((c) => c.id === fan.id);
  const cal = config.calibrations.find((c) => c.id === fan.id);
  const board = status.devices.find((d) => d.id === fan.deviceId);
  const labels = headerLabels(`${board?.manufacturer ?? ""} ${board?.name ?? ""}`);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(channelName(config, fan.id, fan.name));
  const [draft, setDraft] = useState<CurvePoint[] | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);
  const [confirmCal, setConfirmCal] = useState(false);
  useEffect(() => setDraft(null), [prof.id]);
  if (!fs) return <Card><Empty title="This fan is not part of the profile yet" /></Card>;

  const edit = (m: (f: FanSettings) => void, delay?: number) =>
    updateConfig((c) => { const f = activeProfile(c)!.fans.find((x) => x.id === fan.id); if (f) m(f); }, delay);
  const editCh = (m: (c: NonNullable<typeof ch>) => void, delay?: number) => updateConfig((c) => m(channelOf(c, fan.id)), delay);
  const hub = fan.fanCount > 1;
  // A fan header that is driven (30%+) but reads 0 RPM: the classic sign of a hub that passes on no speed.
  const looksLikeHub = !hub && fan.kind === "Motherboard" && fan.state === "stopped" && (fan.percent ?? 0) >= 30;

  const temps = status.metrics.filter((m) => m.kind === "temp");
  const curTemp = temps.find((t) => t.id === fs.tempSource)?.value;
  const curve = draft ?? fs.curve;
  const disabled = !fan.controllable;
  const calibrating = status.calibration?.fanId === fan.id;
  const critical = fs.tempSource.startsWith("/nvapi") || fs.tempSource.startsWith("/sim/gpu") ? config.cooling.gpuCritical : config.cooling.cpuCritical;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Card pad={false}>
        <div className="flex items-center gap-3 px-4 py-3.5">
          {fan.isPump ? <Droplets size={20} className="text-cyan" /> : <Fan size={20} className="text-accent" />}
          {renaming ? (
            <div className="flex items-center gap-2">
              <TextInput label="Fan name" autoFocus value={name} onChange={setName} className="w-56"
                onCommit={() => { editCh((c) => { c.name = name.trim(); }); setRenaming(false); }} />
              <IconButton label="Cancel" onClick={() => setRenaming(false)}><X size={14} /></IconButton>
            </div>
          ) : (
            <>
              <h2 className="text-[16px] font-semibold">{channelName(config, fan.id, fan.name)}</h2>
              <IconButton label="Rename" onClick={() => setRenaming(true)}><Pencil size={14} /></IconButton>
            </>
          )}
          <div className="flex-1" />
          <div className="text-right">
            <div className="num text-[18px] font-semibold">{fan.hubNoRpm ? NA : rpm(fan.rpm)}</div>
            {hub && <div className="text-[11px] text-faint">{fan.hubNoRpm ? `${fan.fanCount} fans · hub reports no speed` : `${fan.fanCount} fans · speed of the fan on port 1`}</div>}
            <div className="text-[11.5px] text-muted">{pct(fan.percent)} now{fan.target !== undefined && fs.mode !== "Auto" ? ` · target ${Math.round(fan.target)}%` : ""}</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3">
          <Segmented<FanMode> value={fs.mode} onChange={(m) => edit((f) => { f.mode = m; })}
            options={[
              { value: "Auto", label: "Auto (BIOS)", title: "The motherboard or graphics driver controls this fan" },
              { value: "Manual", label: "Manual", disabled },
              { value: "Curve", label: "Curve", disabled },
            ]} />
          <div className="flex-1" />
          <Button size="sm" variant="ghost" icon={<Crosshair size={14} />} disabled={disabled} onClick={() => command("identifyFan", fan.id, "Spinning it up to 100% for 4 seconds")}>Identify</Button>
          <Button size="sm" variant="ghost" icon={<Copy size={14} />} onClick={() => setCopyOpen(true)}>Copy to…</Button>
        </div>
        {disabled && <div className="border-t border-line px-4 py-2.5 text-[12px] text-muted">LUMAIR can read this {fan.isPump ? "pump" : "fan"} but can't control it right now. It stays on BIOS control.</div>}
      </Card>

      {fs.mode === "Auto" && (
        <Card><div className="text-[13px] leading-relaxed text-muted">
          This {fan.isPump ? "pump" : "fan"} follows your {fan.kind === "Gpu" ? "graphics driver" : "motherboard BIOS"} settings. LUMAIR only reads its speed.
          Choose <b className="text-text">Manual</b> for a fixed speed or <b className="text-text">Curve</b> to follow a temperature.
        </div></Card>
      )}

      {fs.mode === "Manual" && (
        <Card title="Fixed speed">
          <Slider label="Speed" unit="%" value={fs.manualPercent} min={0} max={100} onChange={(v) => edit((f) => { f.manualPercent = v; }, 200)} disabled={disabled} />
          {fan.isPump && fs.manualPercent < config.cooling.pumpMinPercent && (
            <p className="mt-2 text-[12px] text-warn">Pumps never go below the pump minimum of {config.cooling.pumpMinPercent}% (Safety limits).</p>
          )}
          {fan.kind === "Gpu" && fs.manualPercent < fan.hwMin && <p className="mt-2 text-[12px] text-muted">This graphics card's fans can't go below {fan.hwMin}%.</p>}
        </Card>
      )}

      {fs.mode === "Curve" && (
        <Card title="Fan curve" subtitle={fs.preset === "Custom" ? "Custom curve" : `${fs.preset} preset`}
          actions={<>
            <span className="text-[12px] text-muted">Follow</span>
            <Select label="Temperature source" value={fs.tempSource} onChange={(v) => edit((f) => { f.tempSource = v; })}
              options={[...(temps.some((t) => t.id === fs.tempSource) ? [] : [{ value: fs.tempSource, label: "Unavailable sensor" }]),
                ...temps.map((t) => ({ value: t.id, label: `${t.name} (${t.value === undefined ? NA : temp(t.value, config)})` }))]} />
          </>}>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {COOLING_PRESETS.map((p) => (
              <Button key={p} size="sm" variant={fs.preset === p && !draft ? "primary" : "secondary"} title={PRESET_INFO[p]}
                onClick={() => { setDraft(null); edit((f) => { f.preset = p; f.curve = fan.kind === "Gpu" ? gpuCurve(p) : cpuCurve(p); }); }}>{p}</Button>
            ))}
            <Button size="sm" variant={fs.preset === "Custom" ? "primary" : "secondary"} onClick={() => edit((f) => { f.preset = "Custom"; })}>Custom</Button>
          </div>
          {curTemp === undefined && <Notice icon={<ShieldAlert size={16} />}>This temperature can't be read right now, so the fan runs at 100% for safety.</Notice>}
          <CurveEditor
            points={curve}
            onChange={setDraft}
            currentTemp={curTemp}
            minPercent={fs.minPercent}
            maxPercent={fs.maxPercent}
            hwMin={fan.hwMin}
            critical={critical}
            fahrenheit={config.appearance.useFahrenheit}
          />
          {draft && (
            <div className="mt-3 flex items-center justify-end gap-2 rounded-lg bg-accent/10 px-3 py-2">
              <span className="flex-1 text-[12.5px]">Unsaved curve changes</span>
              <Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} onClick={() => setDraft(null)}>Discard</Button>
              <Button size="sm" variant="primary" icon={<Save size={14} />} onClick={() => { const d = draft; setDraft(null); edit((f) => { f.curve = d; f.preset = "Custom"; }, 0); }}>Save curve</Button>
            </div>
          )}
        </Card>
      )}

      {fs.mode !== "Auto" && (
        <Card title="Behavior" icon={<Gauge size={16} />}>
          <div className="grid grid-cols-2 gap-x-8 gap-y-3">
            <Slider label="Minimum speed" unit="%" value={fs.minPercent} max={100} onChange={(v) => edit((f) => { f.minPercent = v; if (f.maxPercent < v) f.maxPercent = v; }, 200)} />
            <Slider label="Maximum speed" unit="%" value={fs.maxPercent} min={20} max={100} onChange={(v) => edit((f) => { f.maxPercent = v; if (f.minPercent > v) f.minPercent = v; }, 200)} />
            {fs.mode === "Curve" && <>
              <Slider label="Hysteresis" unit=" °C" value={fs.hysteresis} min={0} max={15} step={0.5} onChange={(v) => edit((f) => { f.hysteresis = v; }, 200)} />
              <Slider label="Response delay" unit=" s" value={fs.responseSec} min={0.5} max={30} step={0.5} onChange={(v) => edit((f) => { f.responseSec = v; }, 200)} />
            </>}
          </div>
          <div className="mt-3 divide-y divide-line">
            <Field label="Start-up boost" help={`Briefly runs at ${config.cooling.startBoostPercent}% when starting from a stop, so the fan spins up reliably.`}>
              <Toggle checked={fs.startBoost} onChange={(v) => edit((f) => { f.startBoost = v; })} label="Start-up boost" />
            </Field>
            <Field label="Zero RPM" help={hub ? "Not available with a fan hub: LUMAIR can measure at most one of the fans, so it can't confirm they all restart." : fan.isPump ? "Never available for pumps." : fan.kind === "Gpu" ? "Graphics card fans use the driver's own zero-RPM mode in Auto." : fan.supportsZeroRpm ? "Lets the fan stop when the curve asks for 0%." : "Calibrate this fan first to confirm it can stop and restart safely."}>
              <Toggle checked={fs.zeroRpm && fan.supportsZeroRpm} disabled={!fan.supportsZeroRpm} onChange={(v) => edit((f) => { f.zeroRpm = v; })} label="Zero RPM" />
            </Field>
          </div>
        </Card>
      )}

      <Card title="Channel" icon={<Wrench size={16} />}>
        <div className="divide-y divide-line">
          {fan.kind === "Motherboard" && (
            <Field label="Header on the board"
              help="The fan chip doesn't say which header is which. Press Identify above: this fan goes to full speed for 4 seconds. Then pick the header it's plugged into, as printed on the board next to the connector.">
              <Select<string> label="Header on the board" className="w-44"
                value={labels.includes(channelName(config, fan.id, fan.name)) ? channelName(config, fan.id, fan.name) : ""}
                options={[{ value: "", label: "Choose…" }, ...labels.map((l) => ({ value: l, label: l }))]}
                onChange={(v) => v && editCh((c) => { c.name = v; if (isPumpLabel(v)) c.isPump = true; })} />
            </Field>
          )}
          <Field label="This is a pump" help="Pumps are never stopped or calibrated and never go below the pump minimum.">
            <Toggle checked={ch?.isPump ?? fan.isPump} onChange={(v) => editCh((c) => { c.isPump = v; })} label="Pump" />
          </Field>
          <Field label="Hide from dashboard" help="Hidden channels are still controlled.">
            <Toggle checked={ch?.hidden ?? false} onChange={(v) => editCh((c) => { c.hidden = v; })} label="Hide" />
          </Field>
          {fan.kind === "Motherboard" && !fan.isPump && (
            <>
              {looksLikeHub && (
                <div className="py-3">
                  <Notice icon={<Network size={16} />}>
                    <b>Running but reading 0 RPM?</b> If this header powers a fan hub or splitter, many hubs pass on the speed of only one fan, or none at all. Turn on <b>Fan hub</b> below so LUMAIR stops treating it as stopped.
                  </Notice>
                </div>
              )}
              <Field label="Fan hub or splitter"
                help="Turn on if several fans share this header through a hub. The motherboard sees them as one fan, and every fan on the hub gets the same speed.">
                <Toggle checked={hub} label="Fan hub"
                  onChange={(v) => editCh((c) => { c.hubFans = v ? Math.max(2, c.hubFans || 3) : 0; c.hubRpm = c.hubRpm || "one"; })} />
              </Field>
              {hub && (
                <>
                  <Field label="Fans on the hub" help="Counted on the dashboard. Speed control is shared by all of them.">
                    <NumberField label="Fans on the hub" className="h-8 w-20" value={ch?.hubFans ?? fan.fanCount} min={2} max={12}
                      onChange={(v) => editCh((c) => { c.hubFans = v; }, 300)} />
                  </Field>
                  <Field label="Speed reading"
                    help={(ch?.hubRpm ?? "one") === "none"
                      ? "0 RPM is expected and never raises a fan-stopped alarm. Keep the minimum speed high enough that every fan spins (20–30% suits most fans)."
                      : "Most hubs pass on the speed of the fan in port 1 (often marked \"CPU\" or \"RPM\"). If that fan stops, LUMAIR still warns you."}>
                    <Segmented<"one" | "none"> value={ch?.hubRpm ?? "one"} onChange={(v) => editCh((c) => { c.hubRpm = v; })}
                      options={[{ value: "one", label: "One fan's speed" }, { value: "none", label: "No speed" }]} />
                  </Field>
                </>
              )}
            </>
          )}
          <Field label="Calibration"
            help={calibrating ? `${status.calibration!.message} (step ${status.calibration!.step} of ${status.calibration!.steps})`
              : cal ? `Calibrated ${new Date(cal.date).toLocaleDateString()}: up to ${Math.round(cal.maxRpm)} RPM, reliable from ${Math.round(cal.minStartPercent)}%, ${cal.canStop ? "can stop" : "does not stop"}.${cal.note && cal.responds !== false ? ` ${cal.note}` : ""}`
              : fan.isPump ? "Pumps are not calibrated."
              : fan.hubNoRpm ? "Needs a speed reading, which this hub doesn't provide."
              : hub ? "Measures the fan on the hub's speed port. A wider safety margin is added for the other fans."
              : "Measures the speed at each step from 100% down. Takes under a minute."}>
            {calibrating
              ? <Button size="sm" variant="danger" onClick={() => command("cancelCalibration")}>Stop</Button>
              : <Button size="sm" disabled={disabled || fan.isPump || fan.hubNoRpm || !!status.calibration} onClick={() => setConfirmCal(true)}>{cal ? "Recalibrate" : "Calibrate"}</Button>}
          </Field>
          {cal?.responds === false && !calibrating && (
            <div className="py-3"><Notice tone="warn" icon={<AlertTriangle size={16} />}><b>Doesn't respond to speed control.</b> {cal.note}</Notice></div>
          )}
          {cal && <CalibrationChart points={cal.points} />}
          <Field label="Sensor ID" help={<span className="font-mono text-[11px]">{fan.id}</span>}><span /></Field>
        </div>
      </Card>

      <Confirm open={confirmCal} onClose={() => setConfirmCal(false)} title="Calibrate this fan?"
        message={<>The fan steps from 100% down to its lowest speed, about 3 seconds per step. Your PC stays cooled by the other fans, and calibration stops by itself if the CPU gets hot.</>}
        confirm="Start calibration" onConfirm={() => command("calibrate", fan.id)} />
      <CopyDialog open={copyOpen} onClose={() => setCopyOpen(false)} from={fan} />
    </div>
  );
}

function CalibrationChart({ points }: { points: { percent: number; rpm: number }[] }) {
  const max = Math.max(1, ...points.map((p) => p.rpm));
  return (
    <div className="flex h-16 items-end gap-1 py-2">
      {points.map((p) => (
        <div key={p.percent} className="flex flex-1 flex-col items-center gap-1" title={`${p.percent}% → ${Math.round(p.rpm)} RPM`}>
          <div className="w-full rounded-sm bg-accent/60" style={{ height: `${(p.rpm / max) * 40}px` }} />
          <span className="text-[9.5px] text-faint">{p.percent}</span>
        </div>
      ))}
    </div>
  );
}

function CopyDialog({ open, onClose, from }: { open: boolean; onClose: () => void; from: FanStatus }) {
  const status = useStore((s) => s.status)!;
  const config = useStore((s) => s.config)!;
  const targets = useMemo(() => status.fans.filter((f) => f.id !== from.id && f.kind === from.kind && f.controllable && f.isPump === from.isPump), [status.fans, from]);
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => setPicked(targets.map((t) => t.id)), [open]);
  return (
    <Modal open={open} onClose={onClose} title="Copy settings"
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!picked.length} onClick={() => {
          updateConfig((c) => {
            const pr = activeProfile(c)!;
            const src = pr.fans.find((f) => f.id === from.id)!;
            for (const id of picked) {
              const i = pr.fans.findIndex((f) => f.id === id);
              if (i >= 0) pr.fans[i] = { ...structuredClone(src), id, tempSource: pr.fans[i].tempSource || src.tempSource };
            }
          });
          onClose();
        }}>Copy to {picked.length}</Button>
      </>}>
      <p className="mb-3 text-[12.5px] text-muted">Copies mode, curve and behavior from <b className="text-text">{channelName(config, from.id, from.name)}</b>. Only {from.kind === "Gpu" ? "graphics card" : "motherboard"} {from.isPump ? "pumps" : "fans"} can be picked.</p>
      {targets.length === 0 ? <Empty title="No similar fans to copy to" /> : targets.map((t) => (
        <label key={t.id} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-raised">
          <input type="checkbox" className="accent-[var(--c-accent)]" checked={picked.includes(t.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, t.id] : picked.filter((x) => x !== t.id))} />
          <span className="text-[13px]">{channelName(config, t.id, t.name)}</span>
        </label>
      ))}
    </Modal>
  );
}

function SafetyCard() {
  const config = useStore((s) => s.config)!;
  const c = config.cooling;
  const set = (m: (x: typeof c) => void) => updateConfig((cfg) => m(cfg.cooling), 300);
  return (
    <Card className="mt-4" title="Safety limits" icon={<ShieldAlert size={16} />} subtitle="These always win over curves and manual speeds.">
      <div className="grid grid-cols-2 gap-x-8 divide-line">
        <Field label="CPU critical temperature" help="Every CPU-following fan goes to 100% at or above this.">
          <NumberField label="CPU critical temperature" className="w-24" value={c.cpuCritical} min={60} max={105} unit="°C" onChange={(v) => set((x) => { x.cpuCritical = v; })} />
        </Field>
        <Field label="GPU critical temperature" help="Every GPU-following fan goes to 100% at or above this.">
          <NumberField label="GPU critical temperature" className="w-24" value={c.gpuCritical} min={60} max={95} unit="°C" onChange={(v) => set((x) => { x.gpuCritical = v; })} />
        </Field>
        <Field label="Pump minimum" help="A pump marked as a pump never runs slower than this.">
          <NumberField label="Pump minimum" className="w-24" value={c.pumpMinPercent} min={30} max={100} unit="%" onChange={(v) => set((x) => { x.pumpMinPercent = v; })} />
        </Field>
        <Field label="Return fans to BIOS on exit" help="When LUMAIR closes or crashes, the motherboard and driver take over again.">
          <Toggle checked={c.restoreOnExit} onChange={(v) => set((x) => { x.restoreOnExit = v; })} label="Return fans to BIOS on exit" />
        </Field>
      </div>
      <p className="mt-2 text-[12px] text-muted">If a temperature can't be read, any fan following it runs at 100% until the reading comes back.</p>
    </Card>
  );
}
