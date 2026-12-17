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

/** A newer release on GitHub. `notes` is the release text, shown as plain text only. */
export interface UpdateInfo { version: string; notes: string; page: string }
/** Asks GitHub for the latest release (the window's only network use). null = up to date. */
export const checkUpdate = () => invoke<UpdateInfo | null>("check_update");
/** Downloads the update, checks its signature, starts the setup; the window then closes. */
export const installUpdate = () => invoke<void>("install_update");

/** Opens buymeacoffee.com/Lumair in the default browser (the URL is fixed in the Rust side). */
export const openSupport = () => invoke<void>("open_support");
/** Downloads the pinned official PawnIO 2.2.0 release, checks its SHA-256 and installs it (admin prompt).
 *  "reboot" = installed, Windows wants a restart first. */
export const installPawnio = () => invoke<"installed" | "reboot">("install_pawnio");
/** Opens pawnio.eu, the PawnIO driver's official site (fixed in the Rust side). */
export const openPawnio = () => invoke<void>("open_pawnio");
