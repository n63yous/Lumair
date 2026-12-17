import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Bell, Copy, Cpu, Fan, Gauge, HardDrive, LayoutDashboard, Layers, Minus, Settings, Sparkles, Square, X,
  CheckCircle2, AlertTriangle, XCircle, Info, CheckCheck, Trash2, FlaskConical,
} from "lucide-react";
import { inTauri } from "../lib/api";
import { activeProfile, command, dismissEvent, dismissToast, getState, markAllRead, navigate, setNotificationsOpen, useStore } from "../lib/store";
import type { EventItem, Page } from "../lib/types";
import { ago } from "../lib/format";
import { CoffeeButton } from "./Coffee";
import { Badge, Button, cx, Empty, IconButton, Segmented } from "./ui";

export const NAV: { id: Page; label: string; icon: typeof Fan }[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "cooling", label: "Cooling", icon: Fan },
  { id: "lighting", label: "Lighting", icon: Sparkles },
  { id: "hardware", label: "Hardware", icon: HardDrive },
  { id: "monitoring", label: "Monitoring", icon: Gauge },
  { id: "profiles", label: "Profiles", icon: Layers },
  { id: "settings", label: "Settings", icon: Settings },
];

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <defs>
        <linearGradient id="lum-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8B5CF6" />
          <stop offset="1" stopColor="#06B6D4" />
        </linearGradient>
      </defs>
      <circle cx="16" cy="16" r="13" fill="none" stroke="url(#lum-logo)" strokeWidth="3.2" />
      {[0, 120, 240].map((a) => (
        <path key={a} d="M16 16 C 16 10, 19.5 7.5, 22 9 C 22.5 12, 19 14.5, 16 16 Z" fill="url(#lum-logo)" transform={`rotate(${a} 16 16)`} />
      ))}
      <circle cx="16" cy="16" r="2.2" fill="#fff" />
    </svg>
  );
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
