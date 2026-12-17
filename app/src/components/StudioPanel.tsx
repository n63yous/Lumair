import type { ReactNode } from "react";
import { CircuitBoard, Cpu, Crosshair, Eye, Fan, Layers, Lightbulb, MonitorSpeaker, Settings2, Spline, Sun, Zap } from "lucide-react";
import { channelOf, command, ledText, navigate, updateConfig } from "../lib/store";
import { css, effectInfo, hex, isHardware, pixel } from "../lib/effects";
import type { AppConfig, DeviceGroup, EffectSettings, EngineStatus, LightingSettings, ZoneInfo } from "../lib/types";
import type { Row } from "./LedPreview";
import { zoneClass, visualOf, type Scene } from "./RgbStudio";
import { Badge, Button, cx, Segmented } from "./ui";

type Tone = "ok" | "warn" | "bad" | "neutral" | "accent" | "cyan";

/** What is really happening on a zone's physical LEDs, stated plainly. Never claims more than the engine has done. */
export function zoneState(z: ZoneInfo, status: EngineStatus, config: AppConfig, l: LightingSettings): { tone: Tone; label: string; detail: string } {
  const dev = status.devices.find((d) => d.rgbChannels.includes(z.id));
  if (dev?.simulated || status.simulated) return { tone: "warn", label: "Simulated", detail: "Simulated hardware: there are no physical LEDs behind this zone." };
  if (!z.connected) return { tone: "bad", label: "Disconnected", detail: "The controller isn't responding. The picture shows where it would be; nothing reaches the LEDs." };
  if (dev?.status === "released") return { tone: "neutral", label: "Released", detail: "LUMAIR has released this controller, so nothing is sent to it. Reconnect it on the Hardware page." };
  if (!config.lightingManaged) return { tone: "neutral", label: "Preview only", detail: "Not applied yet. Your lights keep showing whatever they showed before." };
  if (!l.enabled) return { tone: "neutral", label: "Lights off", detail: "Lighting is switched off, so these LEDs are dark." };
  return { tone: "ok", label: "Applied", detail: "This effect is running on the physical LEDs." };
}

/** One line for the whole picture: what really reaches the LEDs (Lighting page and Dashboard use the same wording). */
export function overallState(status: EngineStatus, config: AppConfig, l: LightingSettings): { cls: string; text: string } {
  const applied = status.zones.filter((z) => zoneState(z, status, config, l).tone === "ok").length;
  const n = status.zones.length;
  return status.simulated ? { cls: "bg-warn/90 text-black", text: "Simulated hardware · no physical LEDs" }
    : !config.lightingManaged ? { cls: "bg-black/60 text-white/90", text: "Not applied · your lights are unchanged" }
    : !l.enabled ? { cls: "bg-black/60 text-white/90", text: "Lighting is off on your PC" }
    : applied > 0 ? { cls: "bg-ok/90 text-black", text: `Applied to ${applied} of ${n} zone${n === 1 ? "" : "s"}` }
    : { cls: "bg-black/60 text-white/90", text: "Nothing is applied to physical LEDs" };
}

/** The labels laid over the studio picture: PREVIEW (always), Paused, and the overall state. */
export function StageBadges({ status, config, l, paused }: { status: EngineStatus; config: AppConfig; l: LightingSettings; paused?: boolean }) {
  const overall = overallState(status, config, l);
  return (
    <>
      <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-white/90">
          <Eye size={12} /> PREVIEW
        </span>
        {paused && <span className="rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white/80">Paused</span>}
      </div>
      <div className="pointer-events-none absolute bottom-3 right-3">
        <span className={cx("inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold", overall.cls)}>{overall.text}</span>
      </div>
    </>
  );
}

const kindIcon = (z: ZoneInfo, size = 15) => {
  const c = zoneClass(z);
  return c === "gpu" ? <MonitorSpeaker size={size} /> : c === "board" ? <CircuitBoard size={size} /> : <Lightbulb size={size} />;
};

/** The effect a zone uses and where it comes from (main effect or a group's own). */
function effectSource(z: ZoneInfo, l: LightingSettings, groups: DeviceGroup[]): string {
  if (l.sync) return "Main effect";
  for (const g of groups) {
    if (!g.zoneIds.includes(z.id)) continue;
    if (l.groups.some((x) => x.groupId === g.id)) return `${g.name} group`;
  }
  return "Main effect";
}

