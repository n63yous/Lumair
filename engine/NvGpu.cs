using System.Runtime.InteropServices;

namespace Lumair.Engine;

/// <summary>
/// GPU temperature, load, clocks and fan control through NvAPI (already loaded for GPU RGB, ~2 MB).
/// Replaces NVML, whose initialisation alone costs ~21 MB of RAM.
/// Struct layouts and function IDs per LibreHardwareMonitor (MPL-2.0) / NVAPI SDK.
/// </summary>
internal static unsafe class NvGpu
{
    const int MaxCoolers = 32;

    [StructLayout(LayoutKind.Sequential)]
    struct Sensor { public int Controller; public uint DefaultMin, DefaultMax, Current; public int Target; }

    [StructLayout(LayoutKind.Sequential)]
    struct ThermalSettings { public uint Version, Count; public Sensor S0, S1, S2; }

    [StructLayout(LayoutKind.Sequential)]
    struct PState { public int IsPresent, Percentage; }

    [StructLayout(LayoutKind.Sequential)]
    struct PStatesInfo { public uint Version, Flags; public fixed int Data[16]; } // 8 × (present, %)

    [StructLayout(LayoutKind.Sequential)]
    struct ClockFreqs { public uint Version, ClockType; public fixed uint Data[64]; } // 32 × (present, kHz)

    [StructLayout(LayoutKind.Sequential)]
    struct CoolerStatusItem { public uint CoolerId, Rpm, MinLevel, MaxLevel, Level; public fixed uint Reserved[8]; }

    [StructLayout(LayoutKind.Sequential)]
    struct CoolersStatus { public uint Version, Count; public ulong R1, R2, R3, R4; } // 40-byte header, then 32 items

    [StructLayout(LayoutKind.Sequential)]
    struct CoolerControlItem { public uint CoolerId, Level, Mode; public fixed uint Reserved[8]; }

    [StructLayout(LayoutKind.Sequential)]
    struct CoolerControl { public uint Version, Reserved, Count; public fixed uint Reserved2[8]; } // 44-byte header, then 32 items

    const int StatusHeader = 40, ControlHeader = 44;
    static readonly int StatusSize = StatusHeader + MaxCoolers * sizeof(CoolerStatusItem);   // 1704
    static readonly int ControlSize = ControlHeader + MaxCoolers * sizeof(CoolerControlItem); // 1452

    static delegate* unmanaged<nint, int, ThermalSettings*, int> _thermal;
    static delegate* unmanaged<nint, PStatesInfo*, int> _pstates;
    static delegate* unmanaged<nint, ClockFreqs*, int> _clocks;
    static delegate* unmanaged<nint, byte*, int> _coolStatus, _coolGet, _coolSet;
    static bool _ready;

    public sealed class Gpu
    {
        public nint Handle;
        public int Index;
        public uint SubSystemId;
        public string Name = "NVIDIA GPU";
        public string Vbios = "";
        public List<(uint Id, uint Min, uint Max)> Fans = new();
    }

    public static List<Gpu> Gpus { get; } = new();

    public static bool Init()
    {
        if (_ready) return true;
        if (!NvApi.Init()) return false;
        _thermal = (delegate* unmanaged<nint, int, ThermalSettings*, int>)NvApi.Query(0xE3640A56);
        _pstates = (delegate* unmanaged<nint, PStatesInfo*, int>)NvApi.Query(0x60DED2ED);
        _clocks = (delegate* unmanaged<nint, ClockFreqs*, int>)NvApi.Query(0xDCB616C3);
        _coolStatus = (delegate* unmanaged<nint, byte*, int>)NvApi.Query(0x35AED5E8);
        _coolGet = (delegate* unmanaged<nint, byte*, int>)NvApi.Query(0x814B209F);
        _coolSet = (delegate* unmanaged<nint, byte*, int>)NvApi.Query(0xA58971A5);
        int i = 0;
        var buf = stackalloc byte[StatusSize];
        foreach (var g in NvApi.EnumGpus())
        {
            var gpu = new Gpu { Handle = g.Handle, Index = i++, SubSystemId = g.SubSystemId };
            gpu.Name = ShortString(0xCEEE8E9F, g.Handle) ?? gpu.Name;
            gpu.Vbios = ShortString(0xA561FD7D, g.Handle) ?? "";
            if (_coolStatus != null)
            {
                if (ReadStatus(gpu.Handle, buf))
                {
                    var st = (CoolersStatus*)buf;
                    var items = (CoolerStatusItem*)(buf + StatusHeader);
                    for (int k = 0; k < st->Count && k < MaxCoolers; k++)
                        gpu.Fans.Add((items[k].CoolerId, items[k].MinLevel, items[k].MaxLevel));
                }
            }
            Gpus.Add(gpu);
        }
        _ready = true;
        return true;
    }

