// Mirrors shared/Models.cs (camelCase JSON, enums as strings).

export type FanMode = "Auto" | "Manual" | "Curve";
export type FanKind = "Motherboard" | "Gpu";
export type Effect =
  | "Off" | "Static" | "RainbowWave" | "Breathing" | "ColorCycle" | "ColorShift" | "Meteor" | "Strobe"
  | "Comet" | "Gradient" | "Fire" | "Aurora" | "Reactive" | "Temperature" | "Custom";

export interface CurvePoint { temp: number; percent: number }

export interface FanSettings {
  id: string;
  mode: FanMode;
  manualPercent: number;
  preset: string;
  curve: CurvePoint[];
  tempSource: string;
  minPercent: number;
  maxPercent: number;
  zeroRpm: boolean;
  startBoost: boolean;
  hysteresis: number;
  responseSec: number;
}

export interface EffectSettings {
  effect: Effect;
  colors: number[];
  speed: number;
  direction: number;
  intensity: number;
  smoothness: number;
}

export interface GroupLighting { groupId: string; effect: EffectSettings }

export interface LightingSettings {
  enabled: boolean;
  brightness: number;
  sync: boolean;
  global: EffectSettings;
  groups: GroupLighting[];
  tempSource: string;
}

export interface Profile {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  fans: FanSettings[];
  lighting: LightingSettings;
  monitorMetrics: string[];
}

export interface ChannelConfig {
  id: string; name: string; isPump: boolean; hidden: boolean; ledCount: number;
  /** Fans on this header through a hub or splitter (0/1 = a single fan). */
  hubFans: number;
  /** Fan hub: "one" = reports one fan's speed, "none" = reports no speed. */
  hubRpm: "one" | "none";
  /** ARGB hub: LEDs per fan; "mirror" = every fan gets the same signal, "chain" = one after another. */
  ledsPerFan: number; hubWiring: "mirror" | "chain"; perFanEffect: boolean;
  /** How the RGB Studio draws an ARGB header (picture only). */
  visual: "auto" | "fans" | "strip";
}
export interface CalibrationPoint { percent: number; rpm: number }
export interface FanCalibration {
  id: string; points: CalibrationPoint[]; minStartPercent: number; canStop: boolean; maxRpm: number; date: string;
  /** False when the speed barely changes whatever is set (e.g. a 3-pin fan on a header in PWM mode). */
  responds?: boolean;
  /** What the measurement says about how this fan is controlled. */
  note?: string;
}
export interface DeviceGroup { id: string; name: string; zoneIds: string[]; builtIn: boolean }
export interface AutoSwitchRule { id: string; process: string; profileId: string; enabled: boolean }

export interface AppConfig {
  version: number;
  setupDone: boolean;
  lightingManaged: boolean;
  activeProfileId: string;
  profiles: Profile[];
  channels: ChannelConfig[];
  groups: DeviceGroup[];
  calibrations: FanCalibration[];
  releasedDevices: string[];
  general: {
    startWithWindows: boolean; startMinimized: boolean; minimizeToTray: boolean; autoReconnect: boolean;
    restoreLastProfile: boolean; startupProfileId: string; language: string; checkForUpdates: boolean;
  };
  appearance: { theme: "dark" | "light" | "system"; accent: string; scale: number; animations: "full" | "reduced" | "off"; compact: boolean; useFahrenheit: boolean };
  cooling: { cpuCritical: number; gpuCritical: number; pumpMinPercent: number; restoreOnExit: boolean; startBoostPercent: number };
  lightingGlobal: { defaultBrightness: number; saveToDevice: boolean; fps: number };
  monitoring: { pollMs: number; graphMs: number; historyEnabled: boolean; historyIntervalSec: number; retentionHours: number };
  notifications: {
    highTemp: boolean; cpuWarn: number; gpuWarn: number; fanFailure: boolean; controllerDisconnect: boolean;
    profileChanges: boolean; firmware: boolean; appUpdates: boolean; trayPopups: boolean;
  };
  profileSwitching: { autoSwitch: boolean; rules: AutoSwitchRule[] };
  dashboard: { order: string[]; hidden: string[]; compact: boolean; chartMetrics: string[] };
  advanced: { debugLogging: boolean };
}

export interface FanStatus {
  id: string; name: string; deviceId: string; kind: FanKind;
  rpm?: number; percent?: number; target?: number;
  controllable: boolean; mode: FanMode; isPump: boolean; hidden: boolean;
  hwMin: number; hwMax: number; supportsZeroRpm: boolean;
  tempSource: string; tempValue?: number;
  fanCount: number; hubNoRpm: boolean;
  state: "ok" | "stopped" | "no-signal" | "unavailable" | "calibrating" | "identifying";
}

export interface MetricValue { id: string; name: string; group: string; kind: "temp" | "load" | "clock" | "rpm" | "power"; unit: string; value?: number }
export interface ZoneInfo {
  id: string; name: string; deviceId: string; ledCount: number; ledCountConfigurable: boolean; supportsSpeed: boolean; connected: boolean;
  /** ARGB hub (0 = none). `repeat`: every fan shows the same pattern. */
  hubFans: number; ledsPerFan: number; repeat: boolean;
}

export interface DeviceInfo {
  id: string; name: string; manufacturer: string; model: string;
  kind: "fan-controller" | "rgb-controller" | "gpu" | "cpu" | "sensor" | string;
  connection: string; firmware: string;
  status: "connected" | "disconnected" | "unavailable" | "released" | "unsupported" | string;
  fanChannels: string[]; rgbChannels: string[]; features: string[]; notes: string;
  canRelease: boolean; simulated: boolean;
  /** One fix the window can offer: "pawnio" (get the driver) or "restart" (restart the engine). */
  action?: "pawnio" | "restart" | "";
}

export interface ConflictInfo { id: string; name: string; description: string; canResolve: boolean }
export interface CalibrationStatus { fanId: string; step: number; steps: number; message: string }

export interface EngineStatus {
  version: string; isAdmin: boolean; simulated: boolean; activeProfileId: string; autoSwitched: boolean;
  fans: FanStatus[]; metrics: MetricValue[]; zones: ZoneInfo[]; devices: DeviceInfo[];
  conflicts: ConflictInfo[]; warnings: string[]; calibration?: CalibrationStatus;
  cpuTempId?: string; gpuTempId?: string; cpuLoadId?: string; gpuLoadId?: string;
  lightingManaged: boolean; softwareEffectsRunning: boolean;
  lastEventId: number; unreadEvents: number;
  engineCpuPercent: number; engineMemoryMb: number; uptimeSec: number;
  openPage?: string;
}

export interface EventItem {
  id: number; time: string;
  category: "Hardware" | "Cooling" | "Lighting" | "Application" | "Updates" | string;
  severity: "info" | "success" | "warning" | "error";
  title: string; message: string; read: boolean;
}

export interface MetricSeries { id: string; values: (number | null)[] }
export interface HistoryData { times: number[]; series: MetricSeries[] }

export interface PipeResponse {
  ok: boolean; error?: string; status?: EngineStatus; config?: AppConfig;
  history?: HistoryData; events?: EventItem[]; text?: string;
}

export type Page = "dashboard" | "cooling" | "lighting" | "hardware" | "monitoring" | "profiles" | "settings";
