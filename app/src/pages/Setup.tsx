import { useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Droplets, Fan, Lightbulb, ShieldCheck, Sparkles } from "lucide-react";
import { channelOf, channelName, command, updateConfig, useStore } from "../lib/store";
import { effectInfo } from "../lib/effects";
import type { AppConfig, Effect } from "../lib/types";
import { CoffeeButton } from "../components/Coffee";
import { LedPreview, resolveRows } from "../components/LedPreview";
import { FullLogo } from "../components/Shell";
import { Badge, Button, cx, Notice, TextInput, Toggle } from "../components/ui";
import { PawnioButton } from "../components/PawnioButton";

const STEPS = ["Welcome", "Hardware", "Fans", "Cooling", "Lighting", "Done"] as const;
const COOLING = [
  { id: "custom", title: "Leave fans as they are", desc: "Your BIOS and graphics driver keep control. You can set curves later.", tag: "Safest start" },
  { id: "silent", title: "Silent", desc: "Quiet. Lets parts run a little warmer." },
  { id: "productivity", title: "Balanced", desc: "A good mix of noise and temperature." },
  { id: "gaming", title: "Performance", desc: "Cooler under load, more audible." },
];
const LIGHT: { id: "keep" | Effect; title: string }[] = [
  { id: "keep", title: "Keep my current lighting" },
  { id: "Static", title: "Static violet" },
  { id: "RainbowWave", title: "Rainbow wave" },
  { id: "Breathing", title: "Breathing cyan" },
  { id: "Aurora", title: "Aurora" },
];

