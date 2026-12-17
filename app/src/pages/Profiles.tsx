import { useState } from "react";
import { Check, Copy, Download, Gamepad2, Leaf, Briefcase, Pencil, Plus, Trash2, Upload, Wand2, Sliders } from "lucide-react";
import { loadText, pickOpen, pickSave, saveText } from "../lib/api";
import { command, newId, toast, updateConfig, useStore } from "../lib/store";
import { css, effectInfo, pixel } from "../lib/effects";
import type { Profile } from "../lib/types";
import { Badge, Button, Card, Confirm, cx, Field, IconButton, Modal, PageHeader, Select, TextInput, Toggle } from "../components/ui";

const icon = (id: string) => id === "gaming" ? <Gamepad2 size={18} /> : id === "silent" ? <Leaf size={18} /> : id === "productivity" ? <Briefcase size={18} /> : <Sliders size={18} />;

function coolingSummary(p: Profile) {
  const modes = new Set(p.fans.map((f) => (f.mode === "Curve" ? f.preset : f.mode === "Auto" ? "BIOS" : "Manual")));
  return modes.size === 0 ? "No fans" : modes.size === 1 ? `${[...modes][0]} cooling` : "Mixed cooling";
}

export default function Profiles() {
  const config = useStore((s) => s.config);
  const status = useStore((s) => s.status);
  const [rename, setRename] = useState<Profile | null>(null);
  const [del, setDel] = useState<Profile | null>(null);
  if (!config || !status) return null;

  const duplicate = (p: Profile) => updateConfig((c) => {
    const copy: Profile = { ...structuredClone(p), id: newId("profile"), name: `${p.name} copy`.slice(0, 40), builtIn: false };
    c.profiles.push(copy);
  }, 0);

  const exportProfile = async (p: Profile) => {
    const path = await pickSave(`${p.name}.lumair`, "LUMAIR profile", ["lumair", "json"]);
    if (!path) return;
    const data = { format: "lumair-profile", version: 1, profile: { ...p, builtIn: false } };
    try { await saveText(path, JSON.stringify(data, null, 2)); toast("success", "Profile exported", path); }
    catch (e) { toast("error", "Export failed", String(e)); }
  };

  const importProfile = async () => {
    const path = await pickOpen("LUMAIR profile", ["lumair", "json"]);
    if (!path) return;
    try {
      const raw = JSON.parse(await loadText(path));
      const p = (raw?.format === "lumair-profile" ? raw.profile : raw) as Profile;
      if (!p || typeof p.name !== "string" || !Array.isArray(p.fans) || typeof p.lighting !== "object") throw new Error("This isn't a LUMAIR profile file.");
      updateConfig((c) => {
        const base = c.profiles.find((x) => x.id === c.activeProfileId) ?? c.profiles[0];
        // Keep settings only for fans this PC has; fans missing from the file keep the current profile's settings.
        const fans = base.fans.map((f) => { const m = p.fans.find((x) => x?.id === f.id); return m ? { ...f, ...m, id: f.id } : structuredClone(f); });
        c.profiles.push({ ...structuredClone(base), ...p, fans, id: newId("profile"), name: String(p.name).slice(0, 40), builtIn: false, lighting: { ...base.lighting, ...p.lighting } });
      }, 0);
      toast("success", "Profile imported", p.name);
    } catch (e) { toast("error", "Import failed", e instanceof Error ? e.message : String(e)); }
  };

  const ps = config.profileSwitching;
  return (
    <div>
      <PageHeader title="Profiles" subtitle="A profile stores cooling and lighting together. Switching applies both at once."
        actions={<>
          <Button icon={<Upload size={14} />} onClick={importProfile}>Import</Button>
          <Button variant="primary" icon={<Plus size={14} />} onClick={() => {
            const cur = config.profiles.find((p) => p.id === config.activeProfileId) ?? config.profiles[0];
            updateConfig((c) => { c.profiles.push({ ...structuredClone(cur), id: newId("profile"), name: "New profile", description: "", builtIn: false }); }, 0);
          }}>New profile</Button>
        </>} />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-3">
        {config.profiles.map((p) => {
          const active = p.id === config.activeProfileId;
          const fx = p.lighting.global;
          const bar = `linear-gradient(90deg, ${Array.from({ length: 12 }, (_, i) => css(p.lighting.enabled ? pixel(fx, (i + 0.5) / 12, i, 1.2, 50, 0.5) : 0x222b3b)).join(",")})`;
          return (
            <Card key={p.id} pad={false} className={cx(active && "border-accent/60 ring-1 ring-accent/30")}>
              <div className="h-1.5 rounded-t-xl" style={{ background: bar, opacity: 0.35 + p.lighting.brightness / 160 }} />
              <div className="p-4">
                <div className="flex items-start gap-3">
                  <div className={cx("flex h-10 w-10 items-center justify-center rounded-xl", active ? "bg-accent text-white" : "bg-raised text-muted")}>{icon(p.id)}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-[14px] font-semibold">{p.name}</h3>
                      {active && <Badge tone="accent">Active</Badge>}
                      {p.builtIn && <Badge>Built-in</Badge>}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[12px] text-muted">{p.description || "No description"}</p>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
                  <div className="rounded-lg bg-raised px-2.5 py-1.5"><div className="text-faint">Cooling</div><div className="font-medium">{coolingSummary(p)}</div></div>
                  <div className="rounded-lg bg-raised px-2.5 py-1.5"><div className="text-faint">Lighting</div><div className="truncate font-medium">{p.lighting.enabled ? `${p.lighting.sync ? effectInfo(fx.effect).name : "Per group"} · ${p.lighting.brightness}%` : "Off"}</div></div>
                </div>
                <div className="mt-3 flex items-center gap-1">
                  {active ? <Button size="sm" variant="secondary" disabled icon={<Check size={14} />}>Active</Button>
                    : <Button size="sm" variant="primary" onClick={() => command("activateProfile", p.id, `${p.name} activated`)}>Activate</Button>}
                  <div className="flex-1" />
                  <IconButton label="Rename" onClick={() => setRename(p)}><Pencil size={14} /></IconButton>
                  <IconButton label="Duplicate" onClick={() => duplicate(p)}><Copy size={14} /></IconButton>
                  <IconButton label="Export" onClick={() => exportProfile(p)}><Download size={14} /></IconButton>
                  <IconButton label={p.builtIn ? "Built-in profiles can't be deleted" : "Delete"} disabled={p.builtIn || config.profiles.length <= 1} onClick={() => setDel(p)}><Trash2 size={14} /></IconButton>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-4">
        <Card title="Start-up">
          <Field label="Restore the last profile" help="Start with whatever profile was active when the PC shut down.">
            <Toggle checked={config.general.restoreLastProfile} onChange={(v) => updateConfig((c) => { c.general.restoreLastProfile = v; }, 0)} label="Restore last profile" />
          </Field>
          <Field label="Start-up profile" help="Used when the option above is off.">
            <Select label="Start-up profile" value={config.general.startupProfileId || config.profiles[0].id} disabled={config.general.restoreLastProfile}
              onChange={(v) => updateConfig((c) => { c.general.startupProfileId = v; }, 0)}
              options={config.profiles.map((p) => ({ value: p.id, label: p.name }))} />
          </Field>
        </Card>

        <Card title="Automatic switching" icon={<Wand2 size={16} />} subtitle="Switch profile while a program is running, then switch back."
          actions={<Toggle checked={ps.autoSwitch} onChange={(v) => updateConfig((c) => { c.profileSwitching.autoSwitch = v; }, 0)} label="Automatic switching" />}>
          <div className={cx("flex flex-col gap-2", !ps.autoSwitch && "opacity-50")}>
            {ps.rules.length === 0 && <p className="text-[12.5px] text-muted">No rules yet. Example: <span className="font-mono text-text">cs2.exe</span> → Gaming.</p>}
            {ps.rules.map((r, i) => (
              <div key={r.id} className="flex items-center gap-2">
                <Toggle checked={r.enabled} onChange={(v) => updateConfig((c) => { c.profileSwitching.rules[i].enabled = v; }, 0)} label="Rule enabled" />
                <TextInput label="Program" value={r.process} placeholder="program.exe" className="w-40 font-mono"
                  onChange={(v) => updateConfig((c) => { c.profileSwitching.rules[i].process = v; }, 600)} />
                <span className="text-muted">→</span>
                <Select label="Profile" value={r.profileId} className="flex-1" onChange={(v) => updateConfig((c) => { c.profileSwitching.rules[i].profileId = v; }, 0)}
                  options={config.profiles.map((p) => ({ value: p.id, label: p.name }))} />
                <IconButton label="Delete rule" onClick={() => updateConfig((c) => { c.profileSwitching.rules.splice(i, 1); }, 0)}><Trash2 size={14} /></IconButton>
              </div>
            ))}
            <Button size="sm" className="self-start" icon={<Plus size={14} />} disabled={ps.rules.length >= 30}
              onClick={() => updateConfig((c) => { c.profileSwitching.rules.push({ id: newId("rule"), process: "", profileId: c.profiles.find((p) => p.id === "gaming")?.id ?? c.profiles[0].id, enabled: true }); }, 0)}>Add rule</Button>
            <p className="text-[11.5px] text-faint">LUMAIR only checks process names every 5 seconds. It never opens, reads or injects into other programs, so it's safe with anti-cheat software.</p>
          </div>
        </Card>
      </div>

      <RenameDialog p={rename} onClose={() => setRename(null)} />
      <Confirm open={!!del} onClose={() => setDel(null)} danger title={`Delete ${del?.name}?`} confirm="Delete"
        message="This can't be undone. Export it first if you might want it back."
        onConfirm={() => updateConfig((c) => {
          c.profiles = c.profiles.filter((x) => x.id !== del!.id);
          if (c.activeProfileId === del!.id) c.activeProfileId = c.profiles[0].id;
          c.profileSwitching.rules = c.profileSwitching.rules.filter((r) => r.profileId !== del!.id);
        }, 0)} />
    </div>
  );
}

function RenameDialog({ p, onClose }: { p: Profile | null; onClose: () => void }) {
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  if (p && open !== p.id) { setOpen(p.id); setName(p.name); setDesc(p.description); }
  if (!p) { if (open) setOpen(null); return null; }
  return (
    <Modal open onClose={onClose} title="Rename profile"
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!name.trim()} onClick={() => { updateConfig((c) => { const x = c.profiles.find((y) => y.id === p.id)!; x.name = name.trim(); x.description = desc.trim(); }, 0); onClose(); }}>Save</Button>
      </>}>
      <div className="flex flex-col gap-2">
        <TextInput label="Name" value={name} onChange={setName} maxLength={40} autoFocus />
        <TextInput label="Description" placeholder="Description (optional)" value={desc} onChange={setDesc} maxLength={120} />
      </div>
    </Modal>
  );
}
