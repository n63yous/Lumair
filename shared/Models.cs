using System.Text.Json.Serialization;

namespace Lumair.Shared;

// =====================================================================================
//  Configuration (persisted by the engine in %ProgramData%\LUMAIR\config.json)
// =====================================================================================

public enum FanMode { Auto, Manual, Curve }
public enum FanKind { Motherboard, Gpu }

public enum Effect
{
    Off, Static, RainbowWave, Breathing, ColorCycle, ColorShift, Meteor, Strobe,
    Comet, Gradient, Fire, Aurora, Reactive, Temperature, Custom
}

public sealed class CurvePoint
{
    public double Temp { get; set; }
    public double Percent { get; set; }
    public CurvePoint() { }
    public CurvePoint(double temp, double percent) { Temp = temp; Percent = percent; }
}

/// <summary>Per-fan settings inside a profile.</summary>
public sealed class FanSettings
{
    public string Id { get; set; } = "";
    public FanMode Mode { get; set; } = FanMode.Auto;
    public double ManualPercent { get; set; } = 50;
    /// <summary>Silent, Balanced, Performance, Extreme or Custom.</summary>
    public string Preset { get; set; } = "Balanced";
    public List<CurvePoint> Curve { get; set; } = new();
    public string TempSource { get; set; } = "";
    public double MinPercent { get; set; } = 20;
    public double MaxPercent { get; set; } = 100;
    public bool ZeroRpm { get; set; }
    public bool StartBoost { get; set; } = true;
    public double Hysteresis { get; set; } = 3;
    /// <summary>Seconds of temperature smoothing (response delay).</summary>
    public double ResponseSec { get; set; } = 3;
}

public sealed class EffectSettings
{
    public Effect Effect { get; set; } = Effect.Static;
    /// <summary>0xRRGGBB colors. Static uses the first; gradients/shift/custom use all.</summary>
    public List<uint> Colors { get; set; } = new() { 0x8B5CF6, 0x06B6D4 };
    /// <summary>0..100</summary>
    public int Speed { get; set; } = 50;
    /// <summary>0 = forward, 1 = reverse.</summary>
    public int Direction { get; set; }
    /// <summary>0..100 (tail length, flicker amount, density... depends on effect).</summary>
    public int Intensity { get; set; } = 60;
    /// <summary>0..100 how soft color transitions are.</summary>
    public int Smoothness { get; set; } = 60;
}

public sealed class GroupLighting
{
    public string GroupId { get; set; } = "";
    public EffectSettings Effect { get; set; } = new();
}

public sealed class LightingSettings
{
    public bool Enabled { get; set; } = true;
    public int Brightness { get; set; } = 100;
    /// <summary>One effect on every device, or one effect per group.</summary>
    public bool Sync { get; set; } = true;
    public EffectSettings Global { get; set; } = new();
    public List<GroupLighting> Groups { get; set; } = new();
    public string TempSource { get; set; } = "";
}

public sealed class Profile
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public bool BuiltIn { get; set; }
    public List<FanSettings> Fans { get; set; } = new();
    public LightingSettings Lighting { get; set; } = new();
    public List<string> MonitorMetrics { get; set; } = new();
}

/// <summary>Per-channel hardware settings that are the same in every profile.</summary>
public sealed class ChannelConfig
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public bool IsPump { get; set; }
    public bool Hidden { get; set; }
    /// <summary>LED count for addressable RGB headers (needed only for per-LED software effects).</summary>
    public int LedCount { get; set; }

    // ---- Hubs and splitters: several fans on one header ----

    /// <summary>Fans connected to this header through a hub or splitter. 0 or 1 = a single fan.</summary>
    public int HubFans { get; set; }
    /// <summary>Fan hub: "one" = the hub reports the speed of one fan (usually the one on its first port),
    /// "none" = the hub reports no speed at all, so 0 RPM is normal and not a failure.</summary>
    public string HubRpm { get; set; } = "one";
    /// <summary>ARGB hub: LEDs in each fan.</summary>
    public int LedsPerFan { get; set; }
    /// <summary>ARGB hub: "mirror" = every port gets the same signal (most hubs), "chain" = fans are lit one after another.</summary>
    public string HubWiring { get; set; } = "mirror";
    /// <summary>Chained ARGB hub: repeat the effect on each fan instead of flowing it across all of them.</summary>
    public bool PerFanEffect { get; set; }
    /// <summary>How the RGB Studio draws an ARGB header: "auto", "fans" or "strip" (picture only).</summary>
    public string Visual { get; set; } = "auto";
}

