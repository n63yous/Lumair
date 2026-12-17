using Lumair.Shared;
using static Lumair.Engine.Native;

namespace Lumair.Engine;

/// <summary>
/// Lighting controllers of other brands that LUMAIR recognises but can't drive yet, so the Hardware page can say so
/// instead of just showing nothing. Detection only reads the device list Windows already has: the devices are never
/// opened and nothing is sent to them.
/// </summary>
internal static class UnsupportedRgb
{
    // Vendor (and, where the vendor also makes other products, product) IDs of known lighting controllers.
    static readonly (ushort Vid, ushort[]? Pids, string Name)[] Known =
    {
        (0x048D, new ushort[] { 0x5702, 0x5711, 0x8297 }, "Gigabyte RGB Fusion 2 (ITE controller)"),
        (0x26CE, new ushort[] { 0x01A2 }, "ASRock Polychrome RGB"),
        (0x1E71, null, "NZXT lighting/fan controller"),
        (0x0CF2, null, "Lian Li controller"),
        (0x1462, null, "MSI Mystic Light"),
    };

    public static List<DeviceInfo> Find()
    {
        var found = new List<DeviceInfo>();
        var seen = new HashSet<string>();
        List<string> paths;
        try { paths = GetDeviceInterfaces(HidGuid); }
        catch (Exception ex) { Log.Error("Listing HID devices failed", ex); return found; }
        foreach (var p in paths)
        {
            if (!TryIds(p, out ushort vid, out ushort pid)) continue;
            foreach (var k in Known)
            {
                if (k.Vid != vid || (k.Pids != null && !k.Pids.Contains(pid))) continue;
                string id = $"{vid:X4}:{pid:X4}";
                if (!seen.Add(id)) break;
                found.Add(new DeviceInfo
                {
                    Id = "unsupported-" + id.Replace(':', '-'),
                    Name = k.Name,
                    Manufacturer = k.Name.Split(' ')[0],
                    Model = $"USB {id}",
                    Kind = "rgb-controller",
                    Connection = "USB HID",
                    Status = "unsupported",
                    Notes = "LUMAIR found this lighting controller but can't control it yet, so the lighting connected to it "
                          + "(for example motherboard LEDs and the fans on its ARGB headers) keeps its own settings. Fan speeds aren't affected.",
                });
                Log.Info($"Lighting controller not supported yet: {k.Name} ({id})");
                break;
            }
        }
        return found;
    }

    /// <summary>Reads "vid_XXXX&amp;pid_YYYY" from a device path.</summary>
    static bool TryIds(string path, out ushort vid, out ushort pid)
    {
        vid = pid = 0;
        int i = path.IndexOf("vid_", StringComparison.OrdinalIgnoreCase);
        int j = path.IndexOf("pid_", StringComparison.OrdinalIgnoreCase);
        return i >= 0 && j >= 0 && i + 8 <= path.Length && j + 8 <= path.Length
            && ushort.TryParse(path.AsSpan(i + 4, 4), System.Globalization.NumberStyles.HexNumber, null, out vid)
            && ushort.TryParse(path.AsSpan(j + 4, 4), System.Globalization.NumberStyles.HexNumber, null, out pid);
    }
}
