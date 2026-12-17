import { useEffect, useMemo, useState } from "react";
import { Cpu, Eye, Info, Layers, Lightbulb, Pause, Play, Plus, Sparkles, Trash2, Zap } from "lucide-react";
import { activeProfile, channelName, command, ledText, newId, updateConfig, useStore } from "../lib/store";
import { EFFECTS, css, effectInfo, hex, isHardware, pixel } from "../lib/effects";
import { temp as fmtTemp } from "../lib/format";
import type { AppConfig, EffectSettings, LightingSettings } from "../lib/types";
import { ColorPicker } from "../components/ColorPicker";
import { resolveRows } from "../components/LedPreview";
import { RgbStage, useScene } from "../components/RgbStudio";
import { StudioOverview, ZoneInspector, ZoneList, zoneState } from "../components/StudioPanel";
import { Badge, Button, Card, Confirm, cx, Empty, Field, IconButton, Modal, Notice, PageHeader, Segmented, Select, Slider, TextInput, Toggle } from "../components/ui";

function swatch(fx: EffectSettings) {
  const stops = Array.from({ length: 10 }, (_, i) => css(pixel(fx, (i + 0.5) / 10, i, 1.3, 55, 0.5) || 0x1b2230));
  return `linear-gradient(90deg, ${stops.join(",")})`;
}

/** Which effect object is being edited: the global one, or a group override. */
function target(l: LightingSettings, groupId: string | null): EffectSettings | undefined {
  if (l.sync || !groupId) return l.global;
  return l.groups.find((g) => g.groupId === groupId)?.effect;
}