    static string? ShortString(uint fn, nint h)
    {
        var f = (delegate* unmanaged<nint, byte*, int>)NvApi.Query(fn);
        if (f == null) return null;
        var b = stackalloc byte[64];
        new Span<byte>(b, 64).Clear();
        return f(h, b) == 0 ? Marshal.PtrToStringAnsi((nint)b) : null;
    }

    static bool ReadStatus(nint h, byte* buf)
    {
        new Span<byte>(buf, StatusSize).Clear();
        ((CoolersStatus*)buf)->Version = (uint)StatusSize | (1u << 16);
        return _coolStatus(h, buf) == 0;
    }

    static bool ReadControl(nint h, byte* buf)
    {
        new Span<byte>(buf, ControlSize).Clear();
        ((CoolerControl*)buf)->Version = (uint)ControlSize | (1u << 16);
        return _coolGet(h, buf) == 0;
    }

    public static double? Temperature(Gpu g)
    {
        if (_thermal == null) return null;
        ThermalSettings s = default;
        s.Version = (uint)sizeof(ThermalSettings) | (2u << 16);
        s.Count = 3;
        if (_thermal(g.Handle, 15 /* all targets */, &s) != 0) return null;
        var p = &s.S0;
        for (int i = 0; i < s.Count && i < 3; i++) if (p[i].Target == 1 /* GPU */) return p[i].Current;
        return s.Count > 0 ? s.S0.Current : null;
    }

    /// <summary>GPU core utilisation in %.</summary>
    public static double? Load(Gpu g)
    {
        if (_pstates == null) return null;
        PStatesInfo s = default;
        s.Version = (uint)sizeof(PStatesInfo) | (1u << 16);
        if (_pstates(g.Handle, &s) != 0) return null;
        return (s.Data[0] & 1) != 0 ? s.Data[1] : null;
    }

    /// <summary>Current graphics and memory clocks in MHz.</summary>
    public static (double? core, double? mem) Clocks(Gpu g)
    {
        if (_clocks == null) return (null, null);
        ClockFreqs c = default;
        c.Version = (uint)sizeof(ClockFreqs) | (2u << 16);
        c.ClockType = 0; // current
        if (_clocks(g.Handle, &c) != 0) return (null, null);
        double? core = (c.Data[0] & 1) != 0 ? c.Data[1] / 1000.0 : null;
        double? mem = (c.Data[8] & 1) != 0 ? c.Data[9] / 1000.0 : null;
        return (core, mem);
    }

    /// <summary>Per-fan (rpm, level %).</summary>
    public static bool FanStatus(Gpu g, Span<(double rpm, double pct)> outFans)
    {
        if (_coolStatus == null) return false;
        var buf = stackalloc byte[StatusSize];
        if (!ReadStatus(g.Handle, buf)) return false;
        var st = (CoolersStatus*)buf;
        var items = (CoolerStatusItem*)(buf + StatusHeader);
        for (int k = 0; k < g.Fans.Count && k < outFans.Length; k++)
            for (int j = 0; j < st->Count && j < MaxCoolers; j++)
                if (items[j].CoolerId == g.Fans[k].Id) outFans[k] = (items[j].Rpm, items[j].Level);
        return true;
    }

    /// <summary>manual=false hands the fan back to the driver's automatic curve.</summary>
    public static bool SetFan(Gpu g, int fanIndex, bool manual, int percent)
    {
        if (_coolGet == null || _coolSet == null || fanIndex >= g.Fans.Count) return false;
        var buf = stackalloc byte[ControlSize];
        if (!ReadControl(g.Handle, buf)) return false;
        var ctl = (CoolerControl*)buf;
        var items = (CoolerControlItem*)(buf + ControlHeader);
        var (id, min, max) = g.Fans[fanIndex];
        bool found = false;
        for (int j = 0; j < ctl->Count && j < MaxCoolers; j++)
        {
            if (items[j].CoolerId != id) continue;
            items[j].Mode = manual ? 1u : 0u;
            items[j].Level = manual ? (uint)Math.Clamp(percent, (int)min, (int)max) : items[j].Level;
            found = true;
        }
        return found && _coolSet(g.Handle, buf) == 0;
    }

    /// <summary>Test helper: writes back exactly what the driver reports (no change). Returns NvAPI status.</summary>
    public static int RoundTripControl(Gpu g)
    {
        var buf = stackalloc byte[ControlSize];
        if (!ReadControl(g.Handle, buf)) return -999;
        return _coolSet(g.Handle, buf);
    }

    public static string DescribeControl(Gpu g)
    {
        var buf = stackalloc byte[ControlSize];
        if (!ReadControl(g.Handle, buf)) return "control read failed";
        var ctl = (CoolerControl*)buf;
        var items = (CoolerControlItem*)(buf + ControlHeader);
        var parts = new List<string>();
        for (int j = 0; j < ctl->Count && j < MaxCoolers; j++) parts.Add($"cooler {items[j].CoolerId}: mode {(items[j].Mode == 0 ? "auto" : "manual")} level {items[j].Level}");
        return string.Join(", ", parts);
    }
}
