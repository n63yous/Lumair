using LibreHardwareMonitor.Hardware;
using Lumair.Shared;

namespace Lumair.Engine;

/// <summary>
/// Real sensors and fan outputs. Motherboard headers, board and CPU sensors via LibreHardwareMonitorLib
/// (signed PawnIO driver); GPU via NvAPI (NVML only as a fallback for fan writes).
/// Each group is refreshed only when something needs it.
/// </summary>
internal sealed class RealFans : IFanHardware
{
    Computer? _pc;
    IHardware? _superIo, _cpu, _board;
    readonly List<ISensor> _cpuClocks = new();
    bool _nvmlFallback;
    public List<FanChannel> Fans { get; } = new();
    public List<Metric> Metrics { get; } = new();
    public List<DeviceInfo> Devices { get; } = new();
    public List<string> Warnings { get; } = new();
    public string? CpuTempId { get; private set; }
    public string? GpuTempId { get; private set; }
    public string? CpuLoadId { get; private set; }
    public string? GpuLoadId { get; private set; }

    sealed class GpuFanTag { public NvGpu.Gpu Gpu = null!; public int Index; }

    public void Open()
    {
        try
        {
            _pc = new Computer { IsMotherboardEnabled = true, IsCpuEnabled = true };
            _pc.Open();
            foreach (var hw in _pc.Hardware)
            {
                if (hw.HardwareType == HardwareType.Motherboard)
                {
                    _board = hw;
                    _superIo = hw.SubHardware.FirstOrDefault(s => s.HardwareType == HardwareType.SuperIO);
                }
                else if (hw.HardwareType == HardwareType.Cpu && _cpu == null) _cpu = hw;
            }
        }
        catch (Exception ex) { Log.Error("LibreHardwareMonitor failed to open", ex); }

        OpenBoard();
        OpenCpu();
        OpenGpu();
    }

