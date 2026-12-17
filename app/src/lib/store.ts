import { useSyncExternalStore } from "react";
import { call, EngineOffline, inTauri } from "./api";
import type { AppConfig, EngineStatus, EventItem, Page } from "./types";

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
}

let state: State = { online: null, events: [], page: "dashboard", toasts: [], notificationsOpen: false, saving: false };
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
    if (wasOffline || !state.config) await loadConfig();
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
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
