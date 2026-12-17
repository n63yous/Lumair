import { useState } from "react";
import { AlertTriangle, Cpu, Crosshair, Fan, FlaskConical, HardDrive, Lightbulb, MonitorSpeaker, Network, Pencil, RefreshCw, RotateCw, ExternalLink, Unplug, Plug } from "lucide-react";
import { channelName, channelOf, command, ledText, restartEngine, updateConfig, useStore } from "../lib/store";
import { openPawnio } from "../lib/api";
import { PawnioButton } from "../components/PawnioButton";
import { rpm } from "../lib/format";
import type { DeviceInfo } from "../lib/types";
import { Badge, Button, Card, Confirm, cx, Empty, IconButton, Notice, NumberField, PageHeader, Segmented, TextInput, Toggle } from "../components/ui";

const kindIcon = (k: string) =>
  k === "gpu" ? <MonitorSpeaker size={18} /> : k === "cpu" ? <Cpu size={18} /> : k === "rgb-controller" ? <Lightbulb size={18} /> : k === "fan-controller" ? <Fan size={18} /> : <HardDrive size={18} />;

const statusTone = (s: string) => (s === "connected" ? "ok" : s === "released" || s === "unsupported" ? "neutral" : s === "unavailable" ? "warn" : "bad") as "ok" | "neutral" | "warn" | "bad";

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
          <div className="mt-0.5 text-[12px] text-muted">{[d.manufacturer, d.model].filter(Boolean).join(" Â· ")}</div>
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
      {d.action && (
        <div className="flex flex-wrap gap-2 px-4 pt-2.5">
          {d.action === "pawnio" && <PawnioButton />}
          {d.action === "pawnio" && <Button size="sm" variant="ghost" icon={<ExternalLink size={13} />} onClick={() => openPawnio().catch(() => {})}>About PawnIO</Button>}
          <Button size="sm" icon={<RotateCw size={13} />} onClick={restartEngine}>Restart engine</Button>
        </div>
      )}

      {(fans.length > 0 || zones.length > 0) && (
        <div className="mt-3 divide-y divide-line border-t border-line">
          {fans.map((f) => (
            <div key={f.id} className="flex items-center gap-3 px-4 py-2 text-[12.5px]">
              <Fan size={14} className="text-muted" />
              <span className="min-w-0 flex-1 truncate">{channelName(config, f.id, f.name)}{f.isPump && <span className="ml-2 text-[11px] text-cyan">pump</span>}
                {f.fanCount > 1 && <span className="ml-2 text-[11px] text-muted">hub Â· {f.fanCount} fans</span>}</span>
              <span className="num text-muted">{f.hubNoRpm ? "no speed" : rpm(f.rpm)}</span>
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
  const [hubOpen, setHubOpen] = useState(false);
  const [name, setName] = useState(channelName(config, z.id, z.name));
  const save = (m: (c: ReturnType<typeof channelOf>) => void, delay = 300) => updateConfig((c) => m(channelOf(c, id)), delay);
  const hub = (ch?.hubFans ?? 0) > 1;
  return (
    <div className="px-4 py-2 text-[12.5px]">
    <div className="flex items-center gap-3">
      <Lightbulb size={14} className={z.connected ? "text-muted" : "text-bad"} />
      {editing ? (
        <TextInput label="Zone name" autoFocus value={name} onChange={setName} className="h-7 flex-1"
          onCommit={() => { save((c) => { c.name = name.trim(); }); setEditing(false); }} />
      ) : (
        <span className="min-w-0 flex-1 truncate">{channelName(config, z.id, z.name)}</span>
      )}
      {!editing && <IconButton label="Rename" onClick={() => setEditing(true)}><Pencil size={13} /></IconButton>}
      {z.ledCountConfigurable && !hub ? (
        <div className="flex items-center gap-1.5" title="How many LEDs are connected to this header. Only needed for per-LED effects; hardware effects work with any count.">
          <NumberField label="LED count" className="h-7 w-20" value={ch?.ledCount || z.ledCount} min={1} max={240} onChange={(v) => save((c) => { c.ledCount = v; })} />
          <span className="text-[11.5px] text-faint">LEDs</span>
        </div>
      ) : <span className="text-[11.5px] text-faint">{ledText(z)}</span>}
      {z.ledCountConfigurable && (
        <IconButton label="ARGB hub settings" onClick={() => setHubOpen(!hubOpen)}>
          <Network size={14} className={hub ? "text-accent" : undefined} />
        </IconButton>
      )}
      <IconButton label="Identify (flash white)" disabled={!z.connected} onClick={() => command("identifyZone", z.id)}><Crosshair size={14} /></IconButton>
    </div>
    {hubOpen && z.ledCountConfigurable && (
      <div className="mt-2 rounded-lg border border-line bg-raised/50 p-3">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-medium">ARGB hub on this header</div>
            <div className="text-[11.5px] text-muted">Several ARGB fans plugged into a hub, with the hub on this one header.</div>
          </div>
          <Toggle label="ARGB hub" checked={hub}
            onChange={(v) => save((c) => { c.hubFans = v ? Math.max(2, c.hubFans || 3) : 0; if (v && !c.ledsPerFan) c.ledsPerFan = 16; }, 0)} />
        </div>
        {hub && (
          <div className="mt-3 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5">
            <span className="text-muted">Fans</span>
            <NumberField label="Fans on the hub" className="h-7 w-20" value={ch!.hubFans} min={2} max={12} onChange={(v) => save((c) => { c.hubFans = v; })} />
            <span className="text-muted">LEDs per fan</span>
            <div className="flex items-center gap-2">
              <NumberField label="LEDs per fan" className="h-7 w-20" value={ch!.ledsPerFan || 16} min={1} max={120} onChange={(v) => save((c) => { c.ledsPerFan = v; })} />
              <span className="text-[11px] text-faint">Check the fan's box or manual. 8, 12, 16 and 18 are common.</span>
            </div>
            <span className="text-muted">Wiring</span>
            <Segmented<"mirror" | "chain"> size="sm" value={ch!.hubWiring ?? "mirror"} onChange={(v) => save((c) => { c.hubWiring = v; }, 0)}
              options={[
                { value: "mirror", label: "Mirrored", title: "Every port gets the same signal, so all fans light the same. Most hubs work this way." },
                { value: "chain", label: "Chained", title: "The signal passes from fan to fan, so effects can flow across all of them." },
              ]} />
            {ch!.hubWiring === "chain" && <>
              <span className="text-muted">Effects</span>
              <Segmented<"flow" | "each"> size="sm" value={ch!.perFanEffect ? "each" : "flow"} onChange={(v) => save((c) => { c.perFanEffect = v === "each"; }, 0)}
                options={[{ value: "flow", label: "Flow across all fans" }, { value: "each", label: "Repeat on each fan" }]} />
            </>}
          </div>
        )}
        <p className="mt-3 text-[11.5px] leading-snug text-faint">
          {hub && ch!.hubWiring !== "chain"
            ? "Mirrored: LUMAIR drives one fan's worth of LEDs and the hub copies it to every fan. If only the first fan lights up properly, switch to Chained."
            : hub ? "Chained: LUMAIR drives every LED in a row. If every fan shows the same thing anyway, your hub is mirrored."
            : "Not sure how your hub is wired? Pick Mirrored first, then try a moving effect like Rainbow Wave and see if it flows from fan to fan."}
        </p>
      </div>
    )}
    </div>
  );
}