public sealed class CalibrationPoint
{
    public double Percent { get; set; }
    public double Rpm { get; set; }
}

public sealed class FanCalibration
{
    public string Id { get; set; } = "";
    public List<CalibrationPoint> Points { get; set; } = new();
    public double MinStartPercent { get; set; }
    public bool CanStop { get; set; }
    public double MaxRpm { get; set; }
    public DateTime Date { get; set; }
    /// <summary>False when the speed barely changes whatever is set (e.g. a 3-pin fan on a header in PWM mode).</summary>
    public bool Responds { get; set; } = true;
    /// <summary>What the measurement says about how this fan is controlled, in plain words.</summary>
    public string Note { get; set; } = "";
}

public sealed class DeviceGroup
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public List<string> ZoneIds { get; set; } = new();
    public bool BuiltIn { get; set; }
}

public sealed class AutoSwitchRule
{
    public string Id { get; set; } = "";
    public string Process { get; set; } = "";
    public string ProfileId { get; set; } = "";
    public bool Enabled { get; set; } = true;
}

public sealed class GeneralSettings
{
    public bool StartWithWindows { get; set; } = true;
    public bool StartMinimized { get; set; }
    public bool MinimizeToTray { get; set; }
    public bool AutoReconnect { get; set; } = true;
    public bool RestoreLastProfile { get; set; } = true;
    public string StartupProfileId { get; set; } = "";
    /// <summary>Let the window check GitHub for a newer version (at most once a day). The engine never goes online.</summary>
    public bool CheckForUpdates { get; set; } = true;
    public string Language { get; set; } = "en";
}

public sealed class AppearanceSettings
{
    /// <summary>dark, light or system</summary>
    public string Theme { get; set; } = "dark";
    public string Accent { get; set; } = "#8B5CF6";
    public int Scale { get; set; } = 100;
    /// <summary>full, reduced or off</summary>
    public string Animations { get; set; } = "full";
    public bool Compact { get; set; }
    public bool UseFahrenheit { get; set; }
}

public sealed class CoolingSettings
{
    public double CpuCritical { get; set; } = 95;
    public double GpuCritical { get; set; } = 87;
    public double PumpMinPercent { get; set; } = 60;
    public bool RestoreOnExit { get; set; } = true;
    public double StartBoostPercent { get; set; } = 60;
}

public sealed class LightingGlobalSettings
{
    public int DefaultBrightness { get; set; } = 100;
    /// <summary>Store hardware effects in the controllers so they show from boot.</summary>
    public bool SaveToDevice { get; set; } = true;
    /// <summary>Frames per second for software (per-LED) effects.</summary>
    public int Fps { get; set; } = 30;
}

public sealed class MonitoringSettings
{
    public int PollMs { get; set; } = 1000;
    public int GraphMs { get; set; } = 1000;
    public bool HistoryEnabled { get; set; } = true;
    public int HistoryIntervalSec { get; set; } = 5;
    public int RetentionHours { get; set; } = 24;
}

public sealed class NotificationSettings
{
    public bool HighTemp { get; set; } = true;
    public double CpuWarn { get; set; } = 90;
    public double GpuWarn { get; set; } = 83;
    public bool FanFailure { get; set; } = true;
    public bool ControllerDisconnect { get; set; } = true;
    public bool ProfileChanges { get; set; } = true;
    public bool Firmware { get; set; } = true;
    public bool AppUpdates { get; set; } = true;
    public bool TrayPopups { get; set; } = true;
}

