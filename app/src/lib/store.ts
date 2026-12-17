import { useSyncExternalStore } from "react";
import { call, checkUpdate, EngineOffline, inTauri, installPawnio, installUpdate, startEngine, type UpdateInfo } from "./api";
import type { AppConfig, ChannelConfig, EngineStatus, EventItem, Page } from "./types";

export interface Toast { id: number; severity: EventItem["severity"]; title: string; message?: string }

export interface State {
  /** null while the first connection attempt is running */
  online: boolean | null;
  status?: EngineStatus;
  config?: AppConfig;
  events: EventItem[];
  page: Page;
  toasts: Toast[];
  notificationsOpen: boolean;
  saving: boolean;
  lastError?: string;
  update: UpdateState;
  /** PawnIO driver install in progress */
  driverBusy?: boolean;
}

export interface UpdateState {
  info?: UpdateInfo;
  checking?: boolean;
  installing?: boolean;
  error?: string;
  dialogOpen?: boolean;
}

let state: State = { online: null, events: [], page: "dashboard", toasts: [], notificationsOpen: false, saving: false, update: {} };
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const getState = () => state;
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    () => sel(state),
  );
}

export const navigate = (page: Page) => set({ page, notificationsOpen: false });
export const setNotificationsOpen = (v: boolean) => set({ notificationsOpen: v });

let toastId = 1;
export function toast(severity: Toast["severity"], title: string, message?: string) {
  const t = { id: toastId++, severity, title, message };
  set({ toasts: [...state.toasts, t].slice(-4) });
  setTimeout(() => set({ toasts: state.toasts.filter((x) => x.id !== t.id) }), severity === "error" ? 7000 : 4000);
}
export const dismissToast = (id: number) => set({ toasts: state.toasts.filter((x) => x.id !== id) });

// ---------------------------------------------------------------- polling

/** Last ~2 minutes of every metric and fan, for sparklines (the engine keeps the long history). */
const RECENT = 120;
const recentMap = new Map<string, (number | null)[]>();
function push(id: string, v: number | undefined) {
  let a = recentMap.get(id);
  if (!a) { a = []; recentMap.set(id, a); }
  a.push(v ?? null);
  if (a.length > RECENT) a.shift();
}
function record(s: EngineStatus) {
  for (const m of s.metrics) push(m.id, m.value);
  for (const f of s.fans) push("rpm:" + f.id, f.rpm);
  push("engine:cpu", s.engineCpuPercent);
}
export const recent = (id?: string) => (id ? recentMap.get(id) ?? [] : []);

let lastEventId = 0;
let timer: number | undefined;
let firstEvents = true;
let started = false;

async function refreshEvents() {
  const r = await call("events", String(firstEvents ? 0 : lastEventId));
  const incoming = r.events ?? [];
  if (incoming.length) {
    lastEventId = Math.max(lastEventId, ...incoming.map((e) => e.id));
    const merged = firstEvents ? incoming : [...state.events, ...incoming];
    set({ events: merged.slice(-300) });
    if (!firstEvents)
      for (const e of incoming) if (e.severity === "error" || e.severity === "warning" || e.severity === "success") toast(e.severity, e.title, e.message);
  }
  firstEvents = false;
}

async function poll() {
  try {
    const r = await call("status");
    const s = r.status!;
    const wasOffline = state.online !== true;
    record(s);
    set({ online: true, status: s });
    if (wasOffline || !state.config) { await loadConfig(); autoCheckUpdates(); }
    if (s.lastEventId !== lastEventId || firstEvents) await refreshEvents();
    if (s.activeProfileId !== state.config?.activeProfileId) await loadConfig();
    if (s.openPage) navigate(s.openPage as Page);
  } catch (e) {
    if (e instanceof EngineOffline) set({ online: false });
    else set({ lastError: String(e) });
  }
}

function interval() {
  if (document.visibilityState !== "visible") return 10000;   // minimized: keep notifications, nothing else
  if (state.online === false) return 3000;
  return Math.max(500, state.config?.monitoring.pollMs ?? 1000);
}

async function loop() {
  await poll();
  timer = window.setTimeout(loop, interval());
}

export function startPolling() {
  if (!inTauri) { set({ online: false }); return; }
  if (started) return;
  started = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") { window.clearTimeout(timer); loop(); }
  });
  loop();
}

export async function refreshNow() { await poll(); }

/** Stops the engine and starts it again through its admin task (for example after installing PawnIO).
 *  Fans are back under BIOS control for the few seconds in between. */
export async function restartEngine() {
  toast("info", "Restarting the engine…", "Your fans follow the BIOS for a few seconds.");
  try { await call("quit"); } catch { /* it closes the pipe as it exits */ }
  await new Promise((r) => setTimeout(r, 1500));
  try { await startEngine(); } catch (e) { toast("error", "Couldn't start the engine", String(e)); return; }
  setTimeout(refreshNow, 2500);
}

/** Installs the PawnIO driver from inside LUMAIR, then restarts the engine so it can reach the fan chip. */
export async function installDriverNow() {
  if (!inTauri || state.driverBusy) return;
  set({ driverBusy: true });
  toast("info", "Installing PawnIO…", "Downloading the official driver and checking it. Windows asks for admin rights.");
  try {
    const r = await installPawnio();
    if (r === "reboot") toast("warning", "PawnIO is installed", "Restart Windows to finish, then LUMAIR can reach your fans.");
    else { toast("success", "PawnIO is installed"); await restartEngine(); }
  } catch (e) {
    toast("error", "PawnIO wasn't installed", String(e));
  } finally {
    set({ driverBusy: false });
  }
}

