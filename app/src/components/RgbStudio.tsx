import { useEffect, useMemo, useRef } from "react";
import { isAnimated, pixel, scale } from "../lib/effects";
import { zoneUnit } from "../lib/store";
import type { ChannelConfig, ZoneInfo } from "../lib/types";
import type { Row } from "./LedPreview";

/*
 * RGB Studio stage: a drawn PC interior whose lit parts are the detected lighting zones.
 *
 * It is a preview. Nothing here talks to the hardware. Colors come from the same effect math the engine uses
 * (lib/effects.ts mirrors shared/EffectMath.cs), so what you see is what the engine renders.
 *
 * Kept light on purpose:
 * - the case, board, fans and glass are drawn once into offscreen layers
 * - three stacked canvases: the case (drawn once), the LEDs (the only per-frame work, capped at 1.25× pixels) and the
 *   outlines and glass (only when the selection or hover changes)
 * - at most 24 fps; 12 fps when animations are reduced in Settings, a still picture when they are off
 * - drawing stops completely for static effects, when paused, when scrolled away, or when the window is hidden
 * - glows use additive strokes and gradients, never shadowBlur (which is expensive)
 */

type Pt = [number, number];
export type ZoneVisual = "board" | "gpu" | "fans" | "strip";
interface FanPos { x: number; y: number; r: number }
interface Box { x: number; y: number; w: number; h: number }

export interface SceneEl {
  zoneId: string;
  visual: ZoneVisual;
  /** Fan rings (visual "fans"). */
  fans: FanPos[];
  /** LED paths (strips, motherboard accents, GPU light bar). */
  paths: Pt[][];
  /** LEDs per fan ring. */
  per: number;
  /** LEDs drawn along the paths. */
  count: number;
  /** Fans on the header that didn't fit in the picture. */
  overflow: number;
  /** Where the name tag goes (the first part). */
  box: Box;
  /** Outline and click areas: one per separate part (the motherboard has two). */
  parts: Box[];
}

export interface Scene { els: SceneEl[]; hidden: string[]; key: string }

const W = 1000, H = 600;

// Where things go in the drawing (virtual 1000 × 600 canvas).
const FAN_GROUPS = [
  { slot: "front", cap: 3, at: (i: number): FanPos => ({ x: 878, y: 128 + i * 132, r: 56 }) },
  { slot: "top", cap: 3, at: (i: number): FanPos => ({ x: 450 + i * 120, y: 62, r: 40 }) },
  { slot: "rear", cap: 1, at: (): FanPos => ({ x: 150, y: 212, r: 56 }) },
];
const STRIP_SLOTS: Pt[][] = [
  [[48, 476], [952, 476]],          // along the PSU shroud
  [[36, 56], [36, 440]],            // up the front-left edge
  [[300, 422], [760, 422]],         // under the graphics card
];
const BOARD_PATHS: Pt[][] = [
  [[324, 128], [324, 292]],         // I/O shroud edge
  [[598, 444], [742, 444]],         // chipset heatsink
];
const GPU_PATH: Pt[] = [[298, 337], [762, 337]];

/** Kind of zone, from what the engine reports. */
export function zoneClass(z: ZoneInfo): "board" | "gpu" | "argb" {
  if (z.id.startsWith("gpu-rgb") || z.id === "sim:gpu" || /graphics|gpu/i.test(z.name)) return "gpu";
  return z.ledCountConfigurable ? "argb" : "board";
}

/** How a zone is drawn. ARGB headers follow the user's choice; "auto" draws hubs as fans and the rest as a strip. */
export function visualOf(z: ZoneInfo, ch?: ChannelConfig): ZoneVisual {
  const c = zoneClass(z);
  if (c !== "argb") return c;
  const v = ch?.visual ?? "auto";
  if (v === "fans" || v === "strip") return v;
  return z.hubFans > 1 ? "fans" : "strip";
}

const physical = (z: ZoneInfo) => (z.hubFans > 1 && z.ledsPerFan > 0 ? z.hubFans * z.ledsPerFan : Math.max(1, z.ledCount));

function bounds(points: Pt[], pad: number): Box {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
}