public sealed class ProfileSwitchSettings
{
    public bool AutoSwitch { get; set; }
    public List<AutoSwitchRule> Rules { get; set; } = new();
}

public sealed class DashboardSettings
{
    public List<string> Order { get; set; } = new() { "stats", "cooling", "rgb", "monitor", "activity" };
    public List<string> Hidden { get; set; } = new();
    public bool Compact { get; set; }
    public List<string> ChartMetrics { get; set; } = new();
}

public sealed class AdvancedSettings
{
    public bool DebugLogging { get; set; }
}

public sealed class AppConfig
{
    public int Version { get; set; } = 2;
    public bool SetupDone { get; set; }
    /// <summary>False until the user first applies lighting: installing never overrides existing lighting.</summary>
    public bool LightingManaged { get; set; }
    public string ActiveProfileId { get; set; } = "custom";
    public List<Profile> Profiles { get; set; } = new();
    public List<ChannelConfig> Channels { get; set; } = new();
    public List<DeviceGroup> Groups { get; set; } = new();
    public List<FanCalibration> Calibrations { get; set; } = new();
    public List<string> ReleasedDevices { get; set; } = new();
    public GeneralSettings General { get; set; } = new();
    public AppearanceSettings Appearance { get; set; } = new();
    public CoolingSettings Cooling { get; set; } = new();
    public LightingGlobalSettings LightingGlobal { get; set; } = new();
    public MonitoringSettings Monitoring { get; set; } = new();
    public NotificationSettings Notifications { get; set; } = new();
    public ProfileSwitchSettings ProfileSwitching { get; set; } = new();
    public DashboardSettings Dashboard { get; set; } = new();
    public AdvancedSettings Advanced { get; set; } = new();
}

// =====================================================================================
//  Live status (engine -> app)
// =====================================================================================

public sealed class FanStatus
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string DeviceId { get; set; } = "";
    public FanKind Kind { get; set; }
    public double? Rpm { get; set; }
    public double? Percent { get; set; }
    public double? Target { get; set; }
    public bool Controllable { get; set; }
    public FanMode Mode { get; set; }
    public bool IsPump { get; set; }
    public bool Hidden { get; set; }
    public double HwMin { get; set; }
    public double HwMax { get; set; } = 100;
    public bool SupportsZeroRpm { get; set; }
    public string TempSource { get; set; } = "";
    public double? TempValue { get; set; }
    /// <summary>Fans on this header (more than 1 when a hub or splitter is set up).</summary>
    public int FanCount { get; set; } = 1;
    /// <summary>Hub that reports no speed: the RPM is unknown by design.</summary>
    public bool HubNoRpm { get; set; }
    /// <summary>ok, stopped, no-signal, unavailable, calibrating, identifying</summary>
    public string State { get; set; } = "ok";
}

public sealed class MetricValue
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Group { get; set; } = "";
    /// <summary>temp, load, clock, rpm, power</summary>
    public string Kind { get; set; } = "";
    public string Unit { get; set; } = "";
    public double? Value { get; set; }
}

public sealed class ZoneInfo
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string DeviceId { get; set; } = "";
    public int LedCount { get; set; }
    public bool LedCountConfigurable { get; set; }
    public bool SupportsSpeed { get; set; }
    public bool Connected { get; set; } = true;
    /// <summary>ARGB hub: number of fans (0 = no hub).</summary>
    public int HubFans { get; set; }
    public int LedsPerFan { get; set; }
    /// <summary>Every fan shows the same pattern (mirrored hub, or chained hub with per-fan effect).</summary>
    public bool Repeat { get; set; }
}

