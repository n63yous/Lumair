// 1:1 port of shared/EffectMath.cs so the preview matches what the engine renders.
// Hardware effects (Static, Rainbow Wave, Breathing, Color Cycle, Strobe, Temperature) run inside the
// controllers; their preview is the same math, so speed and timing are close but not identical.
import type { Effect, EffectSettings } from "./types";

export const EFFECTS: { id: Effect; name: string; hardware: boolean; desc: string; colors: number; uses: ("speed" | "direction" | "intensity" | "smoothness")[] }[] = [
  { id: "Static", name: "Static", hardware: true, desc: "One steady color.", colors: 1, uses: [] },
  { id: "RainbowWave", name: "Rainbow Wave", hardware: true, desc: "A rainbow travelling along every strip.", colors: 0, uses: ["speed"] },
  { id: "Breathing", name: "Breathing", hardware: true, desc: "Slowly fades in and out.", colors: 1, uses: ["speed"] },
  { id: "ColorCycle", name: "Color Cycle", hardware: true, desc: "All LEDs move through the spectrum together.", colors: 0, uses: ["speed"] },
  { id: "ColorShift", name: "Color Shift", hardware: false, desc: "Moves between your colors.", colors: 4, uses: ["speed", "direction", "intensity", "smoothness"] },
  { id: "Meteor", name: "Meteor", hardware: false, desc: "A bright head with a sparkling tail.", colors: 1, uses: ["speed", "direction", "intensity"] },
  { id: "Strobe", name: "Strobe", hardware: true, desc: "Short flashes.", colors: 1, uses: ["speed"] },
  { id: "Comet", name: "Comet", hardware: false, desc: "A comet whose tail fades to a second color.", colors: 2, uses: ["speed", "direction", "intensity"] },
  { id: "Gradient", name: "Gradient", hardware: false, desc: "A smooth blend of your colors. Speed 0 keeps it still.", colors: 6, uses: ["speed", "direction"] },
  { id: "Fire", name: "Fire", hardware: false, desc: "Flickering flames.", colors: 0, uses: ["speed", "intensity"] },
  { id: "Aurora", name: "Aurora", hardware: false, desc: "Slow, layered northern lights.", colors: 3, uses: ["speed", "intensity"] },
  { id: "Reactive", name: "Reactive", hardware: false, desc: "Gets faster and brighter with CPU load.", colors: 2, uses: ["speed", "intensity"] },
  { id: "Temperature", name: "Temperature Based", hardware: true, desc: "Blue when cool, red when hot.", colors: 0, uses: [] },
  { id: "Custom", name: "Custom", hardware: false, desc: "Your own color sequence and timing.", colors: 8, uses: ["speed", "direction", "intensity", "smoothness"] },
];

export const effectInfo = (e: Effect) => EFFECTS.find((x) => x.id === e) ?? EFFECTS[0];

export const isHardware = (e: Effect) =>
  e === "Off" || e === "Static" || e === "RainbowWave" || e === "Breathing" || e === "ColorCycle" || e === "Strobe" || e === "Temperature";

export const isAnimated = (s: EffectSettings) => !isHardware(s.effect) && !(s.effect === "Gradient" && s.speed === 0);

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const frac = (x: number) => x - Math.floor(x);

/** Math.Round in .NET rounds halves to even. */
function roundEven(x: number) {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

export const rate = (speed: number) => 0.15 + (clamp(speed, 0, 100) / 100) * 2.85;

const C = (s: EffectSettings, i: number) => {
  const n = s.colors.length;
  if (n === 0) return 0x8b5cf6;
  return s.colors[((i % n) + n) % n];
};

export const rgb = (r: number, g: number, b: number) =>
  ((clamp(roundEven(r), 0, 255) << 16) | (clamp(roundEven(g), 0, 255) << 8) | clamp(roundEven(b), 0, 255)) >>> 0;

export const scale = (c: number, k: number) => rgb(((c >> 16) & 0xff) * k, ((c >> 8) & 0xff) * k, (c & 0xff) * k);

export function mix(a: number, b: number, t: number) {
  t = clamp(t, 0, 1);
  const L = (sh: number) => ((a >> sh) & 0xff) + (((b >> sh) & 0xff) - ((a >> sh) & 0xff)) * t;
  return rgb(L(16), L(8), L(0));
}

export function hsv(h: number, s: number, v: number) {
  h = frac(h / 360) * 6;
  const i = Math.floor(h);
  const f = h - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  const [r, g, b] = i === 0 ? [v, t, p] : i === 1 ? [q, v, p] : i === 2 ? [p, v, t] : i === 3 ? [p, q, v] : i === 4 ? [t, p, v] : [v, p, q];
  return rgb(r * 255, g * 255, b * 255);
}

export function hash(x: number, y: number) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h & 0xffff) / 65535;
}

export function noise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function soft(f: number, smoothness: number) {
  const hold = 1 - clamp(smoothness, 0, 100) / 100;
  if (f <= hold) return 0;
  if (hold >= 1) return 0;
  const x = (f - hold) / (1 - hold);
  return x * x * (3 - 2 * x);
}

function sequence(s: EffectSettings, phase: number) {
  const i = Math.floor(phase);
  return mix(C(s, i), C(s, i + 1), soft(frac(phase), s.smoothness));
}

