using System.Diagnostics;
using System.Runtime.InteropServices;
using Lumair.Shared;

namespace Lumair.Engine;

/// <summary>
/// Finds other tools that write to the same fans or LEDs. Detection only lists process names and
/// queries the service manager; it never opens, reads or injects into another process.
/// Nothing is stopped unless the user clicks "Resolve".
/// </summary>
internal static unsafe partial class Conflicts
{
    sealed record Known(string Id, string Name, string Description, string[] Services, string[] Processes, bool CanResolve);

    static readonly Known[] List =
    {
        new("fancontrol", "FanControl", "FanControl is also driving your fan headers. Two programs writing fan speeds makes them jump around.",
            new[] { "FanControl.Service" }, new[] { "FanControl" }, true),
        new("armoury-fans", "Armoury Crate fan service", "ASUS Fan Xpert / Armoury Crate is also controlling fans.",
            new[] { "AsusFanControlService" }, Array.Empty<string>(), true),
        new("armoury-light", "Armoury Crate lighting", "ASUS Aura lighting service is also controlling the RGB.",
            new[] { "LightingService" }, new[] { "ArmouryCrate" }, true),
        new("signalrgb", "SignalRGB", "SignalRGB is also controlling the RGB.",
            new[] { "SignalRgb.Service" }, new[] { "SignalRgb" }, true),
        new("openrgb", "OpenRGB", "OpenRGB is also controlling the RGB.",
            Array.Empty<string>(), new[] { "OpenRGB" }, true),
        new("afterburner", "MSI Afterburner", "If Afterburner's own fan curve is switched on, it will fight over the GPU fans. Overclocking in Afterburner is fine.",
            Array.Empty<string>(), new[] { "MSIAfterburner" }, false),
    };

    const uint SC_MANAGER_CONNECT = 1, SERVICE_QUERY_STATUS = 4, SERVICE_STOP = 0x20, SERVICE_CHANGE_CONFIG = 2;
    const uint SERVICE_NO_CHANGE = 0xFFFFFFFF, SERVICE_DISABLED = 4, SERVICE_CONTROL_STOP = 1, SERVICE_RUNNING = 4;

    struct ServiceStatus { public uint Type, State, Accepted, ExitCode, SpecificExit, Checkpoint, WaitHint; }

    [LibraryImport("advapi32.dll", EntryPoint = "OpenSCManagerW", StringMarshalling = StringMarshalling.Utf16)]
    private static partial nint OpenSCManager(string? machine, string? db, uint access);
    [LibraryImport("advapi32.dll", EntryPoint = "OpenServiceW", StringMarshalling = StringMarshalling.Utf16)]
    private static partial nint OpenService(nint scm, string name, uint access);
    [LibraryImport("advapi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool QueryServiceStatus(nint svc, ServiceStatus* status);
    [LibraryImport("advapi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool ControlService(nint svc, uint control, ServiceStatus* status);
    [LibraryImport("advapi32.dll", EntryPoint = "ChangeServiceConfigW")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool ChangeServiceConfig(nint svc, uint type, uint start, uint error, nint path, nint group, nint tag, nint deps, nint user, nint pwd, nint display);
    [LibraryImport("advapi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CloseServiceHandle(nint h);

    static bool ServiceRunning(nint scm, string name)
    {
        var svc = OpenService(scm, name, SERVICE_QUERY_STATUS);
        if (svc == 0) return false;
        ServiceStatus st;
        bool running = QueryServiceStatus(svc, &st) && st.State == SERVICE_RUNNING;
        CloseServiceHandle(svc);
        return running;
    }

    static bool ProcessRunning(string name)
    {
        var procs = Process.GetProcessesByName(name);
        foreach (var p in procs) p.Dispose();
        return procs.Length > 0;
    }

    public static List<ConflictInfo> Detect()
    {
        var result = new List<ConflictInfo>();
        var scm = OpenSCManager(null, null, SC_MANAGER_CONNECT);
        try
        {
            foreach (var k in List)
            {
                bool hit = (scm != 0 && k.Services.Any(s => ServiceRunning(scm, s))) || k.Processes.Any(ProcessRunning);
                if (hit) result.Add(new ConflictInfo { Id = k.Id, Name = k.Name, Description = k.Description, CanResolve = k.CanResolve });
            }
        }
        catch (Exception ex) { Log.Error("Conflict scan failed", ex); }
        finally { if (scm != 0) CloseServiceHandle(scm); }
        return result;
    }

    /// <summary>Stops and disables the conflicting service(s) and closes the app. User-initiated only.</summary>
    public static string? Resolve(string id)
    {
        var k = List.FirstOrDefault(x => x.Id == id);
        if (k == null || !k.CanResolve) return "This conflict can't be resolved automatically.";
        var scm = OpenSCManager(null, null, SC_MANAGER_CONNECT);
        try
        {
            foreach (var s in k.Services)
            {
                var svc = OpenService(scm, s, SERVICE_STOP | SERVICE_CHANGE_CONFIG | SERVICE_QUERY_STATUS);
                if (svc == 0) continue;
                ChangeServiceConfig(svc, SERVICE_NO_CHANGE, SERVICE_DISABLED, SERVICE_NO_CHANGE, 0, 0, 0, 0, 0, 0, 0);
                ServiceStatus st;
                ControlService(svc, SERVICE_CONTROL_STOP, &st);
                CloseServiceHandle(svc);
                Log.Info($"Stopped and disabled service {s} (user request)");
            }
            foreach (var name in k.Processes)
                foreach (var p in Process.GetProcessesByName(name))
                {
                    try { p.Kill(); Log.Info($"Closed {name} (user request)"); } catch { }
                    p.Dispose();
                }
        }
        catch (Exception ex) { return ex.Message; }
        finally { if (scm != 0) CloseServiceHandle(scm); }
        return null;
    }
}
