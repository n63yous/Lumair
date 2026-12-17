import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { inTauri, startEngine } from "./lib/api";
import { navigate, refreshNow, startPolling, toast, useStore } from "./lib/store";
import { EngineOffline, Logo, NAV, NotificationCenter, Sidebar, Toasts, TopBar } from "./components/Shell";
import Dashboard from "./pages/Dashboard";
import Cooling from "./pages/Cooling";
import Lighting from "./pages/Lighting";
import Hardware from "./pages/Hardware";
import Monitoring from "./pages/Monitoring";
import Profiles from "./pages/Profiles";
import Settings from "./pages/Settings";
import Setup from "./pages/Setup";

function useAppearance() {
  const a = useStore((s) => s.config?.appearance);
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const dark = !a || a.theme === "dark" || (a.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      root.dataset.theme = dark ? "dark" : "light";
    };
    apply();
    if (!a) return;
    root.dataset.anim = a.animations;
    root.style.setProperty("--c-accent", a.accent || "#8B5CF6");
    (document.getElementById("root") as HTMLElement).style.zoom = String((a.scale || 100) / 100);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [a?.theme, a?.accent, a?.scale, a?.animations]);
}

export default function App() {
  const online = useStore((s) => s.online);
  const page = useStore((s) => s.page);
  const config = useStore((s) => s.config);
  const status = useStore((s) => s.status);
  const [setup, setSetup] = useState(false);
  useAppearance();

  useEffect(() => {
    startPolling();
    // The window starts hidden with the dark background color (no white flash). requestAnimationFrame never fires
    // in a hidden WebView, so show it straight after the first commit.
    if (inTauri) getCurrentWindow().show().then(() => getCurrentWindow().setFocus()).catch(() => {});
    const keys = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= NAV.length) { e.preventDefault(); navigate(NAV[n - 1].id); }
    };
    window.addEventListener("keydown", keys);
    const noMenu = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest("input,textarea")) e.preventDefault(); };
    window.addEventListener("contextmenu", noMenu);
    return () => { window.removeEventListener("keydown", keys); window.removeEventListener("contextmenu", noMenu); };
  }, []);

  const start = async () => {
    try { await startEngine(); toast("info", "Starting the engine…"); setTimeout(refreshNow, 1500); setTimeout(refreshNow, 4000); }
    catch (e) { toast("error", "Couldn't start the engine", String(e)); }
  };

  let body: React.ReactNode;
  if (online === null || (online && (!config || !status))) {
    body = <div className="flex h-full items-center justify-center"><div className="animate-pulse"><Logo size={40} /></div></div>;
  } else if (!online) {
    body = <EngineOffline onStart={start} />;
  } else if (setup || !config!.setupDone) {
    return (
      <div className="flex h-full flex-col">
        <TopBar />
        <div className="min-h-0 flex-1"><Setup onDone={() => setSetup(false)} /></div>
        <Toasts />
      </div>
    );
  } else {
    body = (
      <div key={page} className="lum-in mx-auto max-w-[1500px] px-7 py-6">
        {page === "dashboard" && <Dashboard />}
        {page === "cooling" && <Cooling />}
        {page === "lighting" && <Lighting />}
        {page === "hardware" && <Hardware />}
        {page === "monitoring" && <Monitoring />}
        {page === "profiles" && <Profiles />}
        {page === "settings" && <Settings onRunSetup={() => setSetup(true)} />}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        {online && config && <Sidebar />}
        <main className="min-w-0 flex-1 overflow-auto">{body}</main>
      </div>
      <NotificationCenter />
      <Toasts />
    </div>
  );
}
