namespace Lumair.Shared;

public static class Presets
{
    public static readonly string[] Cooling = { "Silent", "Balanced", "Performance", "Extreme" };

    public static List<CurvePoint> CpuCurve(string preset) => preset switch
    {
        "Silent"      => new() { new(30, 20), new(50, 28), new(65, 40), new(78, 65), new(88, 100) },
        "Performance" => new() { new(30, 40), new(50, 55), new(65, 75), new(75, 95), new(82, 100) },
        "Extreme"     => new() { new(30, 60), new(45, 75), new(60, 90), new(70, 100) },
        _             => new() { new(30, 30), new(50, 40), new(65, 58), new(76, 80), new(85, 100) },
    };

    public static List<CurvePoint> GpuCurve(string preset) => preset switch
    {
        "Silent"      => new() { new(40, 30), new(58, 35), new(68, 50), new(76, 70), new(84, 100) },
        "Performance" => new() { new(35, 40), new(55, 55), new(65, 75), new(72, 90), new(78, 100) },
        "Extreme"     => new() { new(30, 55), new(50, 70), new(62, 90), new(70, 100) },
        _             => new() { new(40, 30), new(55, 40), new(65, 58), new(74, 78), new(82, 100) },
    };

    public sealed record FanDescriptor(string Id, FanKind Kind, bool IsPump);

    public static FanSettings FanFor(FanDescriptor f, string preset, string? cpuTemp, string? gpuTemp)
    {
        bool gpu = f.Kind == FanKind.Gpu;
        var fs = new FanSettings
        {
            Id = f.Id,
            TempSource = (gpu ? gpuTemp : cpuTemp) ?? "",
            MinPercent = gpu ? 0 : 20,
            ZeroRpm = false,
        };
        if (preset == "Auto") { fs.Mode = FanMode.Auto; fs.Preset = "Balanced"; fs.Curve = gpu ? GpuCurve("Balanced") : CpuCurve("Balanced"); return fs; }
        if (f.IsPump)
        {
            fs.Mode = FanMode.Manual;
            fs.ManualPercent = preset switch { "Silent" => 70, "Balanced" => 80, _ => 100 };
            fs.Preset = "Custom";
            fs.Curve = CpuCurve("Balanced");
            return fs;
        }
        fs.Mode = FanMode.Curve;
        fs.Preset = preset;
        fs.Curve = gpu ? GpuCurve(preset) : CpuCurve(preset);
        return fs;
    }

    public static Profile MakeProfile(string id, string name, string desc, string cooling, EffectSettings fx, int brightness,
        IEnumerable<FanDescriptor> fans, string? cpuTemp, string? gpuTemp) => new()
    {
        Id = id,
        Name = name,
        Description = desc,
        BuiltIn = true,
        Fans = fans.Select(f => FanFor(f, cooling, cpuTemp, gpuTemp)).ToList(),
        Lighting = new LightingSettings { Enabled = true, Brightness = brightness, Sync = true, Global = fx, TempSource = cpuTemp ?? "" },
    };

    public static List<Profile> DefaultProfiles(IEnumerable<FanDescriptor> fans, string? cpuTemp, string? gpuTemp)
    {
        var list = fans.ToList();
        return new()
        {
            MakeProfile("gaming", "Gaming", "Performance cooling and dynamic RGB.", "Performance",
                new EffectSettings { Effect = Effect.RainbowWave, Speed = 55 }, 100, list, cpuTemp, gpuTemp),
            MakeProfile("silent", "Silent", "Low-noise cooling and dimmed lighting.", "Silent",
                new EffectSettings { Effect = Effect.Static, Colors = new() { 0x8B5CF6 } }, 35, list, cpuTemp, gpuTemp),
            MakeProfile("productivity", "Productivity", "Balanced cooling and subtle RGB.", "Balanced",
                new EffectSettings { Effect = Effect.Breathing, Colors = new() { 0x06B6D4 }, Speed = 25 }, 60, list, cpuTemp, gpuTemp),
            MakeProfile("custom", "Custom", "Your own configuration. Starts with every fan on BIOS control.", "Auto",
                new EffectSettings { Effect = Effect.Static, Colors = new() { 0x8B5CF6, 0x06B6D4 } }, 100, list, cpuTemp, gpuTemp),
        };
    }
}