const swatch = (fx: EffectSettings) =>
  `linear-gradient(90deg, ${Array.from({ length: 8 }, (_, i) => css(pixel(fx, (i + 0.5) / 8, i, 1.3, 55, 0.5) || 0x1b2230)).join(",")})`;

function Tile({ icon, label, value, sub }: { icon: ReactNode; label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-raised/40 px-2.5 py-2">
      <div className="flex items-center gap-1.5 text-[11px] text-muted">{icon}{label}</div>
      <div className="num mt-0.5 text-[15px] font-semibold leading-tight">{value}</div>
      {sub && <div className="truncate text-[10.5px] text-faint">{sub}</div>}
    </div>
  );
}

/** Compact hardware overview: zones, LEDs, brightness and where the effect runs. */
export function StudioOverview({ zones, rows, l, fps }: { zones: ZoneInfo[]; rows: Row[]; l: LightingSettings; fps: number }) {
  const live = zones.filter((z) => z.connected);
  const leds = live.reduce((a, z) => a + (z.hubFans > 1 && z.ledsPerFan > 0 ? z.hubFans * z.ledsPerFan : z.ledCount), 0);
  const perLed = rows.some((r) => r.fx.effect !== "Off" && !isHardware(r.fx.effect));
  return (
    <div className="grid grid-cols-2 gap-2">
      <Tile icon={<Layers size={12} />} label="Zones" value={`${live.length}/${zones.length}`} sub="connected" />
      <Tile icon={<Lightbulb size={12} />} label="LEDs" value={leds} sub="configured" />
      <Tile icon={<Sun size={12} />} label="Brightness" value={l.enabled ? `${l.brightness}%` : "Off"} sub="all lighting" />
      <Tile icon={perLed ? <Cpu size={12} /> : <Zap size={12} />} label="Runs" value={perLed ? `${fps} fps` : "0% CPU"}
        sub={perLed ? "per-LED, by the engine" : "inside the controllers"} />
    </div>
  );
}

/** Selectable list of every lighting zone. */
export function ZoneList({ zones, rows, names, selected, onSelect, status, config, l }:
  { zones: ZoneInfo[]; rows: Row[]; names: Record<string, string>; selected: string | null; onSelect: (id: string) => void;
    status: EngineStatus; config: AppConfig; l: LightingSettings }) {
  return (
    <div className="flex flex-col gap-1" role="listbox" aria-label="Lighting zones">
      {zones.map((z) => {
        const row = rows.find((r) => r.zone.id === z.id);
        const st = zoneState(z, status, config, l);
        const sel = z.id === selected;
        return (
          <button key={z.id} role="option" aria-selected={sel} onClick={() => onSelect(z.id)}
            className={cx("flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors",
              sel ? "border-accent/60 bg-accent/10" : "border-transparent hover:border-line hover:bg-raised/50")}>
            <span className={cx("shrink-0", sel ? "text-accent" : "text-muted")}>{kindIcon(z)}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12.5px] font-medium">{names[z.id]}</span>
              <span className="block truncate text-[11px] text-faint">{ledText(z)}</span>
            </span>
            <span className="h-2.5 w-8 shrink-0 rounded-full transition-[background] duration-300"
              style={{ background: row && row.fx.effect !== "Off" ? swatch(row.fx) : "var(--c-raised)" }} />
            <span className={cx("h-2 w-2 shrink-0 rounded-full", st.tone === "ok" ? "bg-ok" : st.tone === "bad" ? "bg-bad" : st.tone === "warn" ? "bg-warn" : "bg-faint")}
              title={st.label} />
          </button>
        );
      })}
    </div>
  );
}

function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-[11.5px] text-faint">{label}</dt>
      <dd className="min-w-0 text-[12.5px]">{children}</dd>
    </>
  );
}

