using System.Diagnostics;

namespace Lumair.Engine;

/// <summary>The installer registers a logon task ("LUMAIR"); this only switches it on or off.</summary>
internal static class Autostart
{
    public const string TaskName = "LUMAIR";

    public static void Set(bool enabled)
    {
        try
        {
            var psi = new ProcessStartInfo("schtasks.exe", $"/Change /TN \"{TaskName}\" {(enabled ? "/ENABLE" : "/DISABLE")}")
            { CreateNoWindow = true, UseShellExecute = false };
            using var p = Process.Start(psi);
            p?.WaitForExit(5000);
            Log.Info($"Start with Windows: {(enabled ? "on" : "off")}");
        }
        catch (Exception ex) { Log.Error("Changing autostart failed", ex); }
    }
}
