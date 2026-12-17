using System.Diagnostics;
using Lumair.Shared;

namespace Lumair.Engine;

/// <summary>Read-only hardware report: "Lumair.Engine.exe --diag". Changes nothing.</summary>
internal static unsafe class Diag
{
    public static int Run()
    {
        Log.Console = true;
        var sw = Stopwatch.StartNew();
        System.Console.WriteLine($"Lumair {EngineCore.AppVersion} diagnostics (read-only)");

        try
        {
            using var aura = AuraUsb.Open();
            if (aura == null) System.Console.WriteLine("Aura USB: not found");
            else foreach (var c in aura.Channels)
                System.Console.WriteLine($"  zone {c.Id,-12} '{c.Name}' effect-channel {c.EffectChannel} leds {c.NumLeds}");
        }
        catch (Exception ex) { System.Console.WriteLine($"Aura USB error: {ex.Message}"); }

        try
        {
            var gpu = EneGpu.Detect();
            System.Console.WriteLine(gpu == null ? "GPU RGB: not found" : $"  GPU RGB current mode register = {gpu.ReadMode()}");
        }
        catch (Exception ex) { System.Console.WriteLine($"GPU RGB error: {ex.Message}"); }

        try
        {
            if (NvGpu.Init())
                foreach (var g in NvGpu.Gpus)
                {
                    var fans = new (double rpm, double pct)[g.Fans.Count];
                    NvGpu.FanStatus(g, fans);
                    var (core, mem) = NvGpu.Clocks(g);
                    System.Console.WriteLine($"NvAPI GPU {g.Index}: temp {NvGpu.Temperature(g)} C, load {NvGpu.Load(g)}%, core {core} MHz, mem {mem} MHz");
                    for (int i = 0; i < g.Fans.Count; i++) System.Console.WriteLine($"  cooler {g.Fans[i].Id}: {fans[i].rpm} rpm, {fans[i].pct}% (range {g.Fans[i].Min}-{g.Fans[i].Max})");
                    System.Console.WriteLine($"  control: {NvGpu.DescribeControl(g)}");
                    if (Environment.GetCommandLineArgs().Contains("--roundtrip")) System.Console.WriteLine($"  write-back of unchanged control: status {NvGpu.RoundTripControl(g)}");
                    var sw2 = Stopwatch.StartNew();
                    for (int k = 0; k < 50; k++) { NvGpu.Temperature(g); NvGpu.FanStatus(g, fans); }
                    System.Console.WriteLine($"  temp+fans read: {sw2.Elapsed.TotalMilliseconds / 50:F3} ms");
                }
        }
        catch (Exception ex) { System.Console.WriteLine($"NvAPI GPU error: {ex.Message}"); }

        using var hub = new RealFans();
        hub.Open();
        hub.Update(Need.All);
        foreach (var f in hub.Fans)
            System.Console.WriteLine($"  fan  {f.Id,-26} {f.DefaultName,-14} {f.Rpm,6:F0} rpm {f.Percent,5:F0}%  controllable={f.Controllable}");
        foreach (var m in hub.Metrics)
            System.Console.WriteLine($"  {m.Kind,-6} {m.Id,-34} {m.Group,-11} {m.Name,-18} {m.Value,8:F1} {m.Unit}");
        foreach (var w in hub.Warnings) System.Console.WriteLine($"  ! {w}");

        foreach (var c in Conflicts.Detect()) System.Console.WriteLine($"  conflict: {c.Name}");

        var t0 = Stopwatch.StartNew();
        for (int i = 0; i < 20; i++) hub.Update(Need.Board | Need.Gpu);
        System.Console.WriteLine($"Board+GPU sensor update: {t0.Elapsed.TotalMilliseconds / 20:F2} ms");
        t0.Restart();
        for (int i = 0; i < 20; i++) hub.Update(Need.All);
        System.Console.WriteLine($"Full update incl. CPU:   {t0.Elapsed.TotalMilliseconds / 20:F2} ms");

        GC.Collect();
        Native.ProcessMemoryCounters pmc = default;
        pmc.cb = (uint)sizeof(Native.ProcessMemoryCounters);
        Native.GetProcessMemoryInfo(Native.GetCurrentProcess(), &pmc, pmc.cb);
        System.Console.WriteLine($"Private memory: {pmc.PrivateUsage / 1048576.0:F1} MB, total time {sw.ElapsedMilliseconds} ms");
        return 0;
    }
}
