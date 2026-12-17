// Mirrors shared/Defaults.cs.
import type { CurvePoint, FanSettings, FanStatus } from "./types";

export const COOLING_PRESETS = ["Silent", "Balanced", "Performance", "Extreme"] as const;
export type CoolingPreset = (typeof COOLING_PRESETS)[number];

export const PRESET_INFO: Record<CoolingPreset, string> = {
  Silent: "Quietest. Lets parts run warmer.",
  Balanced: "A good mix of noise and temperature.",
  Performance: "Cooler, more audible under load.",
  Extreme: "Maximum cooling, loud.",
};

const P = (pairs: [number, number][]): CurvePoint[] => pairs.map(([temp, percent]) => ({ temp, percent }));

export function cpuCurve(p: string): CurvePoint[] {
  switch (p) {
    case "Silent": return P([[30, 20], [50, 28], [65, 40], [78, 65], [88, 100]]);
    case "Performance": return P([[30, 40], [50, 55], [65, 75], [75, 95], [82, 100]]);
    case "Extreme": return P([[30, 60], [45, 75], [60, 90], [70, 100]]);
    default: return P([[30, 30], [50, 40], [65, 58], [76, 80], [85, 100]]);
  }
}

export function gpuCurve(p: string): CurvePoint[] {
  switch (p) {
    case "Silent": return P([[40, 30], [58, 35], [68, 50], [76, 70], [84, 100]]);
    case "Performance": return P([[35, 40], [55, 55], [65, 75], [72, 90], [78, 100]]);
    case "Extreme": return P([[30, 55], [50, 70], [62, 90], [70, 100]]);
    default: return P([[40, 30], [55, 40], [65, 58], [74, 78], [82, 100]]);
  }
}

/** Applies a cooling preset to one fan's settings, the same way the engine builds default profiles. */
export function applyPreset(fs: FanSettings, fan: Pick<FanStatus, "kind" | "isPump">, preset: CoolingPreset) {
  if (fan.isPump) {
    fs.mode = "Manual";
    fs.manualPercent = preset === "Silent" ? 70 : preset === "Balanced" ? 80 : 100;
    fs.preset = "Custom";
    return;
  }
  fs.mode = "Curve";
  fs.preset = preset;
  fs.curve = fan.kind === "Gpu" ? gpuCurve(preset) : cpuCurve(preset);
}
