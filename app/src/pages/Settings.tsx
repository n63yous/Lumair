import { useRef, useState } from "react";
import { FileText, RefreshCw, RotateCcw, ShieldCheck, Wand2 } from "lucide-react";
import { call, pickSave, saveText } from "../lib/api";
import { checkForUpdates, command, navigate, openUpdateDialog, toast, updateConfig, useStore } from "../lib/store";
import { duration } from "../lib/format";
import type { AppConfig } from "../lib/types";
import { CoffeeButton } from "../components/Coffee";
import { Logo } from "../components/Shell";
import { Badge, Button, Card, Confirm, cx, Field, NumberField, PageHeader, Segmented, Select, Slider, Toggle } from "../components/ui";

const SECTIONS = ["General", "Appearance", "Devices", "Cooling", "Lighting", "Monitoring", "Notifications", "Profiles", "Firmware", "Advanced", "About"] as const;
const ACCENTS = ["#8B5CF6", "#06B6D4", "#3B82F6", "#22C55E", "#F59E0B", "#EF4444", "#EC4899"];

type Section = (typeof SECTIONS)[number];

/** One settings tab. Only the selected tab is shown, so each tab ends where its own settings end. */
function S({ id, cur, children, title }: { id: Section; cur: Section; title?: string; children: React.ReactNode }) {
  if (id !== cur) return null;
  return (
    <section id={`set-${id}`} className="lum-in">
      <Card title={title ?? id}><div className="divide-y divide-line">{children}</div></Card>
    </section>
  );
}