/** Places every zone in the picture. */
export function buildScene(zones: ZoneInfo[], channels: ChannelConfig[]): Scene {
  const els: SceneEl[] = [], hidden: string[] = [];
  const freeGroups = new Set(FAN_GROUPS.map((g) => g.slot));
  const freeStrips = [...STRIP_SLOTS];
  const boards = zones.filter((z) => zoneClass(z) === "board");
  let boardIdx = 0, gpuUsed = false;
  const strip = (z: ZoneInfo) => {
    const p = freeStrips.shift();
    if (!p) { hidden.push(z.id); return; }
    const b = bounds(p, 14);
    els.push({ zoneId: z.id, visual: "strip", fans: [], paths: [p], per: 0, count: physical(z), overflow: 0, box: b, parts: [b] });
  };
  for (const z of zones) {
    const ch = channels.find((c) => c.id === z.id);
    const v = visualOf(z, ch);
    if (v === "board") {
      const paths = boards.length === 1 ? BOARD_PATHS : BOARD_PATHS[boardIdx] ? [BOARD_PATHS[boardIdx]] : [];
      boardIdx++;
      if (!paths.length) { strip(z); continue; }
      const parts = paths.map((p) => bounds(p, 16));
      els.push({ zoneId: z.id, visual: "board", fans: [], paths, per: 0, count: Math.max(1, z.ledCount), overflow: 0, box: parts[0], parts });
    } else if (v === "gpu") {
      if (gpuUsed) { strip(z); continue; }
      gpuUsed = true;
      const b = { x: 262, y: 322, w: 536, h: 96 };
      els.push({ zoneId: z.id, visual: "gpu", fans: [], paths: [GPU_PATH], per: 0, count: Math.max(1, z.ledCount), overflow: 0, box: b, parts: [b] });
    } else if (v === "fans") {
      const hub = z.hubFans > 1 && z.ledsPerFan > 0;
      const n = hub ? z.hubFans : 1;
      const per = hub ? z.ledsPerFan : Math.max(1, z.ledCount);
      const order = n === 1 ? ["rear", "front", "top"] : ["front", "top", "rear"];
      const slot = order.find((s) => freeGroups.has(s) && FAN_GROUPS.find((g) => g.slot === s)!.cap >= n)
        ?? FAN_GROUPS.filter((g) => freeGroups.has(g.slot)).sort((a, b) => b.cap - a.cap)[0]?.slot;
      if (!slot) { strip(z); continue; }
      freeGroups.delete(slot);
      const g = FAN_GROUPS.find((x) => x.slot === slot)!;
      const fans = Array.from({ length: Math.min(n, g.cap) }, (_, i) => g.at(i));
      const pts: Pt[] = fans.flatMap((f) => [[f.x - f.r * 1.12, f.y - f.r * 1.12], [f.x + f.r * 1.12, f.y + f.r * 1.12]] as Pt[]);
      const b = bounds(pts, 6);
      els.push({ zoneId: z.id, visual: "fans", fans, paths: [], per, count: per * fans.length, overflow: Math.max(0, n - g.cap), box: b, parts: [b] });
    } else strip(z);
  }
  const key = els.map((e) => `${e.zoneId}:${e.visual}:${e.fans.length}:${e.paths.length}:${e.box.x}`).join("|");
  return { els, hidden, key };
}

// ------------------------------------------------------------------ static drawing (once per size / layout)