export default function Lighting() {
  const status = useStore((s) => s.status);
  const config = useStore((s) => s.config);
  const [groupId, setGroupId] = useState<string | null>(null);
  const [colorIdx, setColorIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [groupEdit, setGroupEdit] = useState<string | "new" | null>(null);
  const [zoneSel, setZoneSel] = useState<string | null>(null);
  const scene = useScene(status?.zones ?? [], config?.channels ?? []);
  const names = useMemo(() => Object.fromEntries((status?.zones ?? []).map((z) => [z.id, channelName(config, z.id, z.name)])),
    [status?.zones, config]);
  if (!status || !config) return null;

  const prof = activeProfile(config)!;
  const l = prof.lighting;
  const gid = groupId ?? config.groups[0]?.id ?? null;
  const fx = target(l, gid);
  const info = fx ? effectInfo(fx.effect) : null;

  const editL = (m: (l: LightingSettings, c: AppConfig) => void, delay = 200) =>
    updateConfig((c) => { m(activeProfile(c)!.lighting, c); c.lightingManaged = true; }, delay);
  const editFx = (m: (fx: EffectSettings) => void, delay = 200) =>
    editL((ll) => {
      let t = target(ll, gid);
      if (!t && gid) { t = structuredClone(ll.global); ll.groups.push({ groupId: gid, effect: t }); }
      if (t) m(t);
    }, delay);

  const pickEffect = (e: EffectSettings["effect"]) => editFx((f) => {
    f.effect = e;
    const want = effectInfo(e).colors;
    while (f.colors.length < Math.min(want, 3)) f.colors.push(f.colors.length === 1 ? 0x06b6d4 : 0xec4899);
    setColorIdx((i) => Math.min(i, Math.max(0, f.colors.length - 1)));
  }, 0);

  const load = (status.metrics.find((x) => x.id === status.cpuLoadId)?.value ?? 0) / 100;
  const tempNow = status.metrics.find((x) => x.id === l.tempSource)?.value;
  const rows = resolveRows(l, config.groups, status.zones, (z) => channelName(config, z.id, z.name));
  const temps = status.metrics.filter((m) => m.kind === "temp");
  const selZone = status.zones.find((z) => z.id === zoneSel) ?? status.zones[0];
  const states = status.zones.map((z) => zoneState(z, status, config, l));
  const appliedN = states.filter((s) => s.tone === "ok").length;
  const overall = status.simulated
    ? { cls: "bg-warn/90 text-black", text: "Simulated hardware · no physical LEDs" }
    : !config.lightingManaged ? { cls: "bg-black/60 text-white/90", text: "Not applied · your lights are unchanged" }
    : !l.enabled ? { cls: "bg-black/60 text-white/90", text: "Lighting is off on your PC" }
    : appliedN > 0 ? { cls: "bg-ok/90 text-black", text: `Applied to ${appliedN} of ${status.zones.length} zone${status.zones.length === 1 ? "" : "s"}` }
    : { cls: "bg-black/60 text-white/90", text: "Nothing is applied to physical LEDs" };
  const hwAnimated = rows.some((r) => isHardware(r.fx.effect) && !["Off", "Static", "Temperature"].includes(r.fx.effect));

  return (
    <div>
      <PageHeader title="Lighting" subtitle={`Lighting for the ${prof.name} profile.`}
        actions={<>
          <span className="text-[12.5px] text-muted">Lighting</span>
          <Toggle checked={config.lightingManaged && l.enabled} onChange={(v) => editL((ll) => { ll.enabled = v; }, 0)} label="Lighting on" />
        </>} />

      {!config.lightingManaged && (
        <div className="mb-4">
          <Notice tone="info" icon={<Info size={18} />}
            action={<Button size="sm" variant="primary" onClick={() => editL(() => {}, 0)}>Apply this profile's lighting</Button>}>
            LUMAIR hasn't changed your lighting yet. Whatever your lights show now stays until you apply something here.
          </Notice>
        </div>
      )}

      {status.zones.length === 0 ? (
        <Card><Empty icon={<Lightbulb size={28} />} title="No RGB devices found">LUMAIR supports the ASUS Aura USB controller on your motherboard and ASUS graphics cards with ENE lighting.</Empty></Card>
      ) : (
        <div className="flex flex-col gap-4">
          <section className="overflow-hidden rounded-xl border border-line bg-card shadow-card">
            <header className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-accent/30 to-cyan/20 text-accent"><Sparkles size={16} /></span>
              <div className="min-w-0 flex-1">
                <h3 className="text-[14px] font-semibold">RGB Studio</h3>
                <p className="truncate text-[12px] text-muted">Click a lit part of the PC, or a zone on the right, to see its settings.</p>
              </div>
              <IconButton label={paused ? "Play preview" : "Pause preview"} onClick={() => setPaused(!paused)}>{paused ? <Play size={15} /> : <Pause size={15} />}</IconButton>
            </header>
            <div className="grid grid-cols-1 gap-4 border-t border-line p-4 xl:grid-cols-[minmax(0,1fr)_320px]">
              <div className="min-w-0">
                <div className="relative">
                  <RgbStage scene={scene} rows={rows} brightness={l.brightness} temp={tempNow ?? 45} load={load} paused={paused}
                    selected={selZone?.id ?? null} names={names} onSelect={setZoneSel} />
                  <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-white/90">
                      <Eye size={12} /> PREVIEW
                    </span>
                    {paused && <span className="rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white/80">Paused</span>}
                  </div>
                  <div className="pointer-events-none absolute bottom-3 right-3">
                    <span className={cx("inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold", overall.cls)}>{overall.text}</span>
                  </div>
                </div>
                <p className="mt-2 text-[11.5px] leading-snug text-faint">
                  The lit parts are your detected lighting zones, drawn with the same effect math the engine uses. The case, pump and memory are illustration, and where each zone sits in the picture is approximate.
                  {hwAnimated && " Effects marked ⚡ run inside the controller, so their timing on your PC can differ slightly."}
                </p>
              </div>
              <div className="flex min-w-0 flex-col gap-3">
                <StudioOverview zones={status.zones} rows={rows} l={l} fps={config.lightingGlobal.fps} />
                <ZoneList zones={status.zones} rows={rows} names={names} selected={selZone?.id ?? null} onSelect={setZoneSel} status={status} config={config} l={l} />
                {selZone && <ZoneInspector z={selZone} row={rows.find((r) => r.zone.id === selZone.id)} name={names[selZone.id] ?? selZone.name}
                  scene={scene} status={status} config={config} l={l} fps={config.lightingGlobal.fps} />}
              </div>
            </div>
          </section>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col gap-4">
            <Card title="Effect" subtitle={info ? info.desc : undefined}
              actions={!l.sync && gid ? <Badge tone="cyan">{config.groups.find((g) => g.id === gid)?.name}</Badge> : undefined}>
              {!fx ? (
                <Empty title="This group follows the main effect">
                  <Button className="mt-3" variant="primary" size="sm" onClick={() => editFx(() => {}, 0)}>Give it its own effect</Button>
                </Empty>
              ) : (
                <div className="grid grid-cols-3 gap-2 xl:grid-cols-5">
                  {[{ id: "Off", name: "Off", hardware: true } as const, ...EFFECTS].map((e) => {
                    const sample = { ...fx, effect: e.id };
                    return (
                      <button key={e.id} onClick={() => pickEffect(e.id)}
                        className={cx("rounded-lg border p-2 text-left transition-colors", fx.effect === e.id ? "border-accent bg-accent/10" : "border-line bg-raised/50 hover:border-line-strong")}>
                        <div className="h-6 rounded-md" style={{ background: e.id === "Off" ? "var(--c-raised)" : swatch(sample) }} />
                        <div className="mt-1.5 flex items-center gap-1">
                          <span className="flex-1 truncate text-[12px] font-medium">{e.name}</span>
                          {e.hardware ? <span title="Runs inside the controller: no CPU use"><Zap size={11} className="text-ok" /></span> : <span title="Rendered by the engine while active (tiny CPU use)"><Cpu size={11} className="text-faint" /></span>}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="mt-3 flex items-center gap-4 text-[11.5px] text-faint">
                <span className="flex items-center gap-1"><Zap size={11} className="text-ok" /> Runs in the controller, 0% CPU</span>
                <span className="flex items-center gap-1"><Cpu size={11} /> Per-LED, rendered by the engine only while shown</span>
              </div>
            </Card>

            <Card title="Devices and groups" icon={<Layers size={16} />}
              actions={<Segmented size="sm" value={l.sync ? "sync" : "groups"} onChange={(v) => editL((ll) => { ll.sync = v === "sync"; }, 0)}
                options={[{ value: "sync", label: "One effect everywhere" }, { value: "groups", label: "Per group" }]} />}>
              <div className="flex flex-col gap-1.5">
                {config.groups.map((g) => {
                  const own = l.groups.find((x) => x.groupId === g.id);
                  return (
                    <div key={g.id} onClick={() => !l.sync && setGroupId(g.id)}
                      className={cx("flex items-center gap-3 rounded-lg border px-3 py-2", !l.sync && "cursor-pointer", !l.sync && gid === g.id ? "border-accent/60 bg-accent/5" : "border-line")}>
                      <div className="h-4 w-10 shrink-0 rounded" style={{ background: own ? swatch(own.effect) : swatch(l.global) }} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium">{g.name}{g.builtIn && <span className="ml-2 text-[11px] text-faint">built-in</span>}</div>
                        <div className="truncate text-[11.5px] text-muted">{g.zoneIds.map((z) => { const zi = status.zones.find((x) => x.id === z); return zi ? channelName(config, zi.id, zi.name) : null; }).filter(Boolean).join(", ") || "No devices"}</div>
                      </div>
                      {!l.sync && (own ? <Badge tone="accent">{effectInfo(own.effect.effect).name}</Badge> : <Badge>Main effect</Badge>)}
                      {!l.sync && own && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); editL((ll) => { ll.groups = ll.groups.filter((x) => x.groupId !== g.id); }, 0); }}>Reset</Button>}
                      {!g.builtIn && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); setGroupEdit(g.id); }}>Edit</Button>}
                      {status.zones.length > 0 && g.zoneIds.length === 1 && (
                        <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); command("identifyZone", g.zoneIds[0]); }}>Identify</Button>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 flex items-center gap-2">
                <Button size="sm" icon={<Plus size={14} />} onClick={() => setGroupEdit("new")}>New group</Button>
                <span className="text-[11.5px] text-faint">{l.sync ? "Switch to Per group to give groups their own effect." : "Groups are checked top to bottom; a device uses the first group that has its own effect."}</span>
              </div>
            </Card>
          </div>

          <div className="flex flex-col gap-4">
            <Card title="Brightness">
              <Slider value={l.brightness} unit="%" label="All lighting" onChange={(v) => editL((ll) => { ll.brightness = v; }, 150)} />
            </Card>

            {fx && info && fx.effect !== "Off" && (
              <Card title={info.name}>
                {info.colors > 0 && (
                  <>
                    <div className="mb-3 flex flex-wrap items-center gap-1.5">
                      {fx.colors.slice(0, info.colors).map((c, i) => (
                        <button key={i} onClick={() => setColorIdx(i)} aria-label={`Color ${i + 1}: ${hex(c)}`}
                          className={cx("h-8 w-8 rounded-lg border-2 transition-transform", i === colorIdx ? "scale-110 border-white" : "border-transparent")} style={{ background: hex(c) }} />
                      ))}
                      {info.colors > 1 && fx.colors.length < info.colors && (
                        <IconButton label="Add color" onClick={() => { editFx((f) => { f.colors.push(f.colors[f.colors.length - 1] ?? 0xffffff); }, 0); setColorIdx(fx.colors.length); }}><Plus size={15} /></IconButton>
                      )}
                      {fx.colors.length > 1 && info.colors > 1 && (
                        <IconButton label="Remove selected color" onClick={() => { editFx((f) => { f.colors.splice(colorIdx, 1); }, 0); setColorIdx(Math.max(0, colorIdx - 1)); }}><Trash2 size={14} /></IconButton>
                      )}
                    </div>
                    <ColorPicker value={fx.colors[Math.min(colorIdx, fx.colors.length - 1)] ?? 0x8b5cf6}
                      onChange={(c) => editFx((f) => { f.colors[Math.min(colorIdx, f.colors.length - 1)] = c; }, 120)} />
                  </>
                )}
                {fx.effect === "Temperature" && (
                  <Field label="Follow" help={`Now ${fmtTemp(tempNow, config)}. Blue at 35 °C, red from 82 °C.`}>
                    <Select label="Temperature source" value={l.tempSource} onChange={(v) => editL((ll) => { ll.tempSource = v; }, 0)}
                      options={temps.map((t) => ({ value: t.id, label: t.name }))} />
                  </Field>
                )}
                <div className="mt-3 flex flex-col gap-3">
                  {info.uses.includes("speed") && <Slider label="Speed" value={fx.speed} onChange={(v) => editFx((f) => { f.speed = v; })} format={(v) => (fx.effect === "Gradient" && v === 0 ? "Still" : `${v}`)} />}
                  {info.uses.includes("intensity") && <Slider label={fx.effect === "Meteor" || fx.effect === "Comet" ? "Tail length" : "Intensity"} value={fx.intensity} onChange={(v) => editFx((f) => { f.intensity = v; })} />}
                  {info.uses.includes("smoothness") && <Slider label="Transition smoothness" value={fx.smoothness} onChange={(v) => editFx((f) => { f.smoothness = v; })} />}
                  {info.uses.includes("direction") && (
                    <div className="flex items-center justify-between">
                      <span className="text-[12.5px] text-muted">Direction</span>
                      <Segmented size="sm" value={String(fx.direction)} onChange={(v) => editFx((f) => { f.direction = Number(v); }, 0)}
                        options={[{ value: "0", label: "Forward" }, { value: "1", label: "Reverse" }]} />
                    </div>
                  )}
                </div>
              </Card>
            )}

            <Card title="Lighting performance">
              <Field label="Frames per second" help="Only used by per-LED effects. Lower uses less CPU.">
                <Select label="Frames per second" value={String(config.lightingGlobal.fps)} onChange={(v) => updateConfig((c) => { c.lightingGlobal.fps = Number(v); }, 0)}
                  options={[15, 20, 30, 45, 60].map((n) => ({ value: String(n), label: `${n} fps` }))} />
              </Field>
              <Field label="Save to controllers" help="Hardware effects keep showing from boot, even before LUMAIR starts.">
                <Toggle checked={config.lightingGlobal.saveToDevice} onChange={(v) => updateConfig((c) => { c.lightingGlobal.saveToDevice = v; }, 0)} label="Save to controllers" />
              </Field>
              {status.softwareEffectsRunning && <p className="mt-1 text-[12px] text-muted">A per-LED effect is running. Engine CPU use right now: {status.engineCpuPercent.toFixed(2)}%.</p>}
            </Card>
          </div>
        </div>
        </div>
      )}
      <GroupDialog id={groupEdit} onClose={() => setGroupEdit(null)} />
    </div>
  );
}

function GroupDialog({ id, onClose }: { id: string | "new" | null; onClose: () => void }) {
  const status = useStore((s) => s.status)!;
  const config = useStore((s) => s.config)!;
  const existing = id && id !== "new" ? config.groups.find((g) => g.id === id) : undefined;
  const [name, setName] = useState("");
  const [zones, setZones] = useState<string[]>([]);
  const [del, setDel] = useState(false);
  useEffect(() => { setName(existing?.name ?? "New group"); setZones(existing?.zoneIds ?? []); }, [id]);
  if (!id) return null;
  return (
    <>
      <Modal open onClose={onClose} title={existing ? "Edit group" : "New group"}
        footer={<>
          {existing && <Button variant="danger" onClick={() => setDel(true)}>Delete</Button>}
          <div className="flex-1" />
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!name.trim() || zones.length === 0} onClick={() => {
            updateConfig((c) => {
              if (existing) { const g = c.groups.find((x) => x.id === existing.id)!; g.name = name.trim(); g.zoneIds = zones; }
              else c.groups.push({ id: newId("group"), name: name.trim(), zoneIds: zones, builtIn: false });
            }, 0);
            onClose();
          }}>Save</Button>
        </>}>
        <TextInput label="Group name" value={name} onChange={setName} className="w-full" autoFocus />
        <div className="mt-3 text-[12px] text-muted">Devices in this group (the order sets the direction of moving effects)</div>
        <div className="mt-1.5 flex flex-col">
          {status.zones.map((z) => (
            <label key={z.id} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-raised">
              <input type="checkbox" className="accent-[var(--c-accent)]" checked={zones.includes(z.id)}
                onChange={(e) => setZones(e.target.checked ? [...zones, z.id] : zones.filter((x) => x !== z.id))} />
              <span className="flex-1 text-[13px]">{channelName(config, z.id, z.name)}</span>
              <span className="text-[11.5px] text-faint">{ledText(z)}</span>
              {zones.includes(z.id) && <span className="num text-[11px] text-accent">#{zones.indexOf(z.id) + 1}</span>}
            </label>
          ))}
        </div>
      </Modal>
      <Confirm open={del} onClose={() => setDel(false)} danger title="Delete group?" confirm="Delete"
        message="The devices stay; only the group and any effects assigned to it in profiles are removed."
        onConfirm={() => { updateConfig((c) => { c.groups = c.groups.filter((g) => g.id !== existing!.id); for (const p of c.profiles) p.lighting.groups = p.lighting.groups.filter((x) => x.groupId !== existing!.id); }, 0); onClose(); }} />
    </>
  );
}