function gradientAt(s: EffectSettings, x: number, cyclic: boolean) {
  const n = Math.max(1, s.colors.length);
  if (n === 1) return C(s, 0);
  if (cyclic) {
    const p = frac(x) * n;
    const i = Math.floor(p);
    return mix(C(s, i), C(s, i + 1), p - i);
  }
  const q = clamp(x, 0, 1) * (n - 1);
  const j = Math.min(Math.floor(q), n - 2);
  return mix(C(s, j), C(s, j + 1), q - j);
}

const FIRE: [number, number][] = [[0, 0x000000], [0.3, 0x8a0000], [0.55, 0xff3a00], [0.78, 0xff9a00], [1, 0xffe08a]];
function fireColor(heat: number) {
  heat = clamp(heat, 0, 1);
  for (let i = 1; i < FIRE.length; i++)
    if (heat <= FIRE[i][0]) return mix(FIRE[i - 1][1], FIRE[i][1], (heat - FIRE[i - 1][0]) / (FIRE[i][0] - FIRE[i - 1][0]));
  return FIRE[FIRE.length - 1][1];
}

const TEMP: [number, number][] = [[35, 0x0060ff], [50, 0x00ffc0], [62, 0x30ff00], [72, 0xffd000], [82, 0xff0000]];
export function temperatureColor(t: number) {
  if (t <= TEMP[0][0]) return TEMP[0][1];
  for (let i = 1; i < TEMP.length; i++)
    if (t <= TEMP[i][0]) return mix(TEMP[i - 1][1], TEMP[i][1], (t - TEMP[i - 1][0]) / (TEMP[i][0] - TEMP[i - 1][0]));
  return TEMP[TEMP.length - 1][1];
}

/** Color of one LED. pos is 0..1 along its group, index is the LED index, t in seconds, load 0..1. */
export function pixel(s: EffectSettings, pos: number, index: number, t: number, temp: number, load: number): number {
  const r = rate(s.speed);
  const dir = s.direction === 0 ? 1 : -1;
  const p = s.direction === 0 ? pos : 1 - pos;
  const inten = clamp(s.intensity, 0, 100) / 100;
  switch (s.effect) {
    case "Off": return 0;
    case "Static": return C(s, 0);
    case "RainbowWave": return hsv(pos * 360 - dir * t * r * 90, 1, 1);
    case "Breathing": {
      const k = 0.5 - 0.5 * Math.cos(2 * Math.PI * t * r * 0.25);
      return scale(C(s, 0), 0.04 + 0.96 * k);
    }
    case "ColorCycle": return hsv(t * r * 60, 1, 1);
    case "ColorShift": return sequence(s, t * r * 0.25 + inten * p * Math.max(1, s.colors.length));
    case "Meteor": {
      const tail = 0.1 + inten * 0.6;
      const d = frac(t * r * 0.35) * (1 + tail) - p;
      if (d < 0 || d > tail) return 0;
      const k = Math.pow(1 - d / tail, 2.2);
      const sparkle = d < 0.03 ? 1 : 0.7 + 0.3 * hash(index, Math.floor(t * 20));
      return scale(C(s, 0), k * sparkle);
    }
    case "Strobe": return frac(t * r * 2) < 0.15 ? C(s, 0) : 0;
    case "Comet": {
      const tail = 0.15 + inten * 0.6;
      const d = frac(t * r * 0.3) * (1 + tail) - p;
      if (d < 0 || d > tail) return 0;
      const k = 1 - d / tail;
      return scale(mix(C(s, 0), C(s, 1), d / tail), Math.pow(k, 1.4));
    }
    case "Gradient": {
      const animated = s.speed > 0;
      const x = animated ? frac(pos - dir * t * r * 0.1) : p;
      return gradientAt(s, x, animated);
    }
    case "Fire": {
      const heat = noise(index * 0.45, t * r * 1.8) * 0.75 + noise(index * 1.3 + 7, t * r * 4) * 0.25;
      return fireColor(heat * (0.6 + inten * 0.7));
    }
    case "Aurora": {
      const a = 0.5 + 0.5 * Math.sin(pos * 8.17 + t * r * 0.8);
      const b = 0.5 + 0.5 * Math.sin(pos * 4.4 - t * r * 0.55 + 1.7);
      const col = mix(mix(C(s, 0), C(s, 1), a), C(s, 2), b * 0.5);
      const wave = 0.5 + 0.5 * Math.sin(pos * 9 + t * r * 1.3);
      return scale(col, 1 - inten * 0.65 * (1 - wave));
    }
    case "Reactive": {
      const l = clamp(load, 0, 1);
      const wave = 0.5 + 0.5 * Math.sin(pos * 12 - t * (1 + l * 6) * r);
      const k = (0.25 + 0.75 * l) * (1 - inten * 0.5 * (1 - wave));
      return scale(mix(C(s, 0), C(s, 1), l), k);
    }
    case "Temperature": return temperatureColor(temp);
    case "Custom": {
      const dur = 0.5 + ((100 - clamp(s.speed, 0, 100)) / 100) * 4.5;
      return sequence(s, t / dur + inten * p * Math.max(1, s.colors.length));
    }
  }
  return 0;
}

export const hex = (c: number) => "#" + (c & 0xffffff).toString(16).padStart(6, "0").toUpperCase();
export const parseHex = (s: string): number | null => {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(s.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((x) => x + x).join("");
  return parseInt(h, 16);
};
export const css = (c: number, alpha = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${alpha})`;