// ---------------------------------------------------------------- updates (window only; the engine never goes online)

const CHECKED_KEY = "lumair.updateCheckedAt";
const setUpdate = (patch: Partial<UpdateState>) => set({ update: { ...state.update, ...patch } });
export const openUpdateDialog = (open: boolean) => setUpdate({ dialogOpen: open, error: undefined });

/** Checks GitHub for a newer version. `manual`: the user asked, so also say when it's up to date. */
export async function checkForUpdates(manual: boolean) {
  if (!inTauri || state.update.checking) return;
  setUpdate({ checking: true, error: undefined });
  try {
    const info = await checkUpdate();
    localStorage.setItem(CHECKED_KEY, String(Date.now()));
    setUpdate({ info: info ?? undefined, checking: false });
    if (info && (manual || state.config?.notifications.appUpdates !== false))
      toast("info", `LUMAIR ${info.version} is available`, "Click Update in the top bar to install it.");
    else if (!info && manual) toast("success", "LUMAIR is up to date");
  } catch (e) {
    setUpdate({ checking: false });
    if (manual) toast("error", "Couldn't check for updates", String(e));
  }
}

/** At most once a day, and only if the user hasn't turned it off. */
let autoChecked = false;
function autoCheckUpdates() {
  if (autoChecked || state.config?.general.checkForUpdates === false) return;
  autoChecked = true;
  const last = Number(localStorage.getItem(CHECKED_KEY) ?? 0);
  if (Date.now() - last > 20 * 3600 * 1000) setTimeout(() => checkForUpdates(false), 4000);
}

export async function installUpdateNow() {
  if (state.update.installing) return;
  setUpdate({ installing: true, error: undefined });
  try {
    await installUpdate();   // the setup has started; this window closes in a moment
  } catch (e) {
    setUpdate({ installing: false, error: String(e) });
  }
}

export async function loadConfig() {
  const r = await call("config");
  if (pending === 0) set({ config: r.config });
}

// ---------------------------------------------------------------- config edits

let pending = 0;
let sendTimer: number | undefined;

/** Edits the config locally at once and sends it to the engine shortly after (coalesces slider drags). */
export function updateConfig(mutate: (c: AppConfig) => void, delay = 250) {
  if (!state.config) return;
  const next = structuredClone(state.config);
  mutate(next);
  set({ config: next });
  pending++;
  window.clearTimeout(sendTimer);
  sendTimer = window.setTimeout(async () => {
    const toSend = state.config!;
    set({ saving: true });
    try {
      const r = await call("setConfig", undefined, toSend);
      pending = 0;
      if (state.config === toSend) set({ config: r.config });
    } catch (e) {
      pending = 0;
      toast("error", "Couldn't save the change", String(e instanceof Error ? e.message : e));
      await loadConfig().catch(() => {});
    } finally {
      set({ saving: false });
    }
  }, delay);
}

/** Runs an engine command and reports failures as a toast. */
export async function command(cmd: string, arg?: string, okMessage?: string) {
  try {
    const r = await call(cmd, arg);
    if (okMessage) toast("success", okMessage);
    if (r.config) set({ config: r.config });
    poll();
    return r;
  } catch (e) {
    toast("error", e instanceof EngineOffline ? "The engine isn't running" : "That didn't work", String(e instanceof Error ? e.message : e));
    return null;
  }
}

export async function markAllRead() {
  await call("markRead", "all").catch(() => {});
  set({ events: state.events.map((e) => ({ ...e, read: true })) });
}
export async function dismissEvent(id?: number) {
  await call("dismiss", id === undefined ? "all" : String(id)).catch(() => {});
  set({ events: id === undefined ? [] : state.events.filter((e) => e.id !== id) });
}

// ---------------------------------------------------------------- helpers

export const activeProfile = (c?: AppConfig) => c?.profiles.find((p) => p.id === c.activeProfileId) ?? c?.profiles[0];
export const channelName = (c: AppConfig | undefined, id: string, fallback: string) => {
  const n = c?.channels.find((x) => x.id === id)?.name;
  return n && n.trim() ? n : fallback;
};
/** Finds a channel's settings, creating them with defaults the first time. */
export function channelOf(c: AppConfig, id: string): ChannelConfig {
  let x = c.channels.find((y) => y.id === id);
  if (!x) {
    x = { id, name: "", isPump: false, hidden: false, ledCount: 0, hubFans: 0, hubRpm: "one", ledsPerFan: 0, hubWiring: "mirror", perFanEffect: false, visual: "auto" };
    c.channels.push(x);
  }
  return x;
}
/** LEDs one pass of an effect covers in a zone: one fan when every fan of a hub repeats it. */
export const zoneUnit = (z: { ledCount: number; hubFans: number; ledsPerFan: number; repeat: boolean }) =>
  Math.max(1, z.hubFans > 1 && z.repeat ? z.ledsPerFan : z.ledCount);
/** "3 fans × 16 LEDs" for hub zones, otherwise "24 LEDs". */
export const ledText = (z: { ledCount: number; hubFans: number; ledsPerFan: number }) =>
  z.hubFans > 1 ? `${z.hubFans} fans × ${z.ledsPerFan} LED${z.ledsPerFan === 1 ? "" : "s"}` : `${z.ledCount} LED${z.ledCount === 1 ? "" : "s"}`;
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