    void OpenBoard()
    {
        string bios = "";
        try { bios = _pc?.SMBios?.Bios?.Version ?? ""; } catch { }
        var dev = new DeviceInfo
        {
            Id = "board",
            Name = _board?.Name ?? "Motherboard",
            Manufacturer = (_board?.Name ?? "").Split(' ').FirstOrDefault() ?? "",
            Model = _superIo?.Name ?? "Super I/O not detected",
            Kind = "fan-controller",
            Connection = "LPC bus (Super I/O) via PawnIO driver",
            Firmware = string.IsNullOrEmpty(bios) ? "" : $"BIOS {bios}",
            Features = new() { "Fan speed control (PWM/DC as set in BIOS)", "Fan RPM", "Board temperatures" },
        };
        Devices.Add(dev);
        if (_superIo == null)
        {
            // Say exactly which of the three reasons it is, with the one thing to do about it.
            dev.Status = "unavailable";
            if (IsAdminProcess() == false)
            {
                dev.Notes = "The engine isn't running as administrator, so it can't reach the fan chip.";
                dev.Action = "restart";
                Warnings.Add("Motherboard fan headers need the engine to run as administrator. Restart the engine from the Hardware page, or run the LUMAIR setup again to repair it.");
            }
            else if (!PawnIoInstalled)
            {
                dev.Notes = "The PawnIO driver isn't installed. LUMAIR uses it to reach the motherboard's fan chip. Install it from pawnio.eu, then restart the engine."
                          + (OemPc() is { } o ? $" Note: in many {o.Maker} PCs the fans are run by {o.Maker}'s own controller instead ({o.Tool}), so they may still not appear." : "");
                dev.Action = "pawnio";
                Warnings.Add("Motherboard fan headers need the free PawnIO driver, which isn't installed. Get it from the Hardware page, then restart the engine.");
            }
            else if (OemPc() is { } oem)
            {
                // Prebuilt PCs from the big brands run their fans from the maker's own controller, which can only be
                // driven through undocumented commands or a kernel driver: both off-limits for LUMAIR.
                dev.Notes = $"This is a {oem.Maker} PC. Its fans are run by {oem.Maker}'s own controller, which LUMAIR can't control safely "
                          + $"(that would need a kernel driver or undocumented commands). Use {oem.Tool} to change its fan modes; "
                          + "graphics card fans and supported lighting still work in LUMAIR.";
                Warnings.Add($"This {oem.Maker} PC's case fans are controlled by {oem.Maker}'s own software ({oem.Tool}), not by LUMAIR.");
            }
            else
            {
                dev.Notes = $"No supported fan chip was found on this motherboard{(_board?.Name is { } b ? $" ({b})" : "")}. Its fan headers stay under BIOS control; graphics card fans and lighting still work.";
                Warnings.Add("LUMAIR doesn't support this motherboard's fan chip, so its fan headers stay under BIOS control.");
            }
            Log.Warn($"No Super I/O chip found (admin: {IsAdminProcess()}, PawnIO installed: {PawnIoInstalled})");
            return;
        }
        _superIo.Update();
        var rpms = _superIo.Sensors.Where(s => s.SensorType == SensorType.Fan).ToList();
        foreach (var c in _superIo.Sensors.Where(s => s.SensorType == SensorType.Control).OrderBy(s => s.Index))
        {
            // For boards it knows, LibreHardwareMonitor names the header as printed on the board ("CPU Fan", "AIO Pump").
            // Otherwise its names are just numbers, and the person names the header (Cooling page, after Identify).
            var rpmSensor = rpms.FirstOrDefault(r => r.Index == c.Index);
            var f = new FanChannel
            {
                Id = c.Identifier.ToString(),
                DeviceId = "board",
                DefaultName = BoardHeaderName(rpmSensor?.Name) ?? BoardHeaderName(c.Name) ?? $"Fan header {c.Index + 1}",
                Kind = FanKind.Motherboard,
                Controllable = c.Control != null,
                Tag = (c, rpms.FirstOrDefault(r => r.Index == c.Index)),
            };
            Fans.Add(f);
            dev.FanChannels.Add(f.Id);
            Metrics.Add(new Metric { Id = "fan:" + f.Id, Name = f.DefaultName, Group = "Fans", Kind = "rpm", Unit = "RPM", Source = Need.Board });
        }
        _superIo.Update();   // a second, fresh reading before judging the temperature inputs
        foreach (var s in _superIo.Sensors.Where(s => s.SensorType == SensorType.Temperature))
        {
            // An input with no thermistor attached reads a fixed, impossible value (often 10 °C, 127 °C or -55 °C).
            // A real sensor inside a running PC sits at room temperature or above, so leave those out: they would
            // otherwise show a fake number and could be picked as a fan curve source.
            if (s.Value is not { } v || v < 12 || v > 115)
            {
                Log.Info($"Board temperature '{s.Name}' reads {(s.Value is { } x ? $"{x:0.#} °C" : "nothing")}: no sensor attached, not shown");
                continue;
            }
            Metrics.Add(new Metric { Id = s.Identifier.ToString(), Name = s.Name, Group = "Motherboard", Kind = "temp", Unit = "°C", Source = Need.Board });
        }
        Log.Info($"Super I/O '{_superIo.Name}': {Fans.Count} fan headers");
    }

    void OpenCpu()
    {
        if (_cpu == null) return;
        var dev = new DeviceInfo
        {
            Id = "cpu", Name = _cpu.Name, Manufacturer = _cpu.Name.StartsWith("Intel") ? "Intel" : _cpu.Name.StartsWith("AMD") ? "AMD" : "",
            Model = _cpu.Name, Kind = "cpu", Connection = "Model-specific registers via PawnIO driver",
            Features = new() { "Package and core temperatures", "Load", "Clock speed", "Package power" },
        };
        Devices.Add(dev);
        foreach (var (name, type, label, kind, unit) in new[]
        {
            ("CPU Package", SensorType.Temperature, "CPU Package", "temp", "°C"),
            ("Core Max", SensorType.Temperature, "CPU Core Max", "temp", "°C"),
            ("CPU Total", SensorType.Load, "CPU Load", "load", "%"),
            ("CPU Package", SensorType.Power, "CPU Power", "power", "W"),
        })
        {
            var s = _cpu.Sensors.FirstOrDefault(x => x.SensorType == type && x.Name == name);
            if (s == null) continue;
            Metrics.Add(new Metric { Id = s.Identifier.ToString(), Name = label, Group = "CPU", Kind = kind, Unit = unit, Source = Need.Cpu });
            if (type == SensorType.Temperature && name == "CPU Package") CpuTempId = s.Identifier.ToString();
            if (type == SensorType.Load) CpuLoadId = s.Identifier.ToString();
        }
        _cpuClocks.AddRange(_cpu.Sensors.Where(s => s.SensorType == SensorType.Clock && s.Name.Contains("Core")));
        if (_cpuClocks.Count > 0)
            Metrics.Add(new Metric { Id = "/intelcpu/0/clock/average", Name = "CPU Clock", Group = "CPU", Kind = "clock", Unit = "MHz", Source = Need.Cpu });
        CpuTempId ??= Metrics.FirstOrDefault(m => m.Group == "CPU" && m.Kind == "temp")?.Id;
        // Load and clocks come from Windows, temperatures need the driver: say so instead of showing an empty reading.
        try { _cpu.Update(); } catch { }
        if (!_cpu.Sensors.Any(s => s.SensorType == SensorType.Temperature && s.Value is > 0))
        {
            if (IsAdminProcess() == false) { dev.Notes = "Temperatures need the engine to run as administrator."; dev.Action = "restart"; }
            else if (!PawnIoInstalled) { dev.Notes = "CPU temperatures need the free PawnIO driver, which isn't installed. Load still works."; dev.Action = "pawnio"; }
            else dev.Notes = "This CPU's temperature sensor couldn't be read.";
            Log.Warn($"No CPU temperature (admin: {IsAdminProcess()}, PawnIO installed: {PawnIoInstalled})");
        }
    }

    /// <summary>A header name from LibreHardwareMonitor's board tables, or null when it's only a number ("Fan #2").</summary>
    static string? BoardHeaderName(string? n)
    {
        if (string.IsNullOrWhiteSpace(n)) return null;
        n = n.Trim();
        return System.Text.RegularExpressions.Regex.IsMatch(n, @"^(Fan|Fan Control|Control|Fan Header)\s*#?\s*\d+$") ? null : n;
    }

    /// <summary>Prebuilt PCs whose fans the maker's own controller runs, with the maker's app for them.</summary>
    (string Maker, string Tool)? OemPc()
    {
        string sys = "", board = "";
        try { sys = _pc?.SMBios?.System?.ManufacturerName ?? ""; board = _pc?.SMBios?.Board?.ManufacturerName ?? ""; } catch { }
        string all = (sys + " " + board).ToUpperInvariant();
        if (all.Contains("ALIENWARE")) return ("Alienware", "Alienware Command Center");
        if (all.Contains("DELL")) return ("Dell", "Dell Power Manager or Alienware Command Center");
        if (all.Contains("HEWLETT") || all.Contains("HP ") || all.EndsWith("HP") || all.StartsWith("HP")) return ("HP", "OMEN Gaming Hub or HP Command Center");
        if (all.Contains("LENOVO")) return ("Lenovo", "Lenovo Vantage or Legion Space");
        if (all.Contains("ACER")) return ("Acer", "NitroSense or PredatorSense");
        return null;
    }

    /// <summary>The PawnIO driver registers a Windows service of that name when it's installed.</summary>
    static bool PawnIoInstalled
    {
        get
        {
            try { using var k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Services\PawnIO"); return k != null; }
            catch { return false; }
        }
    }

    static bool IsAdminProcess() =>
        new System.Security.Principal.WindowsPrincipal(System.Security.Principal.WindowsIdentity.GetCurrent())
            .IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator);

    void OpenGpu()
    {
        if (!NvGpu.Init()) return;
        foreach (var g in NvGpu.Gpus)
        {
            string p = $"/nvapi/{g.Index}";
            var dev = new DeviceInfo
            {
                Id = $"gpu{g.Index}",
                Name = g.Name,
                Manufacturer = "NVIDIA" + (Vendors.Name(g.SubSystemId & 0xFFFF) is { } v ? $" (board by {v})" : ""),
                Model = Vendors.Model(g.SubSystemId) ?? $"Subsystem {g.SubSystemId:X8}",
                Kind = "gpu",
                Connection = "PCI Express (NVIDIA NvAPI)",
                Firmware = string.IsNullOrEmpty(g.Vbios) ? "" : $"VBIOS {g.Vbios}",
                Features = new() { "Temperature", "Load", "Clocks", g.Fans.Count > 0 ? $"{g.Fans.Count} fan(s), {g.Fans[0].Min}-{g.Fans[0].Max}%" : "No fan control" },
            };
            Devices.Add(dev);
            Metrics.Add(new Metric { Id = $"{p}/temperature", Name = "GPU Core", Group = "GPU", Kind = "temp", Unit = "°C", Source = Need.Gpu });
            Metrics.Add(new Metric { Id = $"{p}/load", Name = "GPU Load", Group = "GPU", Kind = "load", Unit = "%", Source = Need.Gpu });
            Metrics.Add(new Metric { Id = $"{p}/clock/core", Name = "GPU Clock", Group = "GPU", Kind = "clock", Unit = "MHz", Source = Need.Gpu });
            Metrics.Add(new Metric { Id = $"{p}/clock/memory", Name = "GPU Memory Clock", Group = "GPU", Kind = "clock", Unit = "MHz", Source = Need.Gpu });
            GpuTempId ??= $"{p}/temperature";
            GpuLoadId ??= $"{p}/load";
            for (int i = 0; i < g.Fans.Count; i++)
            {
                var f = new FanChannel
                {
                    Id = $"{p}/fan/{i}", DeviceId = dev.Id, DefaultName = $"GPU fan {i + 1}", Kind = FanKind.Gpu,
                    HwMin = g.Fans[i].Min, HwMax = g.Fans[i].Max, Controllable = true,
                    Tag = new GpuFanTag { Gpu = g, Index = i },
                };
                Fans.Add(f);
                dev.FanChannels.Add(f.Id);
                Metrics.Add(new Metric { Id = "fan:" + f.Id, Name = f.DefaultName, Group = "Fans", Kind = "rpm", Unit = "RPM", Source = Need.Gpu });
            }
            Log.Info($"NvAPI: {g.Name}, {g.Fans.Count} fans");
        }
    }

    public void Update(Need need)
    {
        try
        {
            if ((need & Need.Board) != 0 && _superIo != null)
            {
                _superIo.Update();
                foreach (var f in Fans.Where(f => f.Kind == FanKind.Motherboard))
                {
                    var (c, r) = ((ISensor, ISensor?))f.Tag!;
                    f.Percent = c.Value;
                    f.Rpm = r?.Value;
                }
            }
            if ((need & Need.Cpu) != 0) _cpu?.Update();
            if ((need & Need.Gpu) != 0)
            {
                Span<(double rpm, double pct)> fs = stackalloc (double, double)[32];   // NvAPI reports at most 32 coolers
                foreach (var g in NvGpu.Gpus)
                {
                    bool ok = NvGpu.FanStatus(g, fs);
                    foreach (var f in Fans.Where(f => f.Tag is GpuFanTag t && t.Gpu == g))
                    {
                        var t = (GpuFanTag)f.Tag!;
                        f.Rpm = ok ? fs[t.Index].rpm : null;
                        f.Percent = ok ? fs[t.Index].pct : null;
                    }
                }
            }
            foreach (var m in Metrics)
            {
                if ((need & m.Source) == 0) continue;
                var v = Read(m);
                m.Value = m.Source == Need.Board && m.Kind == "temp" ? Steady(m, v) : v;
            }
        }
        catch (Exception ex) { Log.Error("Sensor update failed", ex); }
    }

    /// <summary>
    /// A real board sensor can't change by more than a few degrees a second (it has thermal mass). An input with nothing
    /// attached picks up noise and jumps around (seen: 19 → 109 → 19 → 80 °C in seconds). One jump is held at the last
    /// good value; two jumps within a few minutes mark the input unreliable, and it's left out from then on, so it can
    /// never drive a fan curve or show a fake number.
    /// </summary>
    static double? Steady(Metric m, double? v)
    {
        if (m.Unreliable || v == null) return null;
        long now = Environment.TickCount64;
        // 15 °C within a second, plus 3 °C for every further second between readings (reads can be far apart).
        double limit = 15 + 3 * Math.Max(0, (now - m.LastAt) / 1000.0 - 1);
        if (m.LastGood is { } last && Math.Abs(v.Value - last) > limit)
        {
            m.Calm = 0;
            if (++m.Jumps >= 2)
            {
                m.Unreliable = true;
                Log.Info($"Board temperature '{m.Name}' jumps between impossible values: no sensor attached, hidden");
                return null;
            }
            return last;
        }
        if (++m.Calm > 300) m.Jumps = 0;   // about five minutes of normal readings forgives an old glitch
        m.LastGood = v; m.LastAt = now;
        return v;
    }

    double? Read(Metric m)
    {
        if (m.Id.StartsWith("fan:", StringComparison.Ordinal))
            return Fans.FirstOrDefault(f => f.Id == m.Id[4..])?.Rpm;
        if (m.Id.StartsWith("/nvapi/", StringComparison.Ordinal))
        {
            var parts = m.Id.Split('/');
            var g = NvGpu.Gpus.FirstOrDefault(x => x.Index.ToString() == parts[2]);
            if (g == null) return null;
            return parts[3] switch
            {
                "temperature" => NvGpu.Temperature(g),
                "load" => NvGpu.Load(g),
                "clock" => parts[4] == "core" ? NvGpu.Clocks(g).core : NvGpu.Clocks(g).mem,
                _ => null,
            };
        }
        if (m.Id == "/intelcpu/0/clock/average")
        {
            var v = _cpuClocks.Where(s => s.Value is > 0).Select(s => (double)s.Value!.Value).ToList();
            return v.Count > 0 ? v.Average() : null;
        }
        ISensor? sensor = null;
        if (m.Source == Need.Cpu) sensor = _cpu?.Sensors.FirstOrDefault(s => s.Identifier.ToString() == m.Id);
        else if (m.Source == Need.Board) sensor = _superIo?.Sensors.FirstOrDefault(s => s.Identifier.ToString() == m.Id);
        var val = sensor?.Value;
        if (val == null) return null;
        if (m.Kind == "temp" && val is <= -40 or >= 150) return null;   // disconnected thermistor
        return Math.Round(val.Value, 1);
    }

    public bool Set(FanChannel f, double percent)
    {
        try
        {
            f.Touched = true;
            if (f.Tag is GpuFanTag t)
            {
                if (!_nvmlFallback && NvGpu.SetFan(t.Gpu, t.Index, true, (int)Math.Round(percent))) return true;
                if (!_nvmlFallback) { _nvmlFallback = Nvml.Init(); Log.Warn($"NvAPI fan write failed, NVML fallback {(_nvmlFallback ? "enabled" : "unavailable")}"); }
                var d = Nvml.Devices.ElementAtOrDefault(t.Gpu.Index);
                return d != null && Nvml.SetFan(d, t.Index, (int)Math.Round(percent));
            }
            var (c, _) = ((ISensor, ISensor?))f.Tag!;
            c.Control?.SetSoftware((float)Math.Round(percent));
            return c.Control != null;
        }
        catch (Exception ex) { Log.Error($"Set fan {f.Id} failed", ex); return false; }
    }

    public void SetAuto(FanChannel f)
    {
        try
        {
            if (f.Tag is GpuFanTag t)
            {
                if (_nvmlFallback) { var d = Nvml.Devices.ElementAtOrDefault(t.Gpu.Index); if (d != null) Nvml.SetFanAuto(d, t.Index); }
                else NvGpu.SetFan(t.Gpu, t.Index, false, 0);
                return;
            }
            var (c, _) = ((ISensor, ISensor?))f.Tag!;
            c.Control?.SetDefault();
        }
        catch (Exception ex) { Log.Error($"Restore fan {f.Id} failed", ex); }
    }

    public void Dispose()
    {
        try { _pc?.Close(); } catch { }
        if (_nvmlFallback) Nvml.Shutdown();
    }
}

internal static class Vendors
{
    public static string? Name(uint subVendor) => subVendor switch
    {
        0x1043 => "ASUS", 0x1462 => "MSI", 0x1458 => "Gigabyte", 0x3842 => "EVGA", 0x19DA => "Zotac",
        0x1569 => "Palit", 0x10B0 => "Gainward", 0x196E => "PNY", 0x10DE => "NVIDIA", 0x1DA2 => "Sapphire", 0x1682 => "XFX",
        _ => null,
    };

    public static string? Model(uint subsystem) => subsystem switch
    {
        0x88BC1043 => "ASUS TUF Gaming GeForce RTX 3070 Ti O8G V2",
        _ => null,
    };
}
