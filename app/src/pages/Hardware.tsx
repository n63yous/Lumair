import { useState } from "react";
import { AlertTriangle, Cpu, Crosshair, Fan, FlaskConical, HardDrive, Lightbulb, MonitorSpeaker, Pencil, RefreshCw, Unplug, Plug } from "lucide-react";
import { channelName, command, updateConfig, useStore } from "../lib/store";
import { rpm } from "../lib/format";
import type { DeviceInfo } from "../lib/types";
import { Badge, Button, Card, Confirm, cx, Empty, IconButton, Notice, NumberField, PageHeader, TextInput } from "../components/ui";

const kindIcon = (k: string) =>
  k === "gpu" ? <MonitorSpeaker size={18} /> : k === "cpu" ? <Cpu size={18} /> : k === "rgb-controller" ? <Lightbulb size={18} /> : k === "fan-controller" ? <Fan size={18} /> : <HardDrive size={18} />;

const statusTone = (s: string) => (s === "connected" ? "ok" : s === "released" ? "neutral" : s === "unavailable" ? "warn" : "bad") as "ok" | "neutral" | "warn" | "bad";

export default function Hardware() {
  const status = useStore((s) => s.status);
  const [resolve, setResolve] = useState<string | null>(null);
  if (!status) return null;
  const conflict = status.conflicts.find((c) => c.id === resolve);
  return (
    <div>
      <PageHeader title="Hardware" subtitle="Everything LUMAIR detected, what it can do, and how it's connected."
        actions={<Button icon={<RefreshCw size={14} />} onClick={() => command("refreshDevices")}>Refresh detection</Button>} />

      <div className="flex flex-col gap-3">
        {status.conflicts.map((c) => (
          <Notice key={c.id} icon={<AlertTriangle size={18} />}
            action={c.canResolve ? <Button size="sm" onClick={() => setResolve(c.id)}>Stop it</Button> : undefined}>
            <b>{c.name} is running.</b> {c.description}
          </Notice>
        ))}
        {status.warnings.map((w) => <Notice key={w} icon={<AlertTriangle size={18} />}>{w}</Notice>)}
      </div>

      <div className={cx("grid grid-cols-1 gap-4 xl:grid-cols-2", (status.conflicts.length || status.warnings.length) && "mt-4")}>
        {status.devices.length === 0 ? <Card><Empty title="No devices found" /></Card> : status.devices.map((d) => <DeviceCard key={d.id} d={d} />)}
      </div>

      <Card className="mt-4" title="Firmware and updates">
        <p className="text-[12.5px] leading-relaxed text-muted">
          LUMAIR never flashes firmware. Updating controller or graphics card firmware with the wrong tool can permanently damage it, so use the manufacturer's own updater (ASUS for the motherboard and the graphics card).
          Firmware versions are shown on each device above when the device reports them.
        </p>
      </Card>

      <Confirm open={!!conflict} onClose={() => setResolve(null)} title={`Stop ${conflict?.name ?? ""}?`} confirm="Stop and disable"
        message={<>LUMAIR will stop <b>{conflict?.name}</b> and set its background service to not start automatically, so the two programs don't fight over your fans or lights. Nothing is uninstalled. You can turn it back on at any time from its own settings or Windows Services.</>}
        onConfirm={() => conflict && command("resolve", conflict.id, `${conflict.name} stopped`)} />
    </div>
  );
}

function DeviceCard({ d }: { d: DeviceInfo }) {
  const status = useStore((s) => s.status)!;
  const config = useStore((s) => s.config)!;
  const [release, setRelease] = useState(false);
  const fans = status.fans.filter((f) => d.fanChannels.includes(f.id));
  const zones = status.zones.filter((z) => d.rgbChannels.includes(z.id));
  return (
    <Card pad={false}>
      <div className="flex items-start gap-3 px-4 pt-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-raised text-accent">{kindIcon(d.kind)}</div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[14px] font-semibold">{d.name}</h3>
            <Badge tone={statusTone(d.status)}>{d.status}</Badge>
            {d.simulated && <Badge tone="warn"><FlaskConical size={11} /> Simulated</Badge>}
          </div>
          <div className="mt-0.5 text-[12px] text-muted">{[d.manufacturer, d.model].filter(Boolean).join(" · ")}</div>
        </div>
        {d.canRelease && (d.status === "released"
          ? <Button size="sm" icon={<Plug size={14} />} onClick={() => command("reconnectDevice", d.id)}>Reconnect</Button>
          : <Button size="sm" variant="ghost" icon={<Unplug size={14} />} onClick={() => setRelease(true)}>Release</Button>)}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 px-4 pt-3 text-[12px]">
        {d.connection && <><dt className="text-faint">Connection</dt><dd className="truncate">{d.connection}</dd></>}
        {d.firmware && <><dt className="text-faint">Firmware</dt><dd className="truncate font-mono text-[11.5px]">{d.firmware}</dd></>}
      </dl>
      {d.features.length > 0 && (
        <div className="flex flex-wrap gap-1 px-4 pt-3">{d.features.map((f) => <span key={f} className="rounded-md bg-raised px-1.5 py-0.5 text-[11px] text-muted">{f}</span>)}</div>
      )}
      {d.notes && <p className="px-4 pt-2 text-[12px] leading-snug text-muted">{d.notes}</p>}

      {(fans.length > 0 || zones.length > 0) && (
        <div className="mt-3 divide-y divide-line border-t border-line">
          {fans.map((f) => (
            <div key={f.id} className="flex items-center gap-3 px-4 py-2 text-[12.5px]">
              <Fan size={14} className="text-muted" />
              <span className="min-w-0 flex-1 truncate">{channelName(config, f.id, f.name)}{f.isPump && <span className="ml-2 text-[11px] text-cyan">pump</span>}</span>
              <span className="num text-muted">{rpm(f.rpm)}</span>
              <span className={cx("w-24 text-right text-[11.5px]", f.controllable ? "text-ok" : "text-faint")}>{f.controllable ? "Controllable" : "Read only"}</span>
            </div>
          ))}
          {zones.map((z) => <ZoneRow key={z.id} id={z.id} />)}
        </div>
      )}
      <div className="h-3" />
      <Confirm open={release} onClose={() => setRelease(false)} title={`Release ${d.name}?`} confirm="Release"
        message="LUMAIR stops sending anything to this device until you reconnect it, so another program can control it. Its lights keep their last state."
        onConfirm={() => command("releaseDevice", d.id)} />
    </Card>
  );
}

function ZoneRow({ id }: { id: string }) {
  const status = useStore((s) => s.status)!;
  const config = useStore((s) => s.config)!;
  const z = status.zones.find((x) => x.id === id)!;
  const ch = config.channels.find((c) => c.id === id);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(channelName(config, z.id, z.name));
  const save = (m: (c: { name: string; ledCount: number }) => void) => updateConfig((c) => {
    let x = c.channels.find((y) => y.id === id);
    if (!x) { x = { id, name: "", isPump: false, hidden: false, ledCount: 0 }; c.channels.push(x); }
    m(x);
  }, 300);
  return (
    <div className="flex items-center gap-3 px-4 py-2 text-[12.5px]">
      <Lightbulb size={14} className={z.connected ? "text-muted" : "text-bad"} />
      {editing ? (
        <TextInput label="Zone name" autoFocus value={name} onChange={setName} className="h-7 flex-1"
          onCommit={() => { save((c) => { c.name = name.trim(); }); setEditing(false); }} />
      ) : (
        <span className="min-w-0 flex-1 truncate">{channelName(config, z.id, z.name)}</span>
      )}
      {!editing && <IconButton label="Rename" onClick={() => setEditing(true)}><Pencil size={13} /></IconButton>}
      {z.ledCountConfigurable ? (
        <div className="flex items-center gap-1.5" title="How many LEDs are connected to this header. Only needed for per-LED effects; hardware effects work with any count.">
          <NumberField label="LED count" className="h-7 w-20" value={ch?.ledCount || z.ledCount} min={1} max={240} onChange={(v) => save((c) => { c.ledCount = v; })} />
          <span className="text-[11.5px] text-faint">LEDs</span>
        </div>
      ) : <span className="text-[11.5px] text-faint">{z.ledCount} LEDs</span>}
      <IconButton label="Identify (flash white)" disabled={!z.connected} onClick={() => command("identifyZone", z.id)}><Crosshair size={14} /></IconButton>
    </div>
  );
}
