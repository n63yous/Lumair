using System.Runtime.InteropServices;

namespace Lumair.Engine;

/// <summary>
/// NVIDIA Management Library (nvml.dll, ships with the driver). Documented API; ~0.5 ms to read
/// temperature and both fans, versus ~80 ms for a full sensor sweep.
/// </summary>
internal static unsafe partial class Nvml
{
    const string L = "nvml.dll";
    [LibraryImport(L)] private static partial int nvmlInit_v2();
    [LibraryImport(L)] private static partial int nvmlShutdown();
    [LibraryImport(L)] private static partial int nvmlDeviceGetCount_v2(uint* c);
    [LibraryImport(L)] private static partial int nvmlDeviceGetHandleByIndex_v2(uint i, nint* h);
    [LibraryImport(L)] private static partial int nvmlDeviceGetName(nint h, byte* b, uint len);
    [LibraryImport(L)] private static partial int nvmlDeviceGetNumFans(nint h, uint* n);
    [LibraryImport(L)] private static partial int nvmlDeviceGetMinMaxFanSpeed(nint h, uint* mn, uint* mx);
    [LibraryImport(L)] private static partial int nvmlDeviceGetTemperature(nint h, int sensor, uint* t);
    [LibraryImport(L)] private static partial int nvmlDeviceGetFanSpeed_v2(nint h, uint fan, uint* pct);
    [LibraryImport(L)] private static partial int nvmlDeviceGetFanSpeedRPM(nint h, FanSpeedInfo* info);
    [LibraryImport(L)] private static partial int nvmlDeviceSetFanSpeed_v2(nint h, uint fan, uint pct);
    [LibraryImport(L)] private static partial int nvmlDeviceSetDefaultFanSpeed_v2(nint h, uint fan);

    struct FanSpeedInfo { public uint Version, Fan, Speed; }

    public sealed class Device
    {
        public nint Handle;
        public int Index;
        public string Name = "";
        public int FanCount;
        public int MinPercent = 30, MaxPercent = 100;
        public bool RpmSupported = true;
    }

    static bool _loaded;
    public static List<Device> Devices { get; } = new();

    public static bool Init()
    {
        if (_loaded) return true;
        if (!NativeLibrary.TryLoad("nvml.dll", typeof(Nvml).Assembly, DllImportSearchPath.System32, out _)) return false;
        try
        {
            if (nvmlInit_v2() != 0) return false;
            uint count;
            nvmlDeviceGetCount_v2(&count);
            byte* name = stackalloc byte[96];
            for (uint i = 0; i < count; i++)
            {
                nint h;
                if (nvmlDeviceGetHandleByIndex_v2(i, &h) != 0) continue;
                var d = new Device { Handle = h, Index = (int)i };
                if (nvmlDeviceGetName(h, name, 96) == 0) d.Name = Marshal.PtrToStringAnsi((nint)name) ?? "NVIDIA GPU";
                uint fans;
                if (nvmlDeviceGetNumFans(h, &fans) == 0) d.FanCount = (int)fans;
                uint mn, mx;
                if (nvmlDeviceGetMinMaxFanSpeed(h, &mn, &mx) == 0) { d.MinPercent = (int)mn; d.MaxPercent = (int)mx; }
                Devices.Add(d);
            }
            _loaded = true;
        }
        catch (Exception ex) { Log.Error("NVML init failed", ex); return false; }
        return true;
    }

    public static double? Temperature(Device d)
    {
        uint t;
        return nvmlDeviceGetTemperature(d.Handle, 0, &t) == 0 ? t : null;
    }

    public static double? FanPercent(Device d, int fan)
    {
        uint p;
        return nvmlDeviceGetFanSpeed_v2(d.Handle, (uint)fan, &p) == 0 ? p : null;
    }

    public static double? FanRpm(Device d, int fan)
    {
        if (!d.RpmSupported) return null;
        var info = new FanSpeedInfo { Version = (uint)sizeof(FanSpeedInfo) | (1u << 24), Fan = (uint)fan };
        try
        {
            if (nvmlDeviceGetFanSpeedRPM(d.Handle, &info) == 0) return info.Speed;
        }
        catch (EntryPointNotFoundException) { }
        d.RpmSupported = false;
        return null;
    }

    public static bool SetFan(Device d, int fan, int percent) =>
        nvmlDeviceSetFanSpeed_v2(d.Handle, (uint)fan, (uint)Math.Clamp(percent, d.MinPercent, d.MaxPercent)) == 0;

    public static bool SetFanAuto(Device d, int fan) => nvmlDeviceSetDefaultFanSpeed_v2(d.Handle, (uint)fan) == 0;

    public static void Shutdown()
    {
        if (_loaded) nvmlShutdown();
        _loaded = false;
    }
}
