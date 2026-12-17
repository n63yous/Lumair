import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Bell, Copy, Cpu, Fan, Gauge, HardDrive, LayoutDashboard, Layers, Minus, Settings, Sparkles, Square, X,
  CheckCircle2, AlertTriangle, XCircle, Info, CheckCheck, Trash2, FlaskConical, Download, ShieldCheck,
} from "lucide-react";
import { inTauri } from "../lib/api";
import { activeProfile, command, dismissEvent, dismissToast, getState, installUpdateNow, markAllRead, navigate, openUpdateDialog, setNotificationsOpen, useStore } from "../lib/store";
import type { EventItem, Page } from "../lib/types";
import { ago } from "../lib/format";
import { CoffeeButton } from "./Coffee";
import emblemUrl from "../assets/emblem.png";
import logoUrl from "../assets/logo.png";
import { Badge, Button, cx, Empty, IconButton, Modal, Segmented } from "./ui";

export const NAV: { id: Page; label: string; icon: typeof Fan }[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "cooling", label: "Cooling", icon: Fan },
  { id: "lighting", label: "Lighting", icon: Sparkles },
  { id: "hardware", label: "Hardware", icon: HardDrive },
  { id: "monitoring", label: "Monitoring", icon: Gauge },
  { id: "profiles", label: "Profiles", icon: Layers },
  { id: "settings", label: "Settings", icon: Settings },
];

/** The LUMAIR fan emblem (app icon). */
export function Logo({ size = 28 }: { size?: number }) {
  return <img src={emblemUrl} width={size} height={size} alt="" aria-hidden draggable={false} className="select-none" />;
}

/** The full round LUMAIR Control Center logo. */
export function FullLogo({ size = 160 }: { size?: number }) {
  return <img src={logoUrl} width={size} height={size} alt="LUMAIR Control Center" draggable={false} className="select-none" />;
}

export function TopBar() {
  const [max, setMax] = useState(false);
  const unread = useStore((s) => s.events.filter((e) => !e.read).length);
  const status = useStore((s) => s.status);
  const config = useStore((s) => s.config);
  const saving = useStore((s) => s.saving);
  const win = inTauri ? getCurrentWindow() : null;
  const prof = activeProfile(config);

  useEffect(() => {
    if (!win) return;
    win.isMaximized().then(setMax);
    const un = win.onResized(() => win.isMaximized().then(setMax));
    return () => { un.then((f) => f()); };
  }, []);

  return (
    <header data-tauri-drag-region className="flex h-11 shrink-0 items-center gap-3 border-b border-line bg-panel pl-4">
      <div data-tauri-drag-region className="flex items-center gap-2.5">
        <Logo size={20} />
        <span data-tauri-drag-region className="text-[12.5px] font-semibold tracking-[0.18em]">LUMAIR</span>
        <span data-tauri-drag-region className="text-[11px] tracking-[0.14em] text-faint">CONTROL CENTER</span>
      </div>
      {status?.simulated && <Badge tone="warn"><FlaskConical size={11} /> Simulated hardware</Badge>}
      <div data-tauri-drag-region className="flex-1" />
      {saving && <span className="text-[11.5px] text-faint">Saving…</span>}
      <UpdateButton />
      {config && prof && (
        <button onClick={() => navigate("profiles")} className="flex h-7 items-center gap-2 rounded-lg border border-line bg-raised px-2.5 text-[12px] hover:border-line-strong">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          <span className="text-muted">Profile</span>
          <span className="font-medium">{prof.name}</span>
          {status?.autoSwitched && <Badge tone="cyan">auto</Badge>}
        </button>
      )}
      <div className="relative">
        <IconButton label="Notifications" onClick={() => setNotificationsOpen(!getState().notificationsOpen)}>
          <Bell size={16} />
        </IconButton>
        {unread > 0 && <span className="pointer-events-none absolute top-1 right-1 min-w-[15px] rounded-full bg-accent px-1 text-center text-[9.5px] font-bold leading-[15px] text-white">{unread > 9 ? "9+" : unread}</span>}
      </div>
      <div className="flex h-full">
        <button aria-label="Minimize" onClick={() => win?.minimize()} className="flex h-full w-11 items-center justify-center text-muted hover:bg-raised hover:text-text"><Minus size={15} /></button>
        <button aria-label={max ? "Restore" : "Maximize"} onClick={() => win?.toggleMaximize()} className="flex h-full w-11 items-center justify-center text-muted hover:bg-raised hover:text-text">
          {max ? <Copy size={13} className="-scale-x-100" /> : <Square size={12} />}
        </button>
        <button aria-label="Close" onClick={() => win?.close()} className="flex h-full w-11 items-center justify-center text-muted hover:bg-bad hover:text-white"><X size={16} /></button>
      </div>
    </header>
  );
}


