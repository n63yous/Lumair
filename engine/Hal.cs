using Lumair.Shared;

namespace Lumair.Engine;

// Hardware abstraction layer. The engine core and the app only see these types; each controller
// family (or the simulator) implements them.

[Flags] internal enum Need { None = 0, Board = 1, Cpu = 2, Gpu = 4, All = 7 }

internal sealed class FanChannel
{
    public required string Id;
    public required string DeviceId;
    public required string DefaultName;
    public FanKind Kind;
    public double HwMin, HwMax = 100;
    public double? Rpm, Percent;
    public bool Controllable;
    public bool Touched;
    public object? Tag;
}

internal sealed class Metric
{
    public required string Id;
    public required string Name;
    public required string Group;
    public required string Kind;   // temp, load, clock, rpm, power
    public required string Unit;
    public Need Source;
    public double? Value;
    /// <summary>Board inputs only: set when readings jump in ways no real sensor can (a floating input). Hidden from then on.</summary>
    public bool Unreliable;
    internal double? LastGood;
    internal int Jumps, Calm;
    internal long LastAt;
}

internal sealed class RgbZone
{
    public required string Id;
    public required string Name;
    public required string DeviceId;
    public int LedCount;
    public int NativeLedCount;     // fixed count reported by the controller (0 = user-configurable)
    public bool Configurable;
    public bool SupportsSpeed;
    public bool Connected = true;
    public bool InDirect;
    /// <summary>ARGB hub layout (set by the engine from the channel settings).</summary>
    public int HubFans, LedsPerFan;
    public bool Repeat;
    /// <summary>LEDs one pass of an effect covers: one fan when every fan repeats it, otherwise the whole zone.</summary>
    public int Unit => HubFans > 1 && Repeat ? Math.Max(1, LedsPerFan) : Math.Max(1, LedCount);
    public object? Tag;
}

internal interface IFanHardware : IDisposable
{
    void Open();
    List<FanChannel> Fans { get; }
    List<Metric> Metrics { get; }
    List<DeviceInfo> Devices { get; }
    List<string> Warnings { get; }
    string? CpuTempId { get; }
    string? GpuTempId { get; }
    string? CpuLoadId { get; }
    string? GpuLoadId { get; }
    void Update(Need need);
    bool Set(FanChannel f, double percent);
    void SetAuto(FanChannel f);
}

internal interface IRgbHardware : IDisposable
{
    void Open();
    List<RgbZone> Zones { get; }
    List<DeviceInfo> Devices { get; }
    /// <summary>Returns false on an I/O failure (device unplugged or busy).</summary>
    bool SetEffect(RgbZone z, byte mode, uint color, int speed);
    bool SetColor(RgbZone z, uint color);
    bool WriteDirect(RgbZone z, ReadOnlySpan<uint> colors);
    void Save();
    void Release(string deviceId);
    bool Reconnect(string deviceId);
}

internal static class MetricIds
{
    public static Need NeedFor(string? id) =>
        string.IsNullOrEmpty(id) ? Need.None :
        id.StartsWith("/nvapi", StringComparison.Ordinal) || id.StartsWith("/sim/gpu", StringComparison.Ordinal) ? Need.Gpu :
        id.StartsWith("/lpc", StringComparison.Ordinal) || id.StartsWith("fan:", StringComparison.Ordinal) || id.StartsWith("/sim/board", StringComparison.Ordinal) ? Need.Board :
        id.Contains("cpu", StringComparison.OrdinalIgnoreCase) ? Need.Cpu : Need.All;
}