function rr(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

function fanBody(c: CanvasRenderingContext2D, f: FanPos) {
  const { x, y, r } = f;
  const s = r * 1.12;
  rr(c, x - s, y - s, 2 * s, 2 * s, r * 0.2);
  c.fillStyle = "#0d111a"; c.fill();
  c.strokeStyle = "rgba(255,255,255,0.06)"; c.lineWidth = 1.2; c.stroke();
  for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {   // screw holes
    c.beginPath(); c.arc(x + dx * s * 0.8, y + dy * s * 0.8, r * 0.05, 0, Math.PI * 2); c.fillStyle = "#05070b"; c.fill();
  }
  c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = "#06080d"; c.fill();
  c.beginPath(); c.arc(x, y, r * 0.9, 0, Math.PI * 2); c.strokeStyle = "#141a26"; c.lineWidth = r * 0.12; c.stroke();
  const ri = r * 0.27, ro = r * 0.8;
  for (let k = 0; k < 7; k++) {
    const a = (k * Math.PI * 2) / 7;
    const P = (rad: number, ang: number): Pt => [x + Math.cos(ang) * rad, y + Math.sin(ang) * rad];
    const [x0, y0] = P(ri, a), [x1, y1] = P(ro, a + 0.42), [x2, y2] = P(ro, a + 0.86), [x3, y3] = P(ri, a + 0.5);
    const [c0x, c0y] = P(r * 0.6, a + 0.02), [c1x, c1y] = P(r * 0.62, a + 0.6);
    c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(c0x, c0y, x1, y1);
    c.lineTo(x2, y2); c.quadraticCurveTo(c1x, c1y, x3, y3); c.closePath();
    c.fillStyle = "rgba(160,170,200,0.075)"; c.fill();
    c.strokeStyle = "rgba(255,255,255,0.05)"; c.lineWidth = 1; c.stroke();
  }
  c.beginPath(); c.arc(x, y, ri, 0, Math.PI * 2); c.fillStyle = "#121722"; c.fill();
  c.strokeStyle = "rgba(255,255,255,0.08)"; c.lineWidth = 1; c.stroke();
}

function groove(c: CanvasRenderingContext2D, path: Pt[], width: number) {
  c.beginPath(); c.moveTo(path[0][0], path[0][1]);
  for (const p of path.slice(1)) c.lineTo(p[0], p[1]);
  c.lineCap = "round"; c.strokeStyle = "#080b11"; c.lineWidth = width; c.stroke();
  c.strokeStyle = "rgba(255,255,255,0.05)"; c.lineWidth = 1; c.stroke();
  c.lineCap = "butt";
}

function drawCase(c: CanvasRenderingContext2D, scene: Scene) {
  // Case shell and back panel.
  rr(c, 6, 6, W - 12, H - 12, 22);
  const shell = c.createLinearGradient(0, 0, 0, H);
  shell.addColorStop(0, "#0c1018"); shell.addColorStop(1, "#080a10");
  c.fillStyle = shell; c.fill();
  c.strokeStyle = "rgba(255,255,255,0.08)"; c.lineWidth = 2; c.stroke();
  // Back-panel perforation (sparse dots, cheap and once only).
  c.fillStyle = "rgba(255,255,255,0.018)";
  for (let yy = 30; yy < 460; yy += 14) for (let xx = 60; xx < 240; xx += 14) c.fillRect(xx, yy, 2, 2);

  // AIO radiator behind the front fans, and its tubes to the pump.
  rr(c, 812, 58, 132, 400, 10); c.fillStyle = "#0b0f16"; c.fill();
  c.strokeStyle = "rgba(255,255,255,0.05)"; c.lineWidth = 1; c.stroke();
  c.strokeStyle = "rgba(255,255,255,0.03)";
  for (let yy = 66; yy < 452; yy += 5) { c.beginPath(); c.moveTo(818, yy); c.lineTo(938, yy); c.stroke(); }

  // Motherboard.
  rr(c, 250, 110, 512, 362, 10);
  const pcb = c.createLinearGradient(250, 110, 762, 472);
  pcb.addColorStop(0, "#131a27"); pcb.addColorStop(1, "#0f1420");
  c.fillStyle = pcb; c.fill(); c.strokeStyle = "rgba(255,255,255,0.07)"; c.lineWidth = 1.2; c.stroke();
  c.strokeStyle = "rgba(139,92,246,0.06)"; c.lineWidth = 1;   // faint traces
  for (let i = 0; i < 9; i++) {
    c.beginPath(); c.moveTo(560 + i * 6, 290); c.lineTo(560 + i * 6, 316); c.lineTo(600 + i * 9, 360); c.stroke();
    c.beginPath(); c.moveTo(340, 150 + i * 13); c.lineTo(420, 150 + i * 13); c.lineTo(436, 166 + i * 13); c.stroke();
  }
  for (const [hx, hy] of [[264, 124], [748, 124], [264, 458], [748, 458], [505, 124]]) {
    c.beginPath(); c.arc(hx, hy, 3.5, 0, Math.PI * 2); c.fillStyle = "#06080c"; c.fill();
  }
  // I/O shroud.
  rr(c, 252, 114, 66, 186, 8);
  const shroud = c.createLinearGradient(252, 0, 318, 0);
  shroud.addColorStop(0, "#0b0f17"); shroud.addColorStop(1, "#171e2c");
  c.fillStyle = shroud; c.fill(); c.strokeStyle = "rgba(255,255,255,0.07)"; c.stroke();
  // Chipset heatsink.
  rr(c, 592, 420, 158, 40, 8); c.fillStyle = "#151c29"; c.fill(); c.strokeStyle = "rgba(255,255,255,0.07)"; c.stroke();
  // Memory (illustration only).
  for (let i = 0; i < 4; i++) {
    rr(c, 610 + i * 22, 134, 13, 154, 3); c.fillStyle = "#171e2b"; c.fill();
    c.strokeStyle = "rgba(255,255,255,0.06)"; c.stroke();
  }
  // Tubes, then the CPU pump block on top.
  c.strokeStyle = "#0a0d13"; c.lineWidth = 11; c.lineCap = "round";
  for (const dy of [-14, 14]) {
    c.beginPath(); c.moveTo(538, 210 + dy); c.bezierCurveTo(660, 210 + dy, 700, 96 + dy * 1.2, 812, 92 + dy); c.stroke();
  }
  c.lineCap = "butt";
  c.beginPath(); c.arc(500, 212, 48, 0, Math.PI * 2);
  const pump = c.createRadialGradient(488, 198, 6, 500, 212, 50);
  pump.addColorStop(0, "#1d2433"); pump.addColorStop(1, "#0b0f16");
  c.fillStyle = pump; c.fill(); c.strokeStyle = "rgba(255,255,255,0.09)"; c.lineWidth = 1.5; c.stroke();
  c.beginPath(); c.arc(500, 212, 30, 0, Math.PI * 2); c.strokeStyle = "rgba(255,255,255,0.05)"; c.lineWidth = 1; c.stroke();

  // Graphics card (side view).
  rr(c, 270, 330, 520, 82, 10);
  const gpu = c.createLinearGradient(0, 330, 0, 412);
  gpu.addColorStop(0, "#1a2130"); gpu.addColorStop(1, "#0d1119");
  c.fillStyle = gpu; c.fill(); c.strokeStyle = "rgba(255,255,255,0.08)"; c.lineWidth = 1.2; c.stroke();
  c.strokeStyle = "rgba(255,255,255,0.035)";
  for (let xx = 300; xx < 770; xx += 12) { c.beginPath(); c.moveTo(xx, 352); c.lineTo(xx - 10, 400); c.stroke(); }
  rr(c, 262, 336, 10, 70, 3); c.fillStyle = "#2a3142"; c.fill();   // bracket

  // PSU shroud.
  rr(c, 18, 470, W - 36, 112, 12); c.fillStyle = "#0a0d14"; c.fill();
  c.strokeStyle = "rgba(255,255,255,0.07)"; c.lineWidth = 1.2; c.stroke();
  c.fillStyle = "rgba(255,255,255,0.02)";
  for (let xx = 60; xx < 940; xx += 18) for (let yy = 500; yy < 566; yy += 18) { c.beginPath(); c.arc(xx, yy, 3, 0, Math.PI * 2); c.fill(); }

  // LED channels and fan bodies for the zones in the picture.
  for (const el of scene.els) {
    if (el.visual === "fans") el.fans.forEach((f) => fanBody(c, f));
    else el.paths.forEach((p) => groove(c, p, el.visual === "strip" ? 9 : 7));
  }
}

function drawGlass(c: CanvasRenderingContext2D) {
  const g = c.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "rgba(255,255,255,0.045)");
  g.addColorStop(0.35, "rgba(255,255,255,0)");
  g.addColorStop(0.62, "rgba(255,255,255,0)");
  g.addColorStop(0.7, "rgba(255,255,255,0.025)");
  g.addColorStop(0.78, "rgba(255,255,255,0)");
  rr(c, 6, 6, W - 12, H - 12, 22); c.fillStyle = g; c.fill();
  c.strokeStyle = "rgba(255,255,255,0.05)"; c.lineWidth = 6; c.stroke();
}

