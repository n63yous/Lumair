import type { AppConfig, MetricValue } from "./types";

export const NA = "—";

export function temp(v: number | undefined | null, cfg?: AppConfig, digits = 0) {
  if (v === undefined || v === null || !Number.isFinite(v)) return NA;
  return cfg?.appearance.useFahrenheit ? `${(v * 9 / 5 + 32).toFixed(digits)} °F` : `${v.toFixed(digits)} °C`;
}

export const tempUnit = (cfg?: AppConfig) => (cfg?.appearance.useFahrenheit ? "°F" : "°C");
export const toDisplayTemp = (v: number, cfg?: AppConfig) => (cfg?.appearance.useFahrenheit ? v * 9 / 5 + 32 : v);

export function metric(m: MetricValue | undefined, cfg?: AppConfig) {
  if (!m || m.value === undefined || m.value === null) return NA;
  switch (m.kind) {
    case "temp": return temp(m.value, cfg);
    case "load": return `${m.value.toFixed(0)}%`;
    case "clock": return m.value >= 1000 ? `${(m.value / 1000).toFixed(2)} GHz` : `${m.value.toFixed(0)} MHz`;
    case "rpm": return `${m.value.toFixed(0)} RPM`;
    case "power": return `${m.value.toFixed(0)} W`;
  }
  return `${m.value.toFixed(1)} ${m.unit}`;
}

export const pct = (v?: number | null) => (v === undefined || v === null ? NA : `${Math.round(v)}%`);
export const rpm = (v?: number | null) => (v === undefined || v === null ? NA : `${Math.round(v)} RPM`);

export function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

export function duration(sec: number) {
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

/** Severity color for a temperature against warning levels. */
export function tempTone(v: number | undefined, warn = 85): "ok" | "warn" | "bad" | "none" {
  if (v === undefined || v === null) return "none";
  if (v >= warn) return "bad";
  if (v >= warn - 15) return "warn";
  return "ok";
}
