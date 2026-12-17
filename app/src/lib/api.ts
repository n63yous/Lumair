import { invoke } from "@tauri-apps/api/core";
import type { AppConfig, PipeResponse } from "./types";

export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export class EngineOffline extends Error {}

/** One request to the local engine over the named pipe (through the Rust bridge). */
export async function call(cmd: string, arg?: string, config?: AppConfig): Promise<PipeResponse> {
  if (!inTauri) throw new EngineOffline("Not running inside LUMAIR");
  let raw: string;
  try {
    raw = await invoke<string>("engine", { line: JSON.stringify({ cmd, arg, config }) });
  } catch (e) {
    throw new EngineOffline(String(e));
  }
  const r = JSON.parse(raw) as PipeResponse;
  if (!r.ok) throw new Error(r.error ?? "The engine refused the request");
  return r;
}

export const startEngine = () => invoke<string>("start_engine");
export const saveText = (path: string, contents: string) => invoke<void>("save_text", { path, contents });
export const loadText = (path: string) => invoke<string>("load_text", { path });

export async function pickSave(defaultPath: string, name: string, ext: string[]) {
  const { save } = await import("@tauri-apps/plugin-dialog");
  return save({ defaultPath, filters: [{ name, extensions: ext }] });
}

export async function pickOpen(name: string, ext: string[]) {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: false, directory: false, filters: [{ name, extensions: ext }] });
  return typeof r === "string" ? r : null;
}

/** Opens buymeacoffee.com/Lumair in the default browser (the URL is fixed in the Rust side). */
export const openSupport = () => invoke<void>("open_support");