// ------------------------------------------------------------------ live drawing

const rgbStr = (r: number, g: number, b: number, a: number) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

/** LED segment ends along an element's paths (x1, y1, x2, y2 per LED), worked out once per scene, not every frame. */
const segCache = new WeakMap<SceneEl, Float32Array>();
function ledSegments(el: SceneEl): Float32Array {
  let out = segCache.get(el);
  if (out) return out;
  const n = el.count;
  out = new Float32Array(n * 4);
  const segs = el.paths.map((path) => {
    const lens = path.slice(1).map((q, i) => Math.hypot(q[0] - path[i][0], q[1] - path[i][1]));
    return { path, lens, len: lens.reduce((a, b) => a + b, 0) };
  });
  const pitch = segs.reduce((a, s) => a + s.len, 0) / Math.max(1, n);
  let d0 = 0;
  for (const s of segs) {
    const from = Math.ceil(d0 / pitch - 1e-6), to = Math.min(n, Math.ceil((d0 + s.len) / pitch - 1e-6));
    for (let i = from; i < to; i++) {
      const a = pathPoint(s.path, s.lens, i * pitch - d0), b = pathPoint(s.path, s.lens, Math.min(s.len, (i + 1) * pitch - d0 + 0.6));
      out.set([a[0], a[1], b[0], b[1]], i * 4);
    }
    d0 += s.len;
  }
  segCache.set(el, out);
  return out;
}