export default function Settings({ onRunSetup }: { onRunSetup: () => void }) {
  const config = useStore((s) => s.config);
  const status = useStore((s) => s.status);
  const update = useStore((s) => s.update);
  const [section, setSection] = useState<Section>("General");
  const [reset, setReset] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  if (!config || !status) return null;
  const set = (m: (c: AppConfig) => void, delay = 0) => updateConfig(m, delay);

  const go = (s: Section) => {
    setSection(s);
    scroller.current?.closest("main")?.scrollTo({ top: 0 });
  };

  const exportLog = async () => {
    const path = await pickSave("lumair-engine.log", "Log", ["log", "txt"]);
    if (!path) return;
    try { const r = await call("exportLog"); await saveText(path, r.text ?? ""); toast("success", "Log exported", path); }
    catch (e) { toast("error", "Export failed", String(e)); }
  };

  return (
    <div>
      <PageHeader title="Settings" />
      <div className="grid grid-cols-[180px_1fr] gap-6">
        <nav className="sticky top-0 flex flex-col gap-0.5 self-start">
          {SECTIONS.map((s) => (
            <button key={s} onClick={() => go(s)} aria-current={section === s ? "page" : undefined} className={cx("rounded-lg px-3 py-1.5 text-left text-[13px]", section === s ? "bg-raised font-medium text-text" : "text-muted hover:text-text")}>{s}</button>
          ))}
        </nav>
        <div ref={scroller} className="flex min-w-0 flex-col gap-4 pb-10">
          <S cur={section} id="General">
            <Field label="Start with Windows" help="The engine starts in the background at sign-in so your fan curves and lighting apply before you open this window.">
              <Toggle label="Start with Windows" checked={config.general.startWithWindows} onChange={(v) => set((c) => { c.general.startWithWindows = v; })} />
            </Field>
            <Field label="Reconnect devices automatically" help="Tries again every 10 seconds if a USB lighting controller stops responding.">
              <Toggle label="Reconnect automatically" checked={config.general.autoReconnect} onChange={(v) => set((c) => { c.general.autoReconnect = v; })} />
            </Field>
            <Field label="Closing this window" help="Closing the window always frees its memory. Fans and lighting keep running in the tray engine.">
              <Badge>Keeps running in tray</Badge>
            </Field>
            <Field label="Language"><Select label="Language" value="en" onChange={() => {}} options={[{ value: "en", label: "English" }]} /></Field>
          </S>

          <S cur={section} id="Appearance">
            <Field label="Theme">
              <Segmented value={config.appearance.theme} onChange={(v) => set((c) => { c.appearance.theme = v; })}
                options={[{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }, { value: "system", label: "System" }]} />
            </Field>
            <Field label="Accent color">
              <div className="flex gap-1.5">
                {ACCENTS.map((a) => (
                  <button key={a} aria-label={`Accent ${a}`} onClick={() => set((c) => { c.appearance.accent = a; })}
                    className={cx("h-6 w-6 rounded-full border-2", config.appearance.accent.toUpperCase() === a ? "border-text" : "border-transparent")} style={{ background: a }} />
                ))}
              </div>
            </Field>
            <Field label="Interface size">
              <Segmented value={String(config.appearance.scale)} onChange={(v) => set((c) => { c.appearance.scale = Number(v); })}
                options={[90, 100, 110, 125].map((n) => ({ value: String(n), label: `${n}%` }))} />
            </Field>
            <Field label="Animations" help="Reduced or off also lowers the window's GPU use.">
              <Segmented value={config.appearance.animations} onChange={(v) => set((c) => { c.appearance.animations = v; })}
                options={[{ value: "full", label: "Full" }, { value: "reduced", label: "Reduced" }, { value: "off", label: "Off" }]} />
            </Field>
            <Field label="Compact sidebar"><Toggle label="Compact sidebar" checked={config.appearance.compact} onChange={(v) => set((c) => { c.appearance.compact = v; })} /></Field>
            <Field label="Temperature unit">
              <Segmented value={config.appearance.useFahrenheit ? "f" : "c"} onChange={(v) => set((c) => { c.appearance.useFahrenheit = v === "f"; })}
                options={[{ value: "c", label: "°C" }, { value: "f", label: "°F" }]} />
            </Field>
          </S>

          <S cur={section} id="Devices">
            <Field label="Detected devices" help={`${status.devices.filter((d) => d.status === "connected").length} connected, ${status.devices.length} total.`}>
              <Button size="sm" onClick={() => navigate("hardware")}>Open Hardware</Button>
            </Field>
            <Field label="Search for devices again"><Button size="sm" icon={<RefreshCw size={14} />} onClick={() => command("refreshDevices")}>Refresh</Button></Field>
            <Field label="Released devices" help={config.releasedDevices.length ? config.releasedDevices.join(", ") : "None. LUMAIR controls every supported device."}><span /></Field>
          </S>

          <S cur={section} id="Cooling">
            <Field label="Start-up boost speed" help="Used for 2 seconds when a fan starts from a stop.">
              <NumberField label="Start-up boost speed" className="w-24" value={config.cooling.startBoostPercent} min={30} max={100} unit="%" onChange={(v) => set((c) => { c.cooling.startBoostPercent = v; })} />
            </Field>
            <Field label="Safety limits" help="Critical temperatures, pump minimum and what happens on exit.">
              <Button size="sm" onClick={() => navigate("cooling")}>Open Cooling</Button>
            </Field>
          </S>

          <S cur={section} id="Lighting">
            <Field label="Default brightness for new profiles">
              <div className="w-48"><Slider value={config.lightingGlobal.defaultBrightness} unit="%" onChange={(v) => set((c) => { c.lightingGlobal.defaultBrightness = v; }, 300)} /></div>
            </Field>
            <Field label="Save to controllers" help="Hardware effects stay after a restart, even before LUMAIR starts.">
              <Toggle label="Save to controllers" checked={config.lightingGlobal.saveToDevice} onChange={(v) => set((c) => { c.lightingGlobal.saveToDevice = v; })} />
            </Field>
            <Field label="Per-LED effect frame rate" help="Lower uses less CPU. 30 fps looks smooth.">
              <Select label="Frame rate" value={String(config.lightingGlobal.fps)} onChange={(v) => set((c) => { c.lightingGlobal.fps = Number(v); })}
                options={[15, 20, 30, 45, 60].map((n) => ({ value: String(n), label: `${n} fps` }))} />
            </Field>
          </S>

          <S cur={section} id="Monitoring">
            <Field label="Window refresh rate" help="How often this window asks for new readings. The engine is not affected.">
              <Select label="Window refresh rate" value={String(config.monitoring.pollMs)} onChange={(v) => set((c) => { c.monitoring.pollMs = Number(v); })}
                options={[{ value: "500", label: "0.5 s" }, { value: "1000", label: "1 s" }, { value: "2000", label: "2 s" }, { value: "5000", label: "5 s" }]} />
            </Field>
            <Field label="Record history" help="Keeps 24 hours of readings in memory (about 1 MB). Nothing is written to disk.">
              <Toggle label="Record history" checked={config.monitoring.historyEnabled} onChange={(v) => set((c) => { c.monitoring.historyEnabled = v; })} />
            </Field>
            <Field label="Background sample interval" help="While this window is closed.">
              <Select label="Background interval" value={String(config.monitoring.historyIntervalSec)} onChange={(v) => set((c) => { c.monitoring.historyIntervalSec = Number(v); })}
                options={[1, 2, 5, 10, 30, 60].map((n) => ({ value: String(n), label: `${n} s` }))} />
            </Field>
          </S>

          <S cur={section} id="Notifications">
            <Field label="High temperature warnings">
              <Toggle label="High temperature warnings" checked={config.notifications.highTemp} onChange={(v) => set((c) => { c.notifications.highTemp = v; })} />
            </Field>
            <Field label="CPU warning level"><NumberField label="CPU warning level" className="w-24" value={config.notifications.cpuWarn} min={50} max={105} unit="°C" onChange={(v) => set((c) => { c.notifications.cpuWarn = v; })} /></Field>
            <Field label="GPU warning level"><NumberField label="GPU warning level" className="w-24" value={config.notifications.gpuWarn} min={50} max={95} unit="°C" onChange={(v) => set((c) => { c.notifications.gpuWarn = v; })} /></Field>
            <Field label="Fan or pump stopped"><Toggle label="Fan failure" checked={config.notifications.fanFailure} onChange={(v) => set((c) => { c.notifications.fanFailure = v; })} /></Field>
            <Field label="Controller disconnected"><Toggle label="Controller disconnected" checked={config.notifications.controllerDisconnect} onChange={(v) => set((c) => { c.notifications.controllerDisconnect = v; })} /></Field>
            <Field label="Profile changes"><Toggle label="Profile changes" checked={config.notifications.profileChanges} onChange={(v) => set((c) => { c.notifications.profileChanges = v; })} /></Field>
            <Field label="Windows pop-ups" help="Show important alerts as Windows notifications from the tray, even with this window closed.">
              <Toggle label="Windows pop-ups" checked={config.notifications.trayPopups} onChange={(v) => set((c) => { c.notifications.trayPopups = v; })} />
            </Field>
          </S>

          <S cur={section} id="Profiles">
            <Field label="Manage profiles, start-up profile and automatic switching"><Button size="sm" onClick={() => navigate("profiles")}>Open Profiles</Button></Field>
          </S>

          <S cur={section} id="Firmware" title="Firmware and updates">
            <Field label="Firmware updates" help="LUMAIR does not flash firmware. Use ASUS's own tools for the motherboard and graphics card.">
              <Badge>Information only</Badge>
            </Field>
            <Field label="Check for updates"
              help="Once a day, the LUMAIR window asks GitHub whether there's a newer version. Nothing about you or your PC is sent, the background engine never goes online, and updates are only installed when you click Install, after their signature is checked.">
              <Toggle label="Check for updates" checked={config.general.checkForUpdates !== false} onChange={(v) => set((c) => { c.general.checkForUpdates = v; })} />
            </Field>
            <Field label="Version" help={update.info ? `LUMAIR ${update.info.version} is available.` : `You have ${status.version}.`}>
              {update.info
                ? <Button size="sm" variant="primary" onClick={() => openUpdateDialog(true)}>Update to {update.info.version}</Button>
                : <Button size="sm" icon={<RefreshCw size={14} className={update.checking ? "animate-spin" : undefined} />} disabled={update.checking} onClick={() => checkForUpdates(true)}>
                    {update.checking ? "Checking…" : "Check now"}
                  </Button>}
            </Field>
          </S>

          <S cur={section} id="Advanced">
            <Field label="Engine" help={`${status.version} · ${status.isAdmin ? "running as administrator" : "not running as administrator"}${status.simulated ? " · simulated hardware" : ""} · up ${duration(status.uptimeSec)}`}>
              <span className="num text-[12px] text-muted">{status.engineCpuPercent.toFixed(2)}% CPU · {status.engineMemoryMb.toFixed(1)} MB</span>
            </Field>
            <Field label="Engine log" help="Useful when something isn't detected."><Button size="sm" icon={<FileText size={14} />} onClick={exportLog}>Export log</Button></Field>
            <Field label="Setup wizard" help="Walk through first-time setup again."><Button size="sm" icon={<Wand2 size={14} />} onClick={onRunSetup}>Run setup</Button></Field>
            <Field label="Reset all settings" help="Every fan goes back to BIOS control; profiles, names and groups return to defaults. Lighting is left as it is.">
              <Button size="sm" variant="danger" icon={<RotateCcw size={14} />} onClick={() => setReset(true)}>Reset</Button>
            </Field>
          </S>

          {section === "About" && <section id="set-About" className="lum-in">
            <Card>
              <div className="flex items-center gap-4">
                <Logo size={44} />
                <div className="flex-1">
                  <div className="text-[16px] font-semibold tracking-[0.12em]">LUMAIR CONTROL CENTER</div>
                  <div className="text-[11.5px] tracking-[0.3em] text-faint">LIGHT. AIR. CONTROL.</div>
                  <div className="mt-1 text-[12px] text-muted">Version {status.version}</div>
                </div>
                <CoffeeButton />
              </div>
              <div className="mt-4 flex items-start gap-2 rounded-lg bg-raised px-3 py-2.5 text-[12px] leading-relaxed text-muted">
                <ShieldCheck size={16} className="mt-0.5 shrink-0 text-ok" />
                <span>No telemetry, no kernel driver of its own, no code injection into other programs. The only internet use is from this window: the optional update check, and downloading the official PawnIO driver when you press Install PawnIO (checked against a pinned SHA-256 before it runs). The engine never goes online. Hardware access goes through the signed PawnIO driver (motherboard fans), the NVIDIA driver (graphics card) and standard USB HID (lighting).</span>
              </div>
              <div className="mt-3 text-[11.5px] leading-relaxed text-faint">
                Uses LibreHardwareMonitor (MPL 2.0), PawnIO, Tauri, React, Recharts, Lucide icons and the Inter and Cookie fonts.
                ASUS, Aura and NVIDIA are trademarks of their owners. LUMAIR is not affiliated with them.
              </div>
            </Card>
          </section>}
        </div>
      </div>
      <Confirm open={reset} onClose={() => setReset(false)} danger title="Reset all settings?" confirm="Reset"
        message="Fans return to BIOS control and every setting returns to its default. Your current lighting stays until you change it."
        onConfirm={() => command("resetConfig", undefined, "Settings reset")} />
    </div>
  );
}
