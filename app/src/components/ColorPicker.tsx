import { useEffect, useRef, useState } from "react";
import { hex, hsv, parseHex } from "../lib/effects";
import { NumberField, TextInput } from "./ui";

const SWATCHES = [0x8b5cf6, 0x06b6d4, 0xffffff, 0xff0000, 0xff6a00, 0xffd000, 0x30ff00, 0x00ffc0, 0x0060ff, 0xff00c8, 0xff2d55, 0x7c3aed];

function toHsv(c: number) {
  const r = ((c >> 16) & 255) / 255, g = ((c >> 8) & 255) / 255, b = (c & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

/** Hue/saturation wheel + brightness, HEX and RGB entry. */
export function ColorPicker({ value, onChange, size = 168 }: { value: number; onChange: (c: number) => void; size?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [hsvState, setHsv] = useState(() => toHsv(value));
  const [hexText, setHexText] = useState(hex(value));
  const last = useRef(value);

  useEffect(() => {
    if (value !== last.current) { setHsv(toHsv(value)); last.current = value; }
    setHexText(hex(value));
  }, [value]);

  useEffect(() => {
    const cv = canvas.current!;
    const dpr = window.devicePixelRatio || 1;
    const n = Math.round(size * dpr);
    cv.width = n; cv.height = n;
    const ctx = cv.getContext("2d")!;
    const img = ctx.createImageData(n, n);
    const r = n / 2;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const dx = x - r + 0.5, dy = y - r + 0.5;
        const d = Math.sqrt(dx * dx + dy * dy);
        const i = (y * n + x) * 4;
        if (d > r) { img.data[i + 3] = 0; continue; }
        const c = hsv((Math.atan2(dy, dx) * 180) / Math.PI + 360, d / r, 1);
        img.data[i] = (c >> 16) & 255; img.data[i + 1] = (c >> 8) & 255; img.data[i + 2] = c & 255;
        img.data[i + 3] = d > r - 1 ? Math.round((r - d) * 255) : 255;
      }
    ctx.putImageData(img, 0, 0);
  }, [size]);

  const emit = (h: number, s: number, v: number) => {
    setHsv({ h, s, v });
    const c = hsv(h, s, v);
    last.current = c;
    onChange(c);
  };

  const pick = (e: React.PointerEvent) => {
    const rect = canvas.current!.getBoundingClientRect();
    const dx = e.clientX - rect.left - rect.width / 2, dy = e.clientY - rect.top - rect.height / 2;
    const r = rect.width / 2;
    const s = Math.min(1, Math.sqrt(dx * dx + dy * dy) / r);
    const h = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    emit(h, s, hsvState.v || 1);
  };

  const angle = (hsvState.h * Math.PI) / 180;
  const mx = size / 2 + Math.cos(angle) * hsvState.s * (size / 2);
  const my = size / 2 + Math.sin(angle) * hsvState.s * (size / 2);
  const R = (value >> 16) & 255, G = (value >> 8) & 255, B = value & 255;
  const setRgb = (r: number, g: number, b: number) => { const c = (r << 16) | (g << 8) | b; setHsv(toHsv(c)); last.current = c; onChange(c); };

  return (
    <div className="flex gap-5">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <canvas
          ref={canvas}
          style={{ width: size, height: size, filter: `brightness(${0.25 + hsvState.v * 0.75})` }}
          className="cursor-crosshair rounded-full"
          onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); pick(e); }}
          onPointerMove={(e) => e.buttons === 1 && pick(e)}
          aria-label="Color wheel"
        />
        <span className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,.4)]"
          style={{ left: mx, top: my, background: hex(value) }} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div>
          <div className="mb-1 text-[12px] text-muted">Brightness</div>
          <input type="range" className="lum-range" min={0} max={100} value={Math.round(hsvState.v * 100)}
            style={{ ["--fill" as string]: `${hsvState.v * 100}%` }}
            aria-label="Color brightness"
            onChange={(e) => emit(hsvState.h, hsvState.s, Number(e.target.value) / 100)} />
        </div>
        <div className="flex items-center gap-2">
          <span className="h-8 w-8 shrink-0 rounded-lg border border-line-strong" style={{ background: hex(value) }} />
          <TextInput label="HEX color" value={hexText} className="num w-24 uppercase" onChange={setHexText}
            onCommit={() => { const c = parseHex(hexText); if (c !== null && c !== value) setRgb((c >> 16) & 255, (c >> 8) & 255, c & 255); else setHexText(hex(value)); }} />
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(["R", "G", "B"] as const).map((k, i) => (
            <label key={k} className="flex flex-col gap-0.5 text-[10.5px] text-faint">
              {k}
              <NumberField label={["Red", "Green", "Blue"][i]} value={[R, G, B][i]} min={0} max={255}
                onChange={(v) => setRgb(i === 0 ? v : R, i === 1 ? v : G, i === 2 ? v : B)} />
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SWATCHES.map((c) => (
            <button key={c} title={hex(c)} aria-label={`Use ${hex(c)}`} onClick={() => setRgb((c >> 16) & 255, (c >> 8) & 255, c & 255)}
              className="h-5 w-5 rounded-md border border-line-strong transition-transform hover:scale-110" style={{ background: hex(c) }} />
          ))}
        </div>
      </div>
    </div>
  );
}