function pathPoint(path: Pt[], lens: number[], d: number): Pt {
  let acc = 0;
  for (let i = 0; i < lens.length; i++) {
    if (acc + lens[i] >= d || i === lens.length - 1) {
      const t = lens[i] ? Math.min(1, (d - acc) / lens[i]) : 0;
      return [path[i][0] + (path[i + 1][0] - path[i][0]) * t, path[i][1] + (path[i + 1][1] - path[i][1]) * t];
    }
    acc += lens[i];
  }
  return path[0];
}

export interface StageProps {
  scene: Scene;
  rows: Row[];
  brightness: number;
  temp: number;
  load: number;
  paused?: boolean;
  selected?: string | null;
  names: Record<string, string>;
  onSelect?: (zoneId: string) => void;
}

export function RgbStage(props: StageProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);     // animated LEDs
  const baseRef = useRef<HTMLCanvasElement>(null);    // the case, drawn once
  const topRef = useRef<HTMLCanvasElement>(null);     // outlines, name tag and glass: only on selection or hover changes
  const live = useRef(props);
  live.current = props;
  const kick = useRef<() => void>(() => {});
  const transitionUntil = useRef(0);
  const hover = useRef<string | null>(null);

  useEffect(() => {
    const cv = canvas.current!, baseCv = baseRef.current!, topCv = topRef.current!, box = wrap.current!;
    const ctx = cv.getContext("2d")!, bctx = baseCv.getContext("2d")!, tctx = topCv.getContext("2d")!;
    let raf = 0, running = false, visible = true, lastDraw = 0, lastT = 0;
    let layerKey = "", topKey = "";
    const cur = new Map<string, Float32Array>();   // eased colors per zone (r,g,b per LED)
    const t0 = performance.now();

    /** Size a canvas to the box; true when it changed (which also clears it). */
    const fit = (c: HTMLCanvasElement, w: number, h: number, dpr: number) => {
      const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
      if (c.width === pw && c.height === ph) return false;
      c.width = pw; c.height = ph;
      return true;
    };
    const toScene = (c: CanvasRenderingContext2D, el: HTMLCanvasElement) => c.setTransform(el.width / W, 0, 0, el.height / H, 0, 0);

    function draw(now: number) {
      running = false;
      const p = live.current;
      const rowsById = new Map(p.rows.map((r) => [r.zone.id, r]));
      const effectsMove = p.rows.some((r) => r.fx.effect !== "Off" && (isAnimated(r.fx) || ["RainbowWave", "Breathing", "ColorCycle", "Strobe"].includes(r.fx.effect)));
      const settling = now < transitionUntil.current;
      // Follows the app's animation setting: 24 fps, 12 fps when reduced, a still picture when off.
      const anim = document.documentElement.dataset.anim;
      const animated = effectsMove && anim !== "off";
      const frameMs = anim === "reduced" ? 83 : 41;
      if (now - lastDraw < frameMs && (animated || settling)) { schedule(animated || settling); return; }
      const dt = lastT ? Math.min(0.2, (now - lastT) / 1000) : 1;
      lastDraw = now; lastT = now;

      // The static layers are drawn once at full sharpness. The LED layer is capped: it is soft light, and a full
      // high-DPI canvas would cost a lot of fill every frame for no visible gain.
      const dpr = window.devicePixelRatio || 1;
      const w = box.clientWidth, h = Math.round((w * H) / W);
      box.style.height = `${h}px`;
      const resized = fit(baseCv, w, h, dpr);
      fit(topCv, w, h, dpr);
      fit(cv, w, h, Math.min(1.25, dpr));
      const key = `${p.scene.key}@${baseCv.width}x${baseCv.height}`;
      if (key !== layerKey || resized) {
        bctx.setTransform(1, 0, 0, 1, 0, 0); bctx.clearRect(0, 0, baseCv.width, baseCv.height);
        toScene(bctx, baseCv); drawCase(bctx, p.scene);
        layerKey = key; topKey = "";
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      toScene(ctx, cv);

      const t = (now - t0) / 1000, k = p.brightness / 100;
      const ease = settling ? 1 - Math.exp(-dt / 0.08) : 1;
      let sr = 0, sg = 0, sb = 0, sn = 0;
      ctx.globalCompositeOperation = "lighter";

      for (const el of p.scene.els) {
        const row = rowsById.get(el.zoneId);
        const z = row?.zone;
        const n = el.count;
        let arr = cur.get(el.zoneId);
        if (!arr || arr.length !== n * 3) { arr = new Float32Array(n * 3); cur.set(el.zoneId, arr); }
        // Target colors: physical LED i → effect index, exactly like the engine (hub fans may repeat the pattern).
        const unit = z ? zoneUnit(z) : 1;
        const hubRepeat = !!z && z.hubFans > 1 && z.repeat;
        for (let i = 0; i < n; i++) {
          let c = 0;
          if (row && z) {
            const phys = el.visual === "fans" ? (hubRepeat ? i % el.per : i) : i;
            const gi = row.offset + (phys % unit);
            c = scale(pixel(row.fx, (gi + 0.5) / row.total, gi, t, p.temp, p.load), k);
          }
          const tr = (c >> 16) & 255, tg = (c >> 8) & 255, tb = c & 255;
          arr[i * 3] += (tr - arr[i * 3]) * ease; arr[i * 3 + 1] += (tg - arr[i * 3 + 1]) * ease; arr[i * 3 + 2] += (tb - arr[i * 3 + 2]) * ease;
        }
        const lit = (i: number) => arr![i * 3] + arr![i * 3 + 1] + arr![i * 3 + 2] > 8;
        const col = (i: number, a: number) => rgbStr(arr![i * 3], arr![i * 3 + 1], arr![i * 3 + 2], a);
        const off = !row;   // disconnected: drawn dark

        if (el.visual === "fans") {
          el.fans.forEach((f, fi) => {
            let fr = 0, fg = 0, fb = 0;
            for (let j = 0; j < el.per; j++) { const i = fi * el.per + j; fr += arr![i * 3]; fg += arr![i * 3 + 1]; fb += arr![i * 3 + 2]; }
            fr /= el.per; fg /= el.per; fb /= el.per;
            sr += fr; sg += fg; sb += fb; sn++;
            if (fr + fg + fb > 8) {   // light spilling onto the blades
              const g = ctx.createRadialGradient(f.x, f.y, f.r * 0.15, f.x, f.y, f.r * 1.05);
              g.addColorStop(0, rgbStr(fr, fg, fb, 0.05)); g.addColorStop(0.72, rgbStr(fr, fg, fb, 0.32)); g.addColorStop(1, rgbStr(fr, fg, fb, 0));
              ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 1.05, 0, Math.PI * 2); ctx.fill();
            }
            // Ring: one core pass per LED. The soft glow comes from the gradient above, not a second wide pass.
            const step = (Math.PI * 2) / el.per;
            ctx.lineWidth = f.r * 0.11;
            for (let j = 0; j < el.per; j++) {
              const i = fi * el.per + j;
              ctx.strokeStyle = lit(i) ? col(i, 1) : off ? "#151a24" : "#1a1f2b";
              ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 0.9, -Math.PI / 2 + j * step, -Math.PI / 2 + (j + 1) * step + 0.004); ctx.stroke();
            }
          });
        } else {
          // LEDs spread evenly along all paths of the element (positions cached per scene).
          const seg = ledSegments(el);
          const coreW = el.visual === "strip" ? 5 : el.visual === "gpu" ? 4.5 : 4;
          ctx.lineCap = "butt";
          for (const [lw, alpha] of [[coreW * 4, 0.16], [coreW, 1]] as const) {
            ctx.lineWidth = lw;
            if (alpha === 1) {   // unlit LEDs: one dark stroke for all of them
              ctx.strokeStyle = off ? "#151a24" : "#1a1f2b"; ctx.beginPath();
              let any = false;
              for (let i = 0; i < n; i++) if (!lit(i)) { any = true; ctx.moveTo(seg[i * 4], seg[i * 4 + 1]); ctx.lineTo(seg[i * 4 + 2], seg[i * 4 + 3]); }
              if (any) ctx.stroke();
            }
            for (let i = 0; i < n; i++) {
              if (!lit(i)) continue;
              ctx.strokeStyle = col(i, alpha);
              ctx.beginPath(); ctx.moveTo(seg[i * 4], seg[i * 4 + 1]); ctx.lineTo(seg[i * 4 + 2], seg[i * 4 + 3]); ctx.stroke();
            }
          }
          for (let i = 0; i < n; i++) { sr += arr[i * 3] / n; sg += arr[i * 3 + 1] / n; sb += arr[i * 3 + 2] / n; }
          sn++;
        }
      }

      // Ambient light from everything that's lit, washing over the inside of the case.
      if (sn && sr + sg + sb > 12) {
        const g = ctx.createRadialGradient(520, 300, 40, 520, 300, 560);
        g.addColorStop(0, rgbStr(sr / sn, sg / sn, sb / sn, 0.1)); g.addColorStop(1, rgbStr(sr / sn, sg / sn, sb / sn, 0));
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      }
      ctx.globalCompositeOperation = "source-over";

      // Selection and hover outlines with a name tag, under the glass. Redrawn only when they change.
      const tk = `${layerKey}|${p.selected}|${hover.current}|${p.selected ? p.names[p.selected] : ""}|${hover.current ? p.names[hover.current] : ""}`;
      if (tk !== topKey) { topKey = tk; drawTop(p); }
      schedule((animated && !p.paused) || settling);
    }

    function drawTop(p: StageProps) {
      const ctx = tctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, topCv.width, topCv.height);
      toScene(ctx, topCv);
      for (const el of p.scene.els) {
        const sel = el.zoneId === p.selected, hov = el.zoneId === hover.current;
        if (!sel && !hov) continue;
        const b = el.box;
        ctx.setLineDash(sel ? [7, 5] : []);
        ctx.strokeStyle = sel ? "rgba(139,92,246,0.95)" : "rgba(255,255,255,0.28)";
        ctx.lineWidth = sel ? 2 : 1.5;
        for (const q of el.parts) { rr(ctx, q.x, q.y, q.w, q.h, 12); ctx.stroke(); }
        ctx.setLineDash([]);
        const label = (p.names[el.zoneId] ?? el.zoneId) + (el.overflow ? `  +${el.overflow} more` : "");
        ctx.font = "600 13px 'Inter Variable', sans-serif";
        const tw = ctx.measureText(label).width + 18;
        const lx = Math.min(W - tw - 10, Math.max(10, b.x)), ly = b.y > 34 ? b.y - 28 : b.y + b.h + 6;
        rr(ctx, lx, ly, tw, 22, 11);
        ctx.fillStyle = sel ? "rgba(139,92,246,0.92)" : "rgba(20,25,36,0.92)"; ctx.fill();
        ctx.fillStyle = "#fff"; ctx.textBaseline = "middle"; ctx.fillText(label, lx + 9, ly + 11.5);
      }

      drawGlass(ctx);
    }

    function schedule(more: boolean) {
      if (more && visible && document.visibilityState === "visible" && !running) { running = true; raf = requestAnimationFrame(draw); }
    }
    kick.current = () => { if (!running) { running = true; raf = requestAnimationFrame(draw); } };

    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick.current(); });
    io.observe(box);
    const ro = new ResizeObserver(() => kick.current());
    ro.observe(box);
    const onVis = () => { if (document.visibilityState === "visible") kick.current(); };
    document.addEventListener("visibilitychange", onVis);

    const hit = (ev: MouseEvent): string | null => {
      const r = topCv.getBoundingClientRect();
      const x = ((ev.clientX - r.left) / r.width) * W, y = ((ev.clientY - r.top) / r.height) * H;
      const els = live.current.scene.els;
      for (const el of els) if (el.fans.some((f) => Math.hypot(x - f.x, y - f.y) <= f.r * 1.12)) return el.zoneId;
      // Smallest part wins, so neighbouring parts can always be picked.
      let best: { id: string; area: number } | null = null;
      for (const el of els)
        for (const q of el.parts)
          if (x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h && (!best || q.w * q.h < best.area)) best = { id: el.zoneId, area: q.w * q.h };
      return best?.id ?? null;
    };
    const onMove = (ev: MouseEvent) => {
      const id = hit(ev);
      topCv.style.cursor = id ? "pointer" : "default";
      if (id !== hover.current) { hover.current = id; kick.current(); }
    };
    const onLeave = () => { if (hover.current) { hover.current = null; kick.current(); } };
    const onClick = (ev: MouseEvent) => { const id = hit(ev); if (id) live.current.onSelect?.(id); };
    topCv.addEventListener("mousemove", onMove);
    topCv.addEventListener("mouseleave", onLeave);
    topCv.addEventListener("click", onClick);

    kick.current();
    return () => {
      cancelAnimationFrame(raf); running = false; io.disconnect(); ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      topCv.removeEventListener("mousemove", onMove); topCv.removeEventListener("mouseleave", onLeave); topCv.removeEventListener("click", onClick);
    };
  }, []);

  // A real change to the lighting fades in over a moment. Status polls create new objects every second, so compare
  // content, not identity: otherwise a static effect would keep redrawing.
  const lightKey = JSON.stringify(props.rows.map((r) => [r.zone.id, r.offset, r.total, r.fx, r.zone.ledCount, r.zone.hubFans, r.zone.ledsPerFan, r.zone.repeat]))
    + "|" + props.brightness;
  useEffect(() => { transitionUntil.current = performance.now() + 450; kick.current(); }, [lightKey]);
  // Temperature and load only matter to the effects that follow them: a single redraw each time they change.
  const follows = props.rows.some((r) => r.fx.effect === "Temperature" || r.fx.effect === "Reactive");
  useEffect(() => { if (follows) kick.current(); }, [follows, props.temp, props.load]);
  useEffect(() => kick.current(), [props.paused, props.selected, props.scene]);

  return (
    <div ref={wrap} className="relative w-full overflow-hidden rounded-xl">
      <canvas ref={baseRef} className="absolute inset-0 h-full w-full" aria-hidden />
      {/* Additive blend, so the LED layer lights up the case exactly like drawing it on top would. */}
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" style={{ mixBlendMode: "plus-lighter" }} aria-hidden />
      <canvas ref={topRef} className="absolute inset-0 h-full w-full"
        role="img" aria-label="Preview drawing of the PC's lighting. Click a lit part to select its zone. Nothing here is sent to the hardware." />
    </div>
  );
}

/** Memoized scene for the given zones and channel settings. */
export function useScene(zones: ZoneInfo[], channels: ChannelConfig[]) {
  const sig = zones.map((z) => `${z.id}:${z.ledCount}:${z.hubFans}:${z.ledsPerFan}:${z.ledCountConfigurable}`).join("|")
    + "#" + channels.map((c) => `${c.id}:${c.visual}`).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => buildScene(zones, channels), [sig]);
}