/** "Update" pill in the top bar when a newer release is available, and its dialog. */
function UpdateButton() {
  const u = useStore((s) => s.update);
  const version = useStore((s) => s.status?.version);
  if (!u.info) return null;
  return (
    <>
      <button onClick={() => openUpdateDialog(true)}
        className="flex h-7 items-center gap-1.5 rounded-lg bg-gradient-to-r from-accent to-cyan px-2.5 text-[12px] font-semibold text-white shadow-[0_0_14px_rgba(139,92,246,0.35)] hover:brightness-110">
        <Download size={13} /> Update to {u.info.version}
      </button>
      <Modal open={!!u.dialogOpen} onClose={() => !u.installing && openUpdateDialog(false)} title={`LUMAIR ${u.info.version} is available`} width={520}
        footer={<>
          <Button variant="ghost" disabled={u.installing} onClick={() => openUpdateDialog(false)}>Later</Button>
          <Button variant="primary" icon={<Download size={14} />} disabled={u.installing} onClick={installUpdateNow}>
            {u.installing ? "Downloading and checking…" : "Install update"}
          </Button>
        </>}>
        <p className="text-[12.5px] text-muted">You have {version ?? "an older version"}. Your profiles, fan curves and lighting are kept.</p>
        {u.info.notes && (
          <div className="mt-3 max-h-56 overflow-y-auto rounded-lg border border-line bg-raised/40 p-3 text-[12.5px] leading-relaxed whitespace-pre-wrap">{u.info.notes}</div>
        )}
        <div className="mt-3 flex items-start gap-2 text-[12px] text-muted">
          <ShieldCheck size={15} className="mt-0.5 shrink-0 text-ok" />
          <span>The update is downloaded from LUMAIR's GitHub releases and its digital signature is checked before anything runs. Windows will ask for admin rights once; LUMAIR closes, updates and reopens by itself.</span>
        </div>
        {u.error && <p className="mt-3 rounded-lg bg-bad/10 px-3 py-2 text-[12.5px] text-bad">{u.error}</p>}
      </Modal>
    </>
  );
}