public sealed class DeviceInfo
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Manufacturer { get; set; } = "";
    public string Model { get; set; } = "";
    /// <summary>fan-controller, rgb-controller, gpu, cpu, sensor</summary>
    public string Kind { get; set; } = "";
    public string Connection { get; set; } = "";
    public string Firmware { get; set; } = "";
    /// <summary>connected, disconnected, unavailable, released</summary>
    public string Status { get; set; } = "connected";
    public List<string> FanChannels { get; set; } = new();
    public List<string> RgbChannels { get; set; } = new();
    public List<string> Features { get; set; } = new();
    public string Notes { get; set; } = "";
    /// <summary>One fix the window can offer: "pawnio" (get the driver) or "restart" (restart the engine). Empty when none.</summary>
    public string Action { get; set; } = "";
    public bool CanRelease { get; set; }
    public bool Simulated { get; set; }
}

public sealed class ConflictInfo
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public bool CanResolve { get; set; }
}

public sealed class CalibrationStatus
{
    public string FanId { get; set; } = "";
    public int Step { get; set; }
    public int Steps { get; set; }
    public string Message { get; set; } = "";
}

public sealed class EngineStatus
{
    public string Version { get; set; } = "";
    public bool IsAdmin { get; set; }
    public bool Simulated { get; set; }
    public string ActiveProfileId { get; set; } = "";
    public bool AutoSwitched { get; set; }
    public List<FanStatus> Fans { get; set; } = new();
    public List<MetricValue> Metrics { get; set; } = new();
    public List<ZoneInfo> Zones { get; set; } = new();
    public List<DeviceInfo> Devices { get; set; } = new();
    public List<ConflictInfo> Conflicts { get; set; } = new();
    public List<string> Warnings { get; set; } = new();
    public CalibrationStatus? Calibration { get; set; }
    public string? CpuTempId { get; set; }
    public string? GpuTempId { get; set; }
    public string? CpuLoadId { get; set; }
    public string? GpuLoadId { get; set; }
    public bool LightingManaged { get; set; }
    public bool SoftwareEffectsRunning { get; set; }
    public long LastEventId { get; set; }
    public int UnreadEvents { get; set; }
    public double EngineCpuPercent { get; set; }
    public double EngineMemoryMb { get; set; }
    public long UptimeSec { get; set; }
    /// <summary>Page the tray asked the window to show (delivered once).</summary>
    public string? OpenPage { get; set; }
}

public sealed class EventItem
{
    public long Id { get; set; }
    public DateTime Time { get; set; }
    /// <summary>Hardware, Cooling, Lighting, Application, Updates</summary>
    public string Category { get; set; } = "Application";
    /// <summary>info, success, warning, error</summary>
    public string Severity { get; set; } = "info";
    public string Title { get; set; } = "";
    public string Message { get; set; } = "";
    public bool Read { get; set; }
}

public sealed class MetricSeries
{
    public string Id { get; set; } = "";
    public List<double?> Values { get; set; } = new();
}

public sealed class HistoryData
{
    public List<long> Times { get; set; } = new();
    public List<MetricSeries> Series { get; set; } = new();
}

// =====================================================================================
//  Pipe protocol: one JSON object per line
// =====================================================================================

public sealed class PipeRequest
{
    public string Cmd { get; set; } = "";
    public string? Arg { get; set; }
    public AppConfig? Config { get; set; }
}

public sealed class PipeResponse
{
    public bool Ok { get; set; }
    public string? Error { get; set; }
    public EngineStatus? Status { get; set; }
    public AppConfig? Config { get; set; }
    public HistoryData? History { get; set; }
    public List<EventItem>? Events { get; set; }
    public string? Text { get; set; }
}

[JsonSourceGenerationOptions(
    PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase,
    UseStringEnumConverter = true,
    DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull)]
[JsonSerializable(typeof(PipeRequest))]
[JsonSerializable(typeof(PipeResponse))]
[JsonSerializable(typeof(AppConfig))]
[JsonSerializable(typeof(LightingSettings))]
[JsonSerializable(typeof(Profile))]
public partial class LumairJson : JsonSerializerContext { }

public static class PipeName
{
    public const string Value = "Lumair.Engine.v1";
}
