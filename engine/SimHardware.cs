using Lumair.Shared;

namespace Lumair.Engine;

/// <summary>
/// Simulated hardware for development and UI testing ("--simulate"). Every device, channel and
/// reading is labelled "Simulated"; nothing here touches real hardware.
/// </summary>
internal sealed class SimHardware : IFanHardware, IRgbHardware
{
    readonly DateTime _t0 = DateTime.UtcNow;
    readonly Random _rng = new(7);
    readonly Dictionary<string, (double target, bool manual, double maxRpm, double minRpm)> _fanState = new();
    double _cpuTemp = 38, _gpuTemp = 35, _cpuLoad = 8, _gpuLoad = 3;

    public List<FanChannel> Fans { get; } = new();
    public List<Metric> Metrics { get; } = new();
    public List<DeviceInfo> Devices { get; } = new();
    public List<string> Warnings { get; } = new() { "Simulated hardware: readings are generated, no real device is controlled." };
    public List<RgbZone> Zones { get; } = new();
    public string? CpuTempId => "/sim/cpu/temperature";
    public string? GpuTempId => "/sim/gpu/temperature";
    public string? CpuLoadId => "/sim/cpu/load";
    public string? GpuLoadId => "/sim/gpu/load";

    void IFanHardware.Open() => OpenAll();
    void IRgbHardware.Open() { }

    void OpenAll()
    {
        var ctl = new DeviceInfo
        {
            Id = "sim-controller", Name = "Simulated fan & RGB controller", Manufacturer = "LUMAIR (simulated)",
            Model = "SIM-6F3R", Kind = "fan-controller", Connection = "Simulated USB", Firmware = "SIM 1.0.0",
            Simulated = true, CanRelease = true,
            Features = new() { "Simulated PWM fan control", "Simulated RPM", "Simulated ARGB channels" },
        };
        var gpu = new DeviceInfo
        {
            Id = "sim-gpu", Name = "Simulated graphics card", Manufacturer = "LUMAIR (simulated)", Model = "SIM-GPU",
            Kind = "gpu", Connection = "Simulated PCIe", Firmware = "SIM VBIOS 1.0", Simulated = true,
            Features = new() { "Simulated temperature", "Simulated fans", "Simulated RGB" },
        };
        Devices.Add(ctl);
        Devices.Add(gpu);
        Devices.Add(new DeviceInfo { Id = "sim-cpu", Name = "Simulated CPU", Manufacturer = "LUMAIR (simulated)", Model = "SIM-CPU", Kind = "cpu", Connection = "Simulated", Simulated = true, Features = new() { "Simulated temperature", "Simulated load" } });

        void AddFan(string id, string name, string dev, FanKind kind, double maxRpm, double minRpm, double hwMin = 0)
        {
            Fans.Add(new FanChannel { Id = id, DeviceId = dev, DefaultName = name, Kind = kind, Controllable = true, HwMin = hwMin });
            _fanState[id] = (40, false, maxRpm, minRpm);
            Devices.First(d => d.Id == dev).FanChannels.Add(id);
            Metrics.Add(new Metric { Id = "fan:" + id, Name = name, Group = "Fans", Kind = "rpm", Unit = "RPM", Source = kind == FanKind.Gpu ? Need.Gpu : Need.Board });
        }
        AddFan("/sim/board/fan/0", "Simulated CPU fan", "sim-controller", FanKind.Motherboard, 1800, 300);
        AddFan("/sim/board/fan/1", "Simulated front fans", "sim-controller", FanKind.Motherboard, 1500, 250);
        AddFan("/sim/board/fan/2", "Simulated top fans", "sim-controller", FanKind.Motherboard, 1500, 250);
        AddFan("/sim/board/fan/3", "Simulated rear fan", "sim-controller", FanKind.Motherboard, 1400, 250);
        AddFan("/sim/board/fan/4", "Simulated AIO pump", "sim-controller", FanKind.Motherboard, 2800, 1200);
        AddFan("/sim/gpu/fan/0", "Simulated GPU fan 1", "sim-gpu", FanKind.Gpu, 3000, 900, 30);
        AddFan("/sim/gpu/fan/1", "Simulated GPU fan 2", "sim-gpu", FanKind.Gpu, 3000, 900, 30);

        Metrics.Add(new Metric { Id = "/sim/cpu/temperature", Name = "CPU Package (simulated)", Group = "CPU", Kind = "temp", Unit = "°C", Source = Need.Cpu });
        Metrics.Add(new Metric { Id = "/sim/cpu/load", Name = "CPU Load (simulated)", Group = "CPU", Kind = "load", Unit = "%", Source = Need.Cpu });
        Metrics.Add(new Metric { Id = "/sim/cpu/clock", Name = "CPU Clock (simulated)", Group = "CPU", Kind = "clock", Unit = "MHz", Source = Need.Cpu });
        Metrics.Add(new Metric { Id = "/sim/gpu/temperature", Name = "GPU Core (simulated)", Group = "GPU", Kind = "temp", Unit = "°C", Source = Need.Gpu });
        Metrics.Add(new Metric { Id = "/sim/gpu/load", Name = "GPU Load (simulated)", Group = "GPU", Kind = "load", Unit = "%", Source = Need.Gpu });
        Metrics.Add(new Metric { Id = "/sim/gpu/clock", Name = "GPU Clock (simulated)", Group = "GPU", Kind = "clock", Unit = "MHz", Source = Need.Gpu });
        Metrics.Add(new Metric { Id = "/sim/board/temperature/0", Name = "Motherboard (simulated)", Group = "Motherboard", Kind = "temp", Unit = "°C", Source = Need.Board });
        Metrics.Add(new Metric { Id = "/sim/board/temperature/1", Name = "Coolant (simulated)", Group = "Motherboard", Kind = "temp", Unit = "°C", Source = Need.Board });

        Zones.Add(new RgbZone { Id = "sim:board", Name = "Simulated motherboard lighting", DeviceId = "sim-controller", LedCount = 8, NativeLedCount = 8, SupportsSpeed = true });
        ctl.RgbChannels.Add("sim:board");
        for (int i = 1; i <= 3; i++)
        {
            Zones.Add(new RgbZone { Id = $"sim:argb{i}", Name = $"Simulated ARGB {i}", DeviceId = "sim-controller", LedCount = 24, Configurable = true });
            ctl.RgbChannels.Add($"sim:argb{i}");
        }
        Zones.Add(new RgbZone { Id = "sim:gpu", Name = "Simulated GPU lighting", DeviceId = "sim-gpu", LedCount = 4, NativeLedCount = 4, SupportsSpeed = true });
        gpu.RgbChannels.Add("sim:gpu");
        Log.Info("Simulated hardware provider started");
    }