export function Sidebar() {
  const page = useStore((s) => s.page);
  const status = useStore((s) => s.status);
  const online = useStore((s) => s.online);
  const compact = useStore((s) => s.config?.appearance.compact ?? false);
  return (
    <nav className={cx("flex shrink-0 flex-col border-r border-line bg-panel py-3", compact ? "w-[64px] items-center" : "w-[212px] px-3")}>
      <div className="flex flex-col gap-0.5">
        {NAV.map((n) => {
          const Icon = n.icon;
          const active = page === n.id;
          return (
            <button
              key={n.id}
              onClick={() => navigate(n.id)}
              title={compact ? n.label : undefined}
              aria-current={active ? "page" : undefined}
              className={cx(
                "group relative flex h-9 items-center gap-3 rounded-lg text-[13px] font-medium transition-colors",
                compact ? "w-10 justify-center" : "px-3",
                active ? "bg-accent/12 text-text" : "text-muted hover:bg-raised hover:text-text",
              )}
            >
              {active && <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-accent" />}
              <Icon size={17} className={active ? "text-accent" : ""} />
              {!compact && n.label}
            </button>
          );
        })}
      </div>
      <div className="flex-1" />
      <div className={cx("flex flex-col gap-3", compact ? "items-center" : "")}>
        <CoffeeButton compact={compact} className={compact ? "" : "w-full"} />
        {!compact && (
          <div className="rounded-lg border border-line bg-card px-3 py-2.5 text-[11.5px] leading-relaxed">
            <div className="flex items-center gap-2 font-medium">
              <span className={cx("h-1.5 w-1.5 rounded-full", online ? "bg-ok" : online === false ? "bg-bad" : "bg-warn")} />
              {online ? "Engine running" : online === false ? "Engine not running" : "Connecting…"}
            </div>
            {status && (
              <div className="mt-1 flex items-center gap-1.5 text-faint">
                <Cpu size={11} /> {status.engineCpuPercent.toFixed(2)}% CPU · {status.engineMemoryMb.toFixed(0)} MB
              </div>
            )}
          </div>
        )}
      </div>
    </nav>
  );
}

const sevIcon = (s: EventItem["severity"]) =>
  s === "success" ? <CheckCircle2 size={15} className="text-ok" /> :
  s === "warning" ? <AlertTriangle size={15} className="text-warn" /> :
  s === "error" ? <XCircle size={15} className="text-bad" /> : <Info size={15} className="text-cyan" />;

export function NotificationCenter() {
  const open = useStore((s) => s.notificationsOpen);
  const events = useStore((s) => s.events);
  const [filter, setFilter] = useState<"all" | "Hardware" | "Cooling" | "Lighting" | "Application">("all");
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setNotificationsOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  if (!open) return null;
  const list = [...events].reverse().filter((e) => filter === "all" || e.category === filter);
  return (
    <>
      <div className="fixed inset-0 z-30" onMouseDown={() => setNotificationsOpen(false)} />
      <aside className="lum-in fixed top-12 right-3 bottom-3 z-40 flex w-[380px] flex-col rounded-xl border border-line-strong bg-panel shadow-2xl" aria-label="Notifications">
        <div className="flex items-center gap-2 px-4 pt-3.5 pb-2">
          <h2 className="flex-1 text-[14px] font-semibold">Notifications</h2>
          <Button size="sm" variant="ghost" icon={<CheckCheck size={14} />} onClick={markAllRead}>Mark all read</Button>
          <IconButton label="Clear all" onClick={() => dismissEvent()}><Trash2 size={15} /></IconButton>
        </div>
        <div className="px-4 pb-2">
          <Segmented size="sm" value={filter} onChange={setFilter} options={[
            { value: "all", label: "All" }, { value: "Hardware", label: "Hardware" }, { value: "Cooling", label: "Cooling" },
            { value: "Lighting", label: "Lighting" }, { value: "Application", label: "App" },
          ]} />
        </div>
        <div className="flex-1 overflow-auto px-2 pb-2">
          {list.length === 0 ? <Empty icon={<Bell size={26} />} title="No notifications" /> : list.map((e) => (
            <div key={e.id} className={cx("group flex gap-3 rounded-lg px-2.5 py-2.5 hover:bg-raised", !e.read && "bg-accent/5")}>
              <div className="pt-0.5">{sevIcon(e.severity)}</div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <div className="flex-1 text-[13px] font-medium leading-snug">{e.title}</div>
                  {!e.read && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />}
                </div>
                {e.message && <div className="mt-0.5 text-[12px] leading-snug text-muted">{e.message}</div>}
                <div className="mt-1 text-[11px] text-faint">{e.category} · {ago(e.time)}</div>
              </div>
              <button aria-label="Dismiss" onClick={() => dismissEvent(e.id)} className="h-6 w-6 shrink-0 rounded text-faint opacity-0 group-hover:opacity-100 hover:text-text"><X size={13} className="mx-auto" /></button>
            </div>
          ))}
        </div>
      </aside>
    </>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[340px] flex-col gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="lum-in pointer-events-auto flex gap-3 rounded-xl border border-line-strong bg-panel px-3.5 py-3 shadow-2xl">
          <div className="pt-0.5">{sevIcon(t.severity)}</div>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium">{t.title}</div>
            {t.message && <div className="mt-0.5 text-[12px] leading-snug text-muted">{t.message}</div>}
          </div>
          <button aria-label="Close" onClick={() => dismissToast(t.id)} className="text-faint hover:text-text"><X size={14} /></button>
        </div>
      ))}
    </div>
  );
}

/** Shown when the engine is not reachable. */
export function EngineOffline({ onStart }: { onStart: () => void }) {
  return (
    <div className="flex h-full items-center justify-center">
      <div className="max-w-md text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-raised"><Logo size={30} /></div>
        <h2 className="text-[17px] font-semibold">The LUMAIR engine isn't running</h2>
        <p className="mt-2 text-[13px] leading-relaxed text-muted">
          The engine is the small background program that talks to your fans and lights. The window can't change anything without it.
          Starting it may show a Windows permission prompt, because fan control needs administrator rights.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Button variant="primary" onClick={onStart}>Start engine</Button>
          <Button variant="ghost" onClick={() => command("status")}>Try again</Button>
        </div>
      </div>
    </div>
  );
}
