import { useEffect, useRef } from "react";
import { pixel, scale, isAnimated } from "../lib/effects";
import type { DeviceGroup, EffectSettings, LightingSettings, ZoneInfo } from "../lib/types";
import { zoneUnit } from "../lib/store";

export interface Row { zone: ZoneInfo; name: string; fx: EffectSettings; offset: number; total: number }

/** Same zone → effect resolution as the engine's LightingEngine.Resolve. */
export function resolveRows(s: LightingSettings, groups: DeviceGroup[], zones: ZoneInfo[], nameOf: (z: ZoneInfo) => string): Row[] {
  const live = zones.filter((z) => z.connected);
  return live.map((z) => {
    let fx: EffectSettings = s.global;
    let members = live;
    if (!s.enabled) fx = { ...s.global, effect: "Off" };
    else if (!s.sync)
      for (const g of groups) {
        if (!g.zoneIds.includes(z.id)) continue;
        const gl = s.groups.find((x) => x.groupId === g.id);
        if (!gl) continue;
        fx = gl.effect;
        members = live.filter((m) => g.zoneIds.includes(m.id)).sort((a, b) => g.zoneIds.indexOf(a.id) - g.zoneIds.indexOf(b.id));
        break;
      }
    let offset = 0;
    for (const m of members) { if (m.id === z.id) break; offset += zoneUnit(m); }
    return { zone: z, name: nameOf(z), fx, offset, total: Math.max(1, members.reduce((a, m) => a + zoneUnit(m), 0)) };
  });
}

/**
 * Preview only: draws in the window, never sends anything to the hardware.
 * Renders at up to 30 fps while visible; stops completely when the window is hidden or the preview scrolls away.
 */
export function LedPreview({ rows, brightness, temp, load, paused }:
  { rows: Row[]; brightness: number; temp: number; load: number; paused?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ rows, brightness, temp, load, paused });
  live.current = { rows, brightness, temp, load, paused };
  const t0 = useRef(performance.now());
  const kick = useRef<() => void>(() => {});

  useEffect(() => {
    const cv = canvas.current!;
    const ctx = cv.getContext("2d")!;
    let raf = 0, visible = true, lastDraw = 0, running = false;
    kick.current = () => { if (!running) { running = true; raf = requestAnimationFrame(draw); } };
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick.current(); });
    io.observe(cv);

    function draw(now: number) {
      running = false;
      const { rows, brightness, temp, load, paused } = live.current;
      const animated = rows.some((r) => r.fx.effect !== "Off" && (isAnimated(r.fx) || ["RainbowWave", "Breathing", "ColorCycle", "Strobe"].includes(r.fx.effect)));
      if (now - lastDraw >= 32 || !animated) {
        lastDraw = now;
        const dpr = window.devicePixelRatio || 1;
        const w = cv.clientWidth, rowH = 34;
        const h = Math.max(rowH, rows.length * rowH);
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = `${h}px`; }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const t = (now - t0.current) / 1000;
        const k = brightness / 100;
        const labelW = 150;
        rows.forEach((r, ri) => {
          const cy = ri * rowH + rowH / 2;
          ctx.fillStyle = getComputedStyle(cv).getPropertyValue("--c-muted") || "#8b93a7";
          ctx.font = "500 12px 'Inter Variable', sans-serif";
          ctx.textBaseline = "middle";
          ctx.fillText(r.name.length > 22 ? r.name.slice(0, 21) + "…" : r.name, 0, cy);
          // A hub zone is drawn fan by fan, with a gap between fans. Mirrored or repeating fans all show the first fan's pattern.
          const z = r.zone, hub = z.hubFans > 1 && z.ledsPerFan > 0;
          const per = hub ? z.ledsPerFan : Math.max(1, z.ledCount), fansN = hub ? z.hubFans : 1;
          const n = per * fansN, unit = zoneUnit(z);
          const avail = w - labelW - 8;
          const pitch = Math.min(22, avail / (n + (fansN - 1) * 0.8));
          const gap = pitch * 0.8;
          const rad = Math.max(1.5, Math.min(7, pitch * 0.36));
          for (let i = 0; i < n; i++) {
            const gi = r.offset + (i % unit);
            const c = scale(pixel(r.fx, (gi + 0.5) / r.total, gi, t, temp, load), k);
            const cx = labelW + i * pitch + Math.floor(i / per) * gap + pitch / 2;
            const R = (c >> 16) & 255, G = (c >> 8) & 255, B = c & 255;
            if (R + G + B > 30) {
              ctx.fillStyle = `rgba(${R},${G},${B},0.22)`;
              ctx.beginPath(); ctx.arc(cx, cy, rad * 2.1, 0, Math.PI * 2); ctx.fill();
            }
            ctx.fillStyle = R + G + B > 6 ? `rgb(${R},${G},${B})` : "rgba(128,128,140,0.18)";
            ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill();
          }
        });
      }
      if (visible && document.visibilityState === "visible" && animated && !paused) { running = true; raf = requestAnimationFrame(draw); }
    }

    const onVis = () => { if (document.visibilityState === "visible") { kick.current(); } };
    document.addEventListener("visibilitychange", onVis);
    kick.current();
    return () => { cancelAnimationFrame(raf); running = false; io.disconnect(); document.removeEventListener("visibilitychange", onVis); };
  }, []);

  // Static effects are drawn once; a settings change redraws without restarting the animation clock.
  useEffect(() => kick.current(), [rows, brightness, paused]);

  return <canvas ref={canvas} className="block w-full" aria-label="Lighting preview (not sent to the hardware)" />;
}