    public void Update(Need need)
    {
        double t = (DateTime.UtcNow - _t0).TotalSeconds;
        // A slow "gaming session" every ~3 minutes plus noise.
        double session = Math.Max(0, Math.Sin(t / 30.0));
        _cpuLoad = Math.Clamp(10 + 70 * session + (_rng.NextDouble() - 0.5) * 12, 1, 100);
        _gpuLoad = Math.Clamp(4 + 88 * session + (_rng.NextDouble() - 0.5) * 6, 0, 100);
        _cpuTemp += ((36 + _cpuLoad * 0.48) - _cpuTemp) * 0.25 + (_rng.NextDouble() - 0.5) * 1.5;
        _gpuTemp += ((33 + _gpuLoad * 0.42) - _gpuTemp) * 0.12;

        foreach (var f in Fans)
        {
            var s = _fanState[f.Id];
            double pct = s.manual ? s.target : Math.Clamp((_cpuTemp - 30) * 1.4 + 20, 25, 100); // simulated BIOS curve
            if (f.Kind == FanKind.Gpu && !s.manual) pct = Math.Clamp((_gpuTemp - 40) * 2 + 30, 30, 100);
            f.Percent = Math.Round(pct);
            double rpmTarget = pct <= 0 ? 0 : s.minRpm + (s.maxRpm - s.minRpm) * pct / 100;
            double cur = f.Rpm ?? rpmTarget;
            f.Rpm = Math.Round(cur + (rpmTarget - cur) * 0.5 + (pct > 0 ? (_rng.NextDouble() - 0.5) * 18 : 0));
            if (f.Rpm < 0) f.Rpm = 0;
        }
        foreach (var m in Metrics)
        {
            m.Value = m.Id switch
            {
                "/sim/cpu/temperature" => Math.Round(_cpuTemp, 1),
                "/sim/cpu/load" => Math.Round(_cpuLoad, 1),
                "/sim/cpu/clock" => Math.Round(4200 + 1500 * _cpuLoad / 100),
                "/sim/gpu/temperature" => Math.Round(_gpuTemp, 1),
                "/sim/gpu/load" => Math.Round(_gpuLoad, 1),
                "/sim/gpu/clock" => Math.Round(210 + 1600 * Math.Min(1, _gpuLoad / 30)),
                "/sim/board/temperature/0" => Math.Round(29 + _cpuLoad * 0.06, 1),
                "/sim/board/temperature/1" => Math.Round(28 + _cpuTemp * 0.08, 1),
                _ when m.Id.StartsWith("fan:") => Fans.FirstOrDefault(f => "fan:" + f.Id == m.Id)?.Rpm,
                _ => null,
            };
        }
    }

    public bool Set(FanChannel f, double percent)
    {
        f.Touched = true;
        var s = _fanState[f.Id];
        _fanState[f.Id] = (percent, true, s.maxRpm, s.minRpm);
        return Devices.First(d => d.Id == f.DeviceId).Status != "released";
    }

    public void SetAuto(FanChannel f)
    {
        var s = _fanState[f.Id];
        _fanState[f.Id] = (s.target, false, s.maxRpm, s.minRpm);
    }

    public bool SetEffect(RgbZone z, byte mode, uint color, int speed) { z.InDirect = false; return z.Connected; }
    public bool SetColor(RgbZone z, uint color) => z.Connected;
    public bool WriteDirect(RgbZone z, ReadOnlySpan<uint> colors) { z.InDirect = true; return z.Connected; }
    public void Save() { }

    public void Release(string deviceId)
    {
        var d = Devices.FirstOrDefault(x => x.Id == deviceId);
        if (d == null) return;
        d.Status = "released";
        foreach (var z in Zones.Where(z => z.DeviceId == deviceId)) z.Connected = false;
    }

    public bool Reconnect(string deviceId)
    {
        var d = Devices.FirstOrDefault(x => x.Id == deviceId);
        if (d == null) return false;
        d.Status = "connected";
        foreach (var z in Zones.Where(z => z.DeviceId == deviceId)) z.Connected = true;
        return true;
    }

    public void Dispose() { }
}