/** Configuration of the selected zone. */
export function ZoneInspector({ z, row, name, scene, status, config, l, fps }:
  { z: ZoneInfo; row?: Row; name: string; scene: Scene; status: EngineStatus; config: AppConfig; l: LightingSettings; fps: number }) {
  const st = zoneState(z, status, config, l);
  const fx = row?.fx;
  const info = fx ? effectInfo(fx.effect) : null;
  const dev = status.devices.find((d) => d.rgbChannels.includes(z.id));
  const ch = config.channels.find((c) => c.id === z.id);
  const isArgb = zoneClass(z) === "argb";
  const colors = fx && info && info.colors > 0 ? fx.colors.slice(0, info.colors) : [];
  const drawnAs = visualOf(z, ch);
  const notDrawn = scene.hidden.includes(z.id);

  return (
    <div className="rounded-xl border border-line bg-raised/30 p-3">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/12 text-accent">{kindIcon(z, 16)}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold">{name}</div>
          <div className="truncate text-[11.5px] text-muted">{dev ? dev.name : "Lighting zone"}</div>
        </div>
        <Badge tone={st.tone}>{st.label}</Badge>
      </div>
      <p className="mt-2 text-[11.5px] leading-snug text-muted">{st.detail}</p>

      <dl className="mt-3 grid grid-cols-[84px_1fr] items-center gap-x-3 gap-y-2">
        <Prop label="LEDs">
          {ledText(z)}
          {z.hubFans > 1 && <span className="text-faint"> · {z.repeat ? "every fan the same" : "flowing across fans"}</span>}
        </Prop>
        <Prop label="Effect">
          {fx && info ? <span className="flex items-center gap-1.5">
            <span className="font-medium">{fx.effect === "Off" ? "Off" : info.name}</span>
            {fx.effect !== "Off" && (isHardware(fx.effect)
              ? <span title="Runs inside the controller: no CPU use"><Zap size={11} className="text-ok" /></span>
              : <span title={`Rendered by the engine at ${fps} fps while active`}><Cpu size={11} className="text-faint" /></span>)}
            <span className="truncate text-[11px] text-faint">· {effectSource(z, l, config.groups)}</span>
          </span> : <span className="text-faint">Not available while disconnected</span>}
        </Prop>
        <Prop label={colors.length > 1 ? "Colors" : "Color"}>
          {colors.length > 0 ? (
            <span className="flex flex-wrap gap-1.5">
              {colors.map((c, i) => (
                <span key={i} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card px-1.5 py-0.5">
                  <span className="h-3 w-3 rounded-sm transition-[background] duration-300" style={{ background: hex(c), boxShadow: `0 0 8px ${hex(c)}80` }} />
                  <span className="num text-[11.5px]">{hex(c)}</span>
                </span>
              ))}
            </span>
          ) : <span className="text-muted">{fx?.effect === "Temperature" ? "Follows the temperature" : fx?.effect === "Off" ? "None" : "Full spectrum"}</span>}
        </Prop>
        <Prop label="Brightness">
          <span className="flex items-center gap-2">
            <span className="h-1.5 w-24 overflow-hidden rounded-full bg-raised"><span className="block h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${l.enabled ? l.brightness : 0}%` }} /></span>
            <span className="num">{l.enabled ? `${l.brightness}%` : "Off"}</span>
          </span>
        </Prop>
        {fx && info?.uses.includes("speed") && <Prop label="Speed"><span className="num">{fx.speed}</span></Prop>}
        {fx && info?.uses.includes("direction") && <Prop label="Direction">{fx.direction ? "Reverse" : "Forward"}</Prop>}
        {isArgb && (
          <Prop label="Shown as">
            <Segmented size="sm" value={ch?.visual ?? "auto"}
              onChange={(v) => updateConfig((c) => { channelOf(c, z.id).visual = v; }, 0)}
              options={[
                { value: "auto", label: "Auto", title: z.hubFans > 1 ? "Fans, because a hub is set up" : "A strip, unless a hub is set up" },
                { value: "fans", label: <span className="flex items-center gap-1"><Fan size={12} />Fans</span> },
                { value: "strip", label: <span className="flex items-center gap-1"><Spline size={12} />Strip</span> },
              ]} />
          </Prop>
        )}
      </dl>
      {isArgb && <p className="mt-1.5 text-[11px] text-faint">"Shown as" only changes this picture{drawnAs === "fans" && z.hubFans <= 1 ? ". Set up an ARGB hub on the Hardware page to draw several fans" : ""}.</p>}
      {notDrawn && <p className="mt-1.5 text-[11px] text-warn">There's no free spot for this zone in the picture, so it's only listed here.</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" icon={<Crosshair size={13} />} disabled={!z.connected || st.label === "Released"}
          title="Flashes the real LEDs white for a moment so you can find them" onClick={() => command("identifyZone", z.id, "Flashing it white on your PC")}>Identify on PC</Button>
        {isArgb && <Button size="sm" variant="ghost" icon={<Settings2 size={13} />} onClick={() => navigate("hardware")}>LED count and hub</Button>}
      </div>
    </div>
  );
}