export default function Setup({ onDone }: { onDone: () => void }) {
  const status = useStore((s) => s.status)!;
  const config = useStore((s) => s.config)!;
  const [step, setStep] = useState(0);
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(status.fans.map((f) => [f.id, channelName(config, f.id, f.name)])));
  const [pumps, setPumps] = useState<Record<string, boolean>>(() => Object.fromEntries(status.fans.map((f) => [f.id, f.isPump])));
  const [cooling, setCooling] = useState(config.activeProfileId === "custom" ? "custom" : config.activeProfileId);
  const [light, setLight] = useState<"keep" | Effect>(config.lightingManaged ? (config.profiles.find((p) => p.id === config.activeProfileId)?.lighting.global.effect ?? "keep") : "keep");
  const [autostart, setAutostart] = useState(config.general.startWithWindows);

  const previewProfile = useMemo(() => {
    const p = structuredClone(config.profiles.find((x) => x.id === cooling) ?? config.profiles[0]);
    if (light !== "keep") {
      p.lighting.enabled = true; p.lighting.sync = true; p.lighting.brightness = 100;
      p.lighting.global = { ...p.lighting.global, effect: light, speed: 45, colors: light === "Breathing" ? [0x06b6d4] : light === "Aurora" ? [0x8b5cf6, 0x06b6d4, 0x22c55e] : [0x8b5cf6, 0x06b6d4] };
    }
    return p;
  }, [cooling, light, config.profiles]);

  const finish = () => {
    updateConfig((c: AppConfig) => {
      for (const f of status.fans) {
        const ch = channelOf(c, f.id);
        ch.name = (names[f.id] ?? "").trim();
        ch.isPump = !!pumps[f.id];
      }
      c.activeProfileId = c.profiles.some((p) => p.id === cooling) ? cooling : c.profiles[0].id;
      if (light !== "keep") {
        const p = c.profiles.find((x) => x.id === c.activeProfileId)!;
        p.lighting = previewProfile.lighting;
        c.lightingManaged = true;
      }
      c.general.startWithWindows = autostart;
      c.setupDone = true;
    }, 0);
    onDone();
  };

  const conflicts = status.conflicts;
  const rows = resolveRows(previewProfile.lighting, config.groups, status.zones, (z) => channelName(config, z.id, z.name));

  return (
    <div className="flex h-full items-center justify-center overflow-auto bg-base p-8">
      <div className="lum-in w-full max-w-[760px] rounded-2xl border border-line bg-panel shadow-2xl">
        <div className="flex items-center gap-2 border-b border-line px-6 py-3">
          {STEPS.map((s, i) => (
            <div key={s} className="flex items-center gap-2">
              <span className={cx("flex h-5 w-5 items-center justify-center rounded-full text-[10.5px] font-semibold", i < step ? "bg-accent text-white" : i === step ? "border-2 border-accent text-accent" : "bg-raised text-faint")}>
                {i < step ? <Check size={11} /> : i + 1}
              </span>
              <span className={cx("text-[12px]", i === step ? "font-medium" : "text-faint")}>{s}</span>
              {i < STEPS.length - 1 && <span className="mx-1 h-px w-5 bg-line-strong" />}
            </div>
          ))}
        </div>

        <div className="min-h-[400px] px-8 py-7">
          {step === 0 && (
            <div className="flex flex-col items-center text-center">
              <FullLogo size={168} />
              <h1 className="sr-only">LUMAIR Control Center</h1>
              <div className="mt-3 text-[12px] tracking-[0.4em] text-muted">LIGHT. AIR. CONTROL.</div>
              <p className="mt-5 max-w-md text-[13.5px] leading-relaxed text-muted">
                One place for your fans, pump and RGB lighting. Setup takes about a minute. Nothing changes on your PC until you finish, and you can change everything later.
              </p>
              <div className="mt-5 grid w-full max-w-lg grid-cols-3 gap-2 text-left text-[12px]">
                {[
                  { i: <ShieldCheck size={16} className="text-ok" />, t: "Safe with anti-cheat and antivirus", d: "No injection, no hidden network use, no driver of its own." },
                  { i: <Fan size={16} className="text-accent" />, t: "Fail-safe cooling", d: "Fans go to the BIOS if LUMAIR stops." },
                  { i: <Sparkles size={16} className="text-cyan" />, t: "Featherweight", d: "Tray engine uses a few MB of RAM." },
                ].map((x) => (
                  <div key={x.t} className="rounded-xl bg-raised p-3">{x.i}<div className="mt-1.5 font-medium">{x.t}</div><div className="mt-0.5 text-muted">{x.d}</div></div>
                ))}
              </div>
              <div className="mt-6 flex flex-col items-center gap-2">
                <p className="text-[12px] text-muted">LUMAIR is free. If it helps you, you can support it here:</p>
                <CoffeeButton />
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <h2 className="text-[18px] font-semibold">Here's what LUMAIR found</h2>
              <p className="mt-1 text-[13px] text-muted">{status.simulated ? "This is simulated hardware for testing." : "Only devices LUMAIR knows how to talk to safely are listed."}</p>
              <div className="mt-4 flex flex-col gap-2">
                {status.devices.map((d) => (
                  <div key={d.id} className="flex items-center gap-3 rounded-xl border border-line bg-card px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium">{d.name}</div>
                      <div className="text-[11.5px] text-muted">{[d.model, d.connection].filter(Boolean).join(" · ")}</div>
                    </div>
                    <Badge tone={d.status === "connected" ? "ok" : "warn"}>{d.status}</Badge>
                  </div>
                ))}
              </div>
              {!status.isAdmin && !status.simulated && (
                <div className="mt-3"><Notice icon={<AlertTriangle size={18} />}>The engine isn't running as administrator, so motherboard fans can't be controlled yet. The installer sets this up for you.</Notice></div>
              )}
              {status.devices.some((d) => d.action === "pawnio") && (
                <div className="mt-3">
                  <Notice icon={<AlertTriangle size={18} />} action={<PawnioButton />}>
                    <b>One driver is missing.</b> Motherboard fans and CPU sensors need PawnIO, a free signed driver that's safe with anti-cheat. LUMAIR downloads the official release, checks it and installs it for you.
                  </Notice>
                </div>
              )}
              {conflicts.map((c) => (
                <div key={c.id} className="mt-3">
                  <Notice icon={<AlertTriangle size={18} />} action={c.canResolve ? <Button size="sm" onClick={() => command("resolve", c.id, `${c.name} stopped`)}>Stop it</Button> : undefined}>
                    <b>{c.name} is running.</b> {c.description}
                  </Notice>
                </div>
              ))}
            </div>
          )}

          {step === 2 && (
            <div>
              <h2 className="text-[18px] font-semibold">Name your fans</h2>
              <p className="mt-1 text-[13px] text-muted">Clear names make the rest easy. Mark the AIO pump so it's never slowed down too far or stopped.</p>
              <div className="mt-4 flex max-h-[290px] flex-col gap-1.5 overflow-auto pr-1">
                {status.fans.map((f) => (
                  <div key={f.id} className="flex items-center gap-3 rounded-xl border border-line bg-card px-3 py-2">
                    {pumps[f.id] ? <Droplets size={16} className="text-cyan" /> : <Fan size={16} className="text-muted" />}
                    <TextInput label="Fan name" value={names[f.id] ?? ""} placeholder={f.name} className="flex-1" onChange={(v) => setNames({ ...names, [f.id]: v })} />
                    <span className="num w-20 text-right text-[12px] text-muted">{f.rpm === undefined ? "—" : `${Math.round(f.rpm)} RPM`}</span>
                    <label className="flex items-center gap-2 text-[12px] text-muted">
                      <Toggle label="Pump" checked={!!pumps[f.id]} onChange={(v) => setPumps({ ...pumps, [f.id]: v })} disabled={f.kind === "Gpu"} /> Pump
                    </label>
                  </div>
                ))}
                {status.fans.length === 0 && <p className="text-[13px] text-muted">No fans were found. You can still use lighting.</p>}
              </div>
            </div>
          )}

          {step === 3 && (
            <div>
              <h2 className="text-[18px] font-semibold">How should your PC sound?</h2>
              <p className="mt-1 text-[13px] text-muted">This picks a starting profile. Safety limits always apply: any fan goes to 100% if its part gets too hot.</p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                {COOLING.map((c) => (
                  <button key={c.id} onClick={() => setCooling(c.id)}
                    className={cx("rounded-xl border p-4 text-left transition-colors", cooling === c.id ? "border-accent bg-accent/10" : "border-line bg-card hover:border-line-strong")}>
                    <div className="flex items-center gap-2"><span className="text-[14px] font-semibold">{c.title}</span>{c.tag && <Badge tone="ok">{c.tag}</Badge>}</div>
                    <div className="mt-1 text-[12.5px] text-muted">{c.desc}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 4 && (
            <div>
              <h2 className="text-[18px] font-semibold">Lighting</h2>
              <p className="mt-1 text-[13px] text-muted">LUMAIR leaves your lights alone unless you choose an effect.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {LIGHT.map((l) => (
                  <button key={l.id} onClick={() => setLight(l.id)}
                    className={cx("rounded-lg border px-3 py-2 text-[13px]", light === l.id ? "border-accent bg-accent/10 font-medium" : "border-line bg-card hover:border-line-strong")}>{l.title}</button>
                ))}
              </div>
              <div className="mt-4 rounded-xl border border-line bg-card p-4">
                {light === "keep" ? (
                  <div className="flex items-center gap-3 text-[13px] text-muted"><Lightbulb size={18} /> Your lighting stays exactly as it is now.</div>
                ) : status.zones.length ? (
                  <>
                    <LedPreview rows={rows} brightness={100} temp={45} load={0.3} />
                    <div className="mt-2 text-[11.5px] text-faint">Preview of {effectInfo(light).name}. Applied when you finish.</div>
                  </>
                ) : <div className="text-[13px] text-muted">No RGB devices were found.</div>}
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="flex flex-col items-center text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-ok/15 text-ok"><Check size={28} /></div>
              <h2 className="mt-4 text-[20px] font-semibold">You're all set</h2>
              <p className="mt-2 max-w-md text-[13px] leading-relaxed text-muted">
                LUMAIR keeps running quietly in the tray, next to the clock. Right-click its icon to switch profiles or turn lighting off. Closing this window doesn't stop your fan curves or lighting.
              </p>
              <label className="mt-5 flex items-center gap-3 rounded-xl border border-line bg-card px-4 py-3 text-[13px]">
                <Toggle label="Start with Windows" checked={autostart} onChange={setAutostart} />
                Start LUMAIR with Windows
              </label>
              <div className="mt-6 flex flex-col items-center gap-2">
                <p className="text-[12px] text-muted">Enjoying LUMAIR? A coffee keeps it going.</p>
                <CoffeeButton />
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-line px-6 py-3">
          {step > 0 && <Button variant="ghost" icon={<ArrowLeft size={14} />} onClick={() => setStep(step - 1)}>Back</Button>}
          <div className="flex-1" />
          {step === 0 && <Button variant="ghost" onClick={() => { updateConfig((c) => { c.setupDone = true; }, 0); onDone(); }}>Skip setup</Button>}
          {step < STEPS.length - 1
            ? <Button variant="primary" onClick={() => setStep(step + 1)}>{step === 0 ? "Get started" : "Next"} <ArrowRight size={14} /></Button>
            : <Button variant="primary" onClick={finish}>Finish</Button>}
        </div>
      </div>
    </div>
  );
}
